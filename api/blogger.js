/* ==========================================================================
   CONTROL CENTER — Blogger Automation (the ACTI passer pages)

   GET  /api/blogger                    -> the ACTI workbook, parsed
   GET  /api/blogger?refresh=1          -> bypass the short cache
   GET  /api/blogger?view=pages&q=...   -> the pages listed in FOR BLOGGER
   POST /api/blogger                    -> admin actions
        { action: "update_details", mode: "pending" | "all", only?: [row], cursor?, limit?, dryRun? }
        { action: "inspect_row", row }
        { action: "set_password", row, password }
        { action: "generate_passwords", rows?: [row], overwrite?, dryRun? }
        { action: "preview_dates", row, byTitle? }
        { action: "update_dates", row, pageIds?: [pageId], byTitle?, dryRun? }
        { action: "save_dates", row, program?, batch?, since, validUntil?, note? }
        { action: "sync_pages", start?, pageToken?, max?, dryRun? }
        { action: "scan_photos", folderId?, all? }
        { action: "apply_photos", picks: [{ row, fileId }] }
        { action: "make_photo_public", fileId }
        { action: "make_photos_public", fileIds: [fileId] }  (up to 100 at a time)
        { action: "intake_check", file: { filename, base64 }, program?, batch? }
        { action: "intake_save",  file: { filename, base64 }, program?, batch? }
        { action: "batch_generate", rows?, force?, limit? }     phase 1: titles and QR pictures
        { action: "batch_posters", file? | rows: [{ row, posterUrl }] }
        { action: "results_check", file, mode?: "passers" | "all", program?, batch?, passing? }   (API only: the screen uses the link)
        { action: "results_save",  file, mode?: "passers" | "all", program?, batch?, passing? }   (API only: the screen uses the link)
        { action: "results_link_check", link, program?, batch?, passing? }   reads the link, writes nothing
        { action: "results_link_save",  link, mode?, program?, batch?, passing? }   writes, and keeps the link in RESULT LINKS
        { action: "results_view", program?, batch? }   the list of a batch, read-only, for steps 3 and 4
        { action: "results_clear", rows?, program?, batch?, confirm: true }
        { action: "results_email_preview", rows?, program?, batch?, resend? }
        { action: "results_email_send", rows?, program?, batch?, resend?, limit?, confirm: true }
        { action: "blogger_preview", rows?, program?, batch?, deleteFailed?, publish? }
        { action: "blogger_run", rows?, program?, batch?, deleteFailed?, publish?, limit?, confirm: true }
        { action: "page_backup", pageId? , row?, all? }    keep a copy of pages (reads the blog)
        { action: "page_restore", pageId, backupId?, restoreTitle?, confirm: true }  put a copy back
        { action: "connection_check" }                 one read per Google product, nothing is written
        { action: "email_setup" }                      creates the e-mail tabs that are missing
        { action: "email_template_save", result, subject, body }
        { action: "email_program_save", program: { program, programName, examName, designation,
                institute, formsLink, membershipEmail, applicationSubject, fbGroupLink } }
        { action: "email_institute_save", institute: { institute, instituteName, bankName,
                accountName, accountNumber } }
        { action: "email_preview", program, name?, grade?, examDate?, drafts? }
   GET  /api/blogger?view=intake          -> FOR POSTER (THIS WEEK), the list of a new batch
   GET  /api/blogger?view=emails          -> the e-mail template, the programs and the institutes
   GET  /api/blogger?view=backups         -> the kept copies of the pages

   What this replaces: the Apps Script "ACTI CONTROL CENTER" (Code.gs), plus
   UPDATE BLOGGER.txt and DATE UPDATE.txt. Those scripts ran inside a bound
   Google Sheet, could not see each other's variables and stopped at the
   6-minute limit. Here every action is one HTTP request with a dry run.

   The record is the workbook "ACTI BLOGGER WORKBOOK", the copy of "ACTI INTAKE
   PHASE 1" that management@actinst.com owns (api/_blogger.js describes the
   tabs and the page template). Nothing is stored in the Control Center
   database except the audit trail and the copies of the pages kept by
   page_backup / page_restore (collections blogger_page_backup and
   blogger_page_backup_body).

   Google identity
     Blogger   always the connected Google account (management@actinst.com):
               the Blogger API does not accept a service account. The account
               must be an Admin of the blog: a Blogger Author ("contributor")
               may only edit the posts it created itself.
     Sheets    the connected account, and only the connected account: the
     Drive     workbook and the picture folder must be shared with
               management@actinst.com as Editor. The service account is not
               used, so nothing silently runs under another identity; set
               BLOGGER_ALLOW_SERVICE_ACCOUNT=1 to allow it as a fallback.
   The account of the connect flow needs the scopes gmail.send, blogger, drive
   and spreadsheets (api/google.js). Until it is connected again the old token
   only has gmail.send: the module then says that Google is not connected
   instead of reading the workbook as the service account.

   Environment (all optional):
     BLOGGER_SHEET_ID            workbook (default: the ACTI workbook)
     BLOGGER_BLOG_ID             blog id (default: acti-passers.com)
     BLOGGER_LOGO_URL            certification logo; a Drive link is accepted.
                                 Empty = the logo on the pages is left alone.
     BLOGGER_PHOTO_FOLDER_ID     Drive folder with the student pictures and
                                 the folders inside it (default: "POSTER
                                 PASSERS PER PROGRAM" of management@actinst.com)
     BLOGGER_PHOTO_WIDTH         picture width on the page (default 1200)
     BLOGGER_ALLOW_OTHER_PHOTOS  "1" also accepts pictures that are not in Drive
     BLOGGER_ALLOW_SERVICE_ACCOUNT  "1" lets the service account read the
                                 workbook and Drive when the connected
                                 account cannot (default: never)
     BLOGGER_REGISTRATION_SHEET_ID registration sheet that the list of a new
                                 batch is looked up in (default: "ACTI ONLINE
                                 REGISTRATION V2 (Mga Tugon)")
     BLOGGER_QR_FOLDER_ID        Drive folder of the QR pictures (default:
                                 SETTINGS QR_FOLDER_ID, "QR UPLOADING")
     BLOGGER_QR_SIZE             width of the QR pictures in pixels (default:
                                 SETTINGS QR_SIZE, 600)
     BLOGGER_TEMPLATE_PAGE_ID    page of the blog every new page starts from
                                 (default: the template built into the code)
     BLOGGER_EMAIL_FROM_NAME     name the result e-mails are sent from
                                 (default: SETTINGS EMAIL_SENDER_NAME)
     BLOGGER_EMAIL_REPLY_TO      Reply-To of the result e-mails (default:
                                 SETTINGS EMAIL_REPLY_TO)
   ========================================================================== */

const crypto = require("crypto");
const { json, preflight, requireAdmin, readJson, logAudit } = require("./_lib");
const store = require("./_store");
const supa = require("./_supabase");
const lease = require("./_lock");
const google = require("./_google");
const lib = require("./_blogger");
const intake = require("./_intake");
const email = require("./_email");
const qr = require("./_qr");
const xlsx = require("./_xlsx");
const { summarizeBloggerRuns } = require("./_blogger_history");
const { planExistingResults, resolveExistingScope, scopeBatch, resultName, resultCorrections, savedResultStudent } = require("./_existing_results");
const { HEADERS: EXISTING_PAGE_HEADERS, exactPageId, pageListCohort, pageListPlan, pageNameMatches, pageNameParts, pageTitleMatches } = require("./_existing_pages");
const { scanPng } = require("./_qr_read");

const TIMEOUT_MS = 20000;
const CACHE_MS = 20 * 1000;

/* The type of the two lists of phase 4. */
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const EXISTING_PAGES = "blogger_existing_pages";
const LEGACY_MAIL_REVIEWS = "blogger_legacy_mail_reviews";
const RESET_BACKUPS = "blogger_batch_reset";
const RESET_BODIES = "blogger_batch_reset_body";
const CONCURRENCY = 5;
const MAX_BATCH = 40;
const LOG_LIMIT = 100;
const PAGE_FIELDS = "nextPageToken,items(id,title,url,status)";
const META_FIELDS = "properties.title,sheets.properties(sheetId,title,gridProperties(rowCount,columnCount))";

const env = (name, fallback) => {
  const value = String(process.env[name] || "").trim();
  return value || fallback;
};
const sheetId = () => env("BLOGGER_SHEET_ID", lib.DEFAULT_SHEET_ID);
const blogId = () => env("BLOGGER_BLOG_ID", lib.DEFAULT_BLOG_ID);
const logoUrl = () => env("BLOGGER_LOGO_URL", "");
const photoFolderId = () => env("BLOGGER_PHOTO_FOLDER_ID", lib.DEFAULT_PHOTO_FOLDER_ID);
const photoWidth = () => Math.max(lib.DEFAULT_PHOTO_WIDTH, Number(process.env.BLOGGER_PHOTO_WIDTH) || 0);
const allowOtherPhotos = () => /^(1|true|yes|on)$/i.test(String(process.env.BLOGGER_ALLOW_OTHER_PHOTOS || ""));
const serviceAccountEmail = () => {
  const cred = google.credentials();
  return cred ? cred.email : "";
};

/* ---------- talking to Google ---------- */

function googleError(what, status, data) {
  let message = "";
  let reason = "";
  if (data && typeof data === "object" && data.error) {
    const err = data.error;
    if (typeof err === "object") {
      message = err.message || "";
      reason = (Array.isArray(err.errors) && err.errors[0] && err.errors[0].reason) || err.status || "";
    } else if (typeof err === "string") {
      message = err;
    }
  }
  if (!message) message = typeof data === "string" && data ? data.slice(0, 300) : `HTTP ${status}`;
  const error = new Error(`${what}: ${message}`);
  error.status = status;
  error.googleMessage = message;
  error.reason = reason;
  return error;
}

async function rawRequest(base, path, { method = "GET", token, body } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const headers = { Authorization: `Bearer ${token}` };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const res = await fetch(base + path, {
      method,
      headers,
      signal: controller.signal,
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }
    if (!res.ok) throw googleError(path.split("?")[0], res.status, data);
    return data;
  } catch (e) {
    if (e && e.name === "AbortError") throw lib.fail("timeout", "Google did not answer within 20 seconds. Try again.", 504);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/* One implementation per Google product; only the way a token is obtained
   differs between the connected account and the service account. */
function sheetsOps(token) {
  const base = (id) => `/v4/spreadsheets/${encodeURIComponent(id || sheetId())}`;
  const values = (data) => (Array.isArray(data && data.values) ? data.values : []);
  const meta = async (id) => {
    const response = await rawRequest(google.sheetsBase, `${base(id)}?fields=${encodeURIComponent(META_FIELDS)}`, { token: await token() });
    const tabs = response.sheets || [];
    if (response.properties && response.properties.title) Object.defineProperty(tabs, 'workbookTitle', {value:lib.text(response.properties.title)});
    return tabs;
  };
  /* How the cells come back. FORMATTED_STRING is a dateTimeRenderOption and
     NOT a valueRenderOption: sent as one, Google answers 400 "Invalid value",
     the tab is skipped, and a registration sheet that reads perfectly well is
     reported as having no "Email Address" column. The two are asked for
     separately here, which is the only place a render option is chosen. */
  const renderQuery = (render) => {
    if (!render) return "?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER&majorDimension=ROWS";
    const option = render === "FORMATTED_STRING" ? "FORMATTED_VALUE" : render;
    return `?valueRenderOption=${option}&dateTimeRenderOption=FORMATTED_STRING&majorDimension=ROWS`;
  };
  const read = async (id, title, range, render) => values(await rawRequest(
    google.sheetsBase,
    `${base(id)}/values/${google.encodeRange(title, range)}${renderQuery(render)}`,
    { token: await token() }
  ));
  return {
    meta: () => meta(),
    /* another workbook: readIn(id, tab, range, "FORMATTED_STRING") */
    metaIn: (id) => meta(id),
    read: (title, range = "A1:ZZ") => read(null, title, range),
    readIn: (id, title, range, render) => read(id, title, range, render),
    write: async (data, option) => rawRequest(google.sheetsBase, `${base()}/values:batchUpdate`, {
      method: "POST", token: await token(), body: { valueInputOption: option, data }
    }),
    grid: async (title, rows, columns) => {
      const sheets = await meta();
      const found = sheets.map(s => s.properties || s).find(p => String(p.title) === String(title));
      if (!found) throw lib.fail("missing_tab", `The workbook has no "${title}" tab.`, 409);
      const have = found.gridProperties || {};
      const want = {
        rowCount: Math.max(Number(have.rowCount) || 0, Number(rows) || 0),
        columnCount: Math.max(Number(have.columnCount) || 0, Number(columns) || 0)
      };
      if (want.rowCount === (Number(have.rowCount) || 0) && want.columnCount === (Number(have.columnCount) || 0)) return false;
      await rawRequest(google.sheetsBase, `${base()}:batchUpdate`, {
        method: "POST", token: await token(),
        body: {
          requests: [{
            updateSheetProperties: {
              properties: { sheetId: found.sheetId, gridProperties: want },
              fields: "gridProperties.rowCount,gridProperties.columnCount"
            }
          }]
        }
      });
      return true;
    },
    /* a new tab in the ACTI workbook */
    add: async (title, rows, columns) => rawRequest(google.sheetsBase, `${base()}:batchUpdate`, {
      method: "POST", token: await token(),
      body: {
        requests: [{
          addSheet: {
            properties: {
              title: String(title),
              gridProperties: { rowCount: Math.max(Number(rows) || 0, 1), columnCount: Math.max(Number(columns) || 0, 1) }
            }
          }
        }]
      }
    })
  };
}

/* A multipart upload: the metadata and the bytes in one request. With a
   fileId the bytes replace the content of a file that is already in Drive:
   the file keeps its id and its place, and its name unless rename is set. */
async function driveUpload(token, { fileId, folderId, name, rename, mimeType, content, description }) {
  const access = await token;
  const boundary = "cc" + crypto.randomBytes(12).toString("hex");

  const metadata = fileId ? {} : { name, mimeType };
  if (folderId && !fileId) metadata.parents = [folderId];
  if (fileId && rename && name) metadata.name = name;
  if (description) metadata.description = description;
  const head = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
    "utf8"
  );
  const tail = Buffer.from(`\r\n--${boundary}--`, "utf8");
  const body = Buffer.concat([head, Buffer.isBuffer(content) ? content : Buffer.from(content), tail]);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(
      `${google.apiBase}/upload/drive/v3/files${fileId ? `/${encodeURIComponent(fileId)}` : ""}` +
        "?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink",
      {
        method: fileId ? "PATCH" : "POST",
        headers: { Authorization: `Bearer ${access}`, "Content-Type": `multipart/related; boundary=${boundary}` },
        signal: controller.signal,
        body
      }
    );
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }
    if (!res.ok) throw uploadError(googleError("/upload/drive/v3/files", res.status, data));
    return { id: data.id, name: data.name || name, url: data.webViewLink || `https://drive.google.com/file/d/${data.id}/view` };
  } catch (e) {
    if (e && e.name === "AbortError") throw lib.fail("timeout", "Google did not answer within 20 seconds. Try again.", 504);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

function driveOps(token) {
  const call = async (path, options) => rawRequest(google.apiBase, path, { ...(options || {}), token: await token() });
  return {
    get: (path) => call(path),
    share: (fileId) => call(
      `/drive/v3/files/${encodeURIComponent(fileId)}/permissions?supportsAllDrives=true`,
      { method: "POST", body: { type: "anyone", role: "reader" } }
    ),
    /* Who can already open the file, and whether "anyone with the link" is one
       of them. A page shows a picture only when the browser of a stranger can
       fetch it, so this is the fact a broken image is made of. */
    permissions: (fileId) => call(
      `/drive/v3/files/${encodeURIComponent(fileId)}/permissions?supportsAllDrives=true` +
        `&fields=${encodeURIComponent("permissions(id,type,role)")}`
    ),
    list: (query, fields) => call(
      `/drive/v3/files?q=${encodeURIComponent(query)}&fields=${encodeURIComponent("nextPageToken," + (fields || "files(id,name)"))}` +
      "&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true"
    ),
    createFolder: (name, parentId) => call(
      "/drive/v3/files?supportsAllDrives=true&fields=id,name",
      { method: "POST", body: { name, mimeType: "application/vnd.google-apps.folder", parents: [parentId] } }
    ),
    trash: (fileId) => call(
      `/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true&fields=id,trashed`,
      { method: "PATCH", body: { trashed: true } }
    ),
    upload: ({ folderId, name, mimeType, content, description }) => driveUpload(token(), { folderId, name, mimeType, content, description }),
    update: ({ fileId, name, rename, mimeType, content, description }) => driveUpload(token(), { fileId, name, rename, mimeType, content, description })
  };
}

const OPS = {
  sheets: {
    user: () => sheetsOps(() => google.getUserAccessToken(false, google.bloggerClient())),
    "service-account": () => sheetsOps(() => google.getAccessToken([google.SCOPES.sheets]))
  },
  drive: {
    user: () => driveOps(() => google.getUserAccessToken(false, google.bloggerClient())),
    "service-account": () => driveOps(() => google.getAccessToken([google.SCOPES.drive]))
  }
};

/* Which identity answered last is remembered for the next call, and whether
   it had to answer because the connected account was refused. */
const identity = { sheets: "", drive: "" };
const fellBack = { sheets: false, drive: false };

function userCannot(e) {
  if (!e) return false;
  if (e.name === "GmailReauthRequired" || e.name === "GmailNotConfiguredError") return true;
  return e.status === 401 || e.status === 403;
}

/* Runs op() with the first identity that can do it. */
/* Everything Google in this module runs as the connected account
   (management@actinst.com). The service account is only a fallback when
   BLOGGER_ALLOW_SERVICE_ACCOUNT says so. */
function serviceAccountAllowed() {
  return /^(1|true|yes|on)$/i.test(String(process.env.BLOGGER_ALLOW_SERVICE_ACCOUNT || "").trim());
}

function fallbackIdentity() {
  return serviceAccountAllowed() && google.isConfigured() ? "service-account" : "none";
}

async function via(kind, op, ...args) {
  const can = [];
  if (google.bloggerClient()) can.push("user");
  if (fallbackIdentity() === "service-account") can.push("service-account");
  if (!can.length) {
    throw lib.fail("not_configured", serviceAccountAllowed()
      ? "Google is not configured on the server (no connected account and no service account)."
      : "Google is not connected as management@actinst.com yet. Open /api/google/connect?key=<CRON_SECRET>, sign in as management@actinst.com, and put the new refresh token in Vercel as GOOGLE_OAUTH_REFRESH_TOKEN.", 503);
  }
  const order = identity[kind] && can.includes(identity[kind])
    ? [identity[kind], ...can.filter(x => x !== identity[kind])]
    : can;
  let first = null;
  for (let i = 0; i < order.length; i++) {
    try {
      const out = await OPS[kind][order[i]]()[op](...args);
      identity[kind] = order[i];
      fellBack[kind] = order[i] !== "user" && can.includes("user");
      return out;
    } catch (e) {
      if (order[i] === "user" && i < order.length - 1 && userCannot(e)) { first = first || e; continue; }
      throw e;
    }
  }
  throw first;
}

function who(kind) {
  if (identity[kind] === "service-account") return `the service account ${serviceAccountEmail() || "(not configured)"}`;
  if (identity[kind] === "user" || google.bloggerClient()) return "the connected Google account (management@actinst.com)";
  return fallbackIdentity() === "service-account" ? `the service account ${serviceAccountEmail() || "(not configured)"}` : "management@actinst.com";
}

function sheetsError(e, what, title) {
  if (e && e.code && e.status && e.code !== "upstream") return e; // already explained
  const status = e && e.status;
  const said = (e && (e.googleMessage || e.message)) || "no access";
  if (status === 401 || status === 403 || status === 404) {
    return lib.fail("sheet_not_shared",
      `The Control Center cannot open the ACTI workbook (${said}). Share the workbook with ${who("sheets")} as Editor, then press Refresh.`, 403);
  }
  if (status === 400 && /Unable to parse range/i.test(String(e.googleMessage || ""))) {
    return lib.fail("missing_tab",
      `A tab of the ACTI workbook is missing or was renamed (${title || "BLOG UPDATES, BLOG DATES, FOR BLOGGER, PROGRAM, SETTINGS, LOG"}).`, 409);
  }
  if (e && e.name === "GmailReauthRequired") return lib.fail("google_reauth_required", e.message, 401);
  if (e && e.name === "GmailNotConfiguredError") return lib.fail("gmail_not_configured", e.message, 503);
  return lib.fail("upstream", `${what}: ${said}`, 502);
}

function driveError(e, what) {
  if (e && e.code && e.status && e.code !== "upstream") return e;
  const status = e && e.status;
  const said = (e && (e.googleMessage || e.message)) || "no access";
  if (status === 401 || status === 403) {
    return lib.fail("drive_forbidden",
      `The Control Center cannot open that Drive folder (${said}). Share the folder with ${who("drive")}, ` +
      "or connect Google again so the Drive scope is granted.", 403);
  }
  if (status === 404) return lib.fail("drive_not_found", "That Drive folder or file was not found. Check the link or the id.", 404);
  if (e && e.name === "GmailReauthRequired") return lib.fail("google_reauth_required", e.message, 401);
  if (e && e.name === "GmailNotConfiguredError") return lib.fail("gmail_not_configured", e.message, 503);
  return lib.fail("upstream", `${what}: ${said}`, 502);
}

const read = async (title, range) => {
  try { return await via("sheets", "read", title, range); }
  catch (e) { throw sheetsError(e, "Reading the ACTI workbook failed", title); }
};

/* Text cells are stored exactly as they are; dates go in the way a user types them. */
async function writeCells({ raw = [], typed = [] }, title) {
  try {
    if (raw.length) await via("sheets", "write", raw, "RAW");
    if (typed.length) await via("sheets", "write", typed, "USER_ENTERED");
  } catch (e) {
    throw sheetsError(e, "Saving to the ACTI workbook failed", title || "");
  }
}

/* A fatal error is one that no page can get past (not connected, no access,
   expired token): it stops the whole run instead of becoming a row's status. */
function bloggerError(e) {
  if (e && e.code && e.status) {
    if (e.code === "google_reauth_required" || e.code === "blogger_not_connected" || e.code === "blogger_forbidden") e.fatal = true;
    return e;
  }
  if (e && e.name === "GmailReauthRequired") {
    const error = lib.fail("google_reauth_required", e.message, 401);
    error.fatal = true;
    return error;
  }
  if (e && e.name === "GmailNotConfiguredError") {
    const error = lib.fail("blogger_not_connected", e.message, 503);
    error.fatal = true;
    return error;
  }
  const status = e && e.status;
  const said = (e && (e.googleMessage || e.message)) || "no access";
  if (status === 401 || status === 403) {
    const error = lib.fail("blogger_forbidden",
      `The connected Google account cannot edit this blog (${said}). Two things are needed: ` +
      "an Admin role on the blog (Blogger → Settings → Permissions → Blog admins and authors; an Author may only edit its own posts), " +
      "and a token with the Blogger scope (open /api/google/connect?key=<CRON_SECRET>, then update GOOGLE_OAUTH_REFRESH_TOKEN in Vercel).", 403);
    error.fatal = true;
    return error;
  }
  return e;
}

/* The Blogger API only works with a user token: a service account has no blog. */
async function bloggerCall(path, options = {}) {
  if (!google.bloggerClient()) {
    const error = lib.fail("blogger_not_connected",
      "Blogger is not connected yet. Open /api/google/connect?key=<CRON_SECRET>, sign in as management@actinst.com, " +
      "and put the new refresh token in Vercel as GOOGLE_OAUTH_REFRESH_TOKEN.", 503);
    error.fatal = true;
    throw error;
  }
  const fresh = async (force) => {
    try { return await google.getUserAccessToken(force, google.bloggerClient()); }
    catch (e) { throw bloggerError(e); }
  };
  let token = await fresh(false);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await rawRequest(google.apiBase, `/blogger/v3/blogs/${encodeURIComponent(blogId())}${path}`, { token, ...options });
    } catch (e) {
      if (e && e.status === 401 && attempt === 0) { token = await fresh(true); continue; }
      throw bloggerError(e);
    }
  }
  throw bloggerError(lib.fail("blogger_forbidden", "Google refused the Blogger request.", 403));
}

const getPage = async (id) => bloggerCall(`/pages/${encodeURIComponent(id)}`);
const putPage = (id, payload) => bloggerCall(`/pages/${encodeURIComponent(id)}`, { method: "PUT", body: payload });
const createPage = (payload) => bloggerCall("/pages", { method: "POST", body: payload });
const deletePage = (id) => bloggerCall(`/pages/${encodeURIComponent(id)}`, { method: "DELETE" });

/* Runs worker() over the items, a few at a time. An error that means "Google
   refused everything" (no access, expired token) stops the run; a problem with
   one page is that page's result. */
async function runPages(items, worker, limit = CONCURRENCY) {
  const results = new Array(items.length);
  let next = 0;
  let fatal = null;
  async function loop() {
    while (next < items.length && !fatal) {
      const index = next++;
      try {
        results[index] = await worker(items[index], index);
      } catch (e) {
        if (e && e.fatal) {
          fatal = fatal || e;
          results[index] = null;
        } else {
          results[index] = { error: e };
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, loop));
  if (fatal) throw fatal;
  return results;
}

function shortError(e) {
  if (!e) return "Unknown error";
  if (e.status === 404) return "Page not found";
  if (e.status === 400) return "Blogger refused the page: " + String(e.googleMessage || e.message).slice(0, 60);
  if (e.status === 429) return "Too many requests";
  if (e.status >= 500) return "Blogger error " + e.status;
  return String(e.googleMessage || e.message).slice(0, 80);
}

function nowText() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila", month: "short", day: "numeric", year: "numeric",
    hour: "numeric", minute: "2-digit", hour12: true
  }).formatToParts(new Date());
  const get = (type) => (parts.find(p => p.type === type) || {}).value || "";
  return `${get("month")} ${get("day")}, ${get("year")} ${get("hour")}:${get("minute")} ${get("dayPeriod").toUpperCase()}`;
}

/* ---------- the workbook ---------- */

let cache = { data: null, at: 0 };

async function loadWorkbook() {
  const [updates, dates, pages, students, settings, log] = await Promise.all([
    read(lib.TABS.updates), read(lib.TABS.dates), read(lib.TABS.pages),
    read(lib.TABS.students), read(lib.TABS.settings), read(lib.TABS.log, "A:D")
  ]);
  return {
    updates: lib.parseUpdates(updates),
    dates: lib.parseDates(dates),
    pages: lib.parsePages(pages),
    students: lib.parseStudents(students),
    settings: lib.parseSettings(settings),
    log: Array.isArray(log) ? log : []
  };
}

/* A completed Blogger write is kept in the workbook as history, but hidden
   from the active Phase 1 and Phase 2 previews. NEW PAGE is not complete: it
   may still be waiting for results or other page details. */
const PHASE3_DONE_STATUSES = new Set(["UPDATED", "PUBLISHED"]);
async function phase3DoneUpdates() {
  let values;
  try { values = await read(lib.TABS.updates); }
  catch (_) {
    /* This is a display-only hint: if the status tab cannot be read, keep the
       previews visible instead of hiding anything or blocking the page. */
    return new Map();
  }
  return new Map(lib.parseUpdates(values).rows
    .filter(row => PHASE3_DONE_STATUSES.has(lib.text(row.status).toUpperCase()) && lib.text(row.pageId))
    .map(row => [String(row.pageId), row]));
}

function phase3QrHeld(row, url) {
  if (!row) return false;
  const status = lib.text(row.qrStatus), target = lib.text(row.qrPageUrl), page = lib.text(url || row.liveUrl);
  return /^(REVIEW|ERROR|TRASHED|DELETED)\b/i.test(status) || !!(target && page && target !== page);
}

function phase3Done(row, updates) {
  const saved = updates && updates.get(String(lib.text(row && row.pageId)));
  if (!saved || row.publicHold || phase3PrivacyHold(row) || intake.resultOf(row, intake.PASSING_GRADE) !== "PASSED" ||
      !exactPageId(row.pageId) || !lib.text(row.posterUrl) || /^(REVIEW|CREATING|DELETED)\b/i.test(lib.text(row.pageStatus)) || phase3QrHeld(row) ||
      !lib.normEmail(row.sourceEmail) || lib.normEmail(row.sourceEmail) !== lib.normEmail(saved.email) ||
      !lib.normProgram(row.program) || lib.normProgram(row.program) !== lib.normProgram(saved.program)) return false;
  /* A later results save or a changed photo means the successful write is
     stale: keep the row visible until the current values reach the page. */
  const resultAt = Date.parse(lib.text(row.resultAt));
  const updatedAt = Date.parse(lib.text(saved.updatedAt));
  if (Number.isFinite(resultAt) && Number.isFinite(updatedAt) && updatedAt < resultAt) return false;
  const currentGrade = lib.formatGrade(row.grade, row.gradeScale) || lib.text(row.grade);
  const savedGrade = lib.formatGrade(saved.finalGrade) || lib.text(saved.finalGrade);
  if (currentGrade && currentGrade !== savedGrade) return false;
  const currentPhoto = lib.normalizePhoto(row.posterUrl, photoWidth()).url;
  const savedPhoto = lib.normalizePhoto(saved.photo, photoWidth()).url;
  if (currentPhoto !== savedPhoto) return false;
  return true;
}

function markPhase3DoneByPage(rows, updates) {
  return (rows || []).map(row => ({ ...row, phase3Done: phase3Done(row, updates) }));
}

/* What the caller of a Drive upload gets when Google refuses: the message of
   Google, with the status. */
function uploadError(e) {
  if (e && e.code && e.status) return e;
  const out = lib.fail("upstream", "Saving the file to Google Drive failed: " + ((e && e.message) || "no answer"), 502);
  /* the status stays: 401 and 403 let the other identity try */
  if (e && e.status) out.status = e.status;
  if (e && e.googleMessage) out.googleMessage = e.googleMessage;
  return out;
}

/* LOG: TIMESTAMP, USER, ACTION, DETAILS. Never lets a failure break an action. */
async function appendLog(user, action, details) {
  try {
    const rows = await read(lib.TABS.log, "A:A");
    const row = rows.length + 1;
    await writeCells({
      raw: [],
      typed: [{ range: `'${lib.TABS.log}'!A${row}:D${row}`, values: [[nowText(), String(user.email || ""), action, String(details || "").slice(0, 500)]] }]
    });
  } catch (_) { /* the action itself already succeeded */ }
}

function findRow(rows, row, what) {
  const number = Number(row);
  const hit = (rows || []).find(r => r.row === number);
  if (!hit) throw lib.fail("invalid_row", `That ${what} is no longer in the sheet. Press Refresh and try again.`, 409);
  return hit;
}

const pageInfo = (p) => ({
  pageId: p.pageId, title: p.title, fullName: p.fullName, url: p.url,
  email: p.email, program: p.program, batch: p.batch || "", match: p.match || ""
});

function overview(wb) {
  const byEmail = lib.studentsByEmail(wb.students.rows);
  const covered = new Set();
  const livePage = new Map();
  for (const p of wb.pages.rows) if (p.pageId) livePage.set(String(p.pageId), p);
  const updates = wb.updates.rows.map(r => {
    const photo = lib.normalizePhoto(r.photo, photoWidth());
    const suggested = r.password ? "" : lib.sanitizePassword(lib.generatePassword(r.lastName, r.membershipNo));
    const live = livePage.get(String(r.pageId));
    return {
      row: r.row, email: r.email, program: r.program, fullName: r.fullName, lastName: r.lastName,
      photo: { kind: photo.kind, url: photo.url, skipped: photo.kind === "other" && !allowOtherPhotos() },
      membershipNo: r.membershipNo, finalGrade: lib.formatGrade(r.finalGrade),
      password: r.password, suggestedPassword: suggested,
      pageId: r.pageId, pageStatus: r.pageStatus, status: r.status, updatedAt: r.updatedAt,
      url: live ? live.url : "", title: live ? live.title : "",
      missing: lib.missingFields({ photo: r.photo, membershipNo: r.membershipNo, finalGrade: r.finalGrade, password: r.password || suggested })
    };
  });
  const dates = wb.dates.rows.map(d => {
    const m = lib.matchPages(d, wb.pages.rows, byEmail, wb.dates.rows);
    for (const p of m.matched) covered.add(String(p.pageId));
    return {
      row: d.row, program: d.program, batch: d.batch,
      since: lib.formatDate(d.since), sinceIso: lib.isoDate(d.since),
      validUntil: lib.formatDate(d.validUntil) || lib.formatDate(lib.addYears(d.since, 2)),
      validUntilIso: lib.isoDate(d.validUntil) || lib.isoDate(lib.addYears(d.since, 2)),
      note: d.note, updatedBy: d.updatedBy, updatedAt: d.updatedAt, pagesUpdated: d.pagesUpdated,
      matched: m.matched.length, unknown: m.unknown.length, other: m.other.length,
      sample: m.matched.slice(0, 5).map(pageInfo)
    };
  });
  const programs = {};
  for (const p of wb.pages.rows) {
    const key = p.program || "(no program)";
    programs[key] = (programs[key] || 0) + 1;
  }
  const withPage = updates.filter(r => r.pageId);
  const counts = {
    rows: updates.length,
    pending: withPage.filter(r => !lib.isDone(r.status)).length,
    updated: updates.filter(r => lib.isDone(r.status)).length,
    errors: updates.filter(r => /^ERROR/i.test(r.status)).length,
    noPageId: updates.filter(r => !r.pageId).length,
    incomplete: withPage.filter(r => r.missing.length).length,
    batches: dates.length,
    pages: wb.pages.rows.length,
    students: wb.students.rows.length,
    pagesOutsideBatches: wb.pages.rows.filter(p => p.pageId && !covered.has(String(p.pageId))).length
  };
  const log = wb.log.slice(1).filter(r => (r || []).some(Boolean)).slice(-LOG_LIMIT).reverse()
    .map(r => ({ at: lib.text(r[0]), user: lib.text(r[1]), action: lib.text(r[2]), details: lib.text(r[3]) }));
  return {
    sheetId: sheetId(),
    blogId: blogId(),
    blogUrl: wb.settings.BLOG_URL || "",
    photoFolderId: photoFolderId(),
    /* The folder every QR picture is kept in, so the screen can link to it
       without a press: the staff look for the codes of a batch, not for a
       button that reads a tab. */
    qrFolderId: qrRootId(wb.settings),
    photoWidth: photoWidth(),
    logoUrl: logoUrl(),
    allowOtherPhotos: allowOtherPhotos(),
    registrationSheetId: registrationSheetId(),
    intakeTab: intake.INTAKE_TAB,
    google: {
      sheets: identity.sheets || (google.bloggerClient() ? "user" : fallbackIdentity()),
      drive: identity.drive || (google.bloggerClient() ? "user" : fallbackIdentity()),
      blogger: google.bloggerClient() ? "user" : "none",
      serviceAccount: serviceAccountEmail(),
      serviceAccountAllowed: serviceAccountAllowed()
    },
    settings: {
      membershipPassword: wb.settings.MEMBERSHIP_PASSWORD || "",
      autoSync: wb.settings.AUTO_SYNC || "",
      lastSync: wb.settings.LAST_SYNC || "",
      commentsMode: wb.settings.COMMENTS_MODE || ""
    },
    counts, programs, updates, dates, log
  };
}

/* ---------- details ---------- */

/* The picture the page should show. Pictures that are not in Google Drive are
   not pushed ("student picture comes from Google Drive, not Imgur"). */
function wantedPhoto(row) {
  const photo = lib.normalizePhoto(row.photo, photoWidth());
  if (photo.kind === "other" && !allowOtherPhotos()) return { url: "", note: "the picture is not a Google Drive link, so it was left out" };
  if (photo.kind === "none") return { url: "", note: "" };
  return { url: photo.url, note: "" };
}

/* The picture of the page of a student of the tab: the poster when its
   Google Drive file can be opened, the 2x2 picture otherwise.
   state.posters remembers the files that were checked in this run and
   state.shared the files that were opened to anyone with the link, so that
   the page shows the picture to every visitor of the blog. */
async function pagePicture(row, state) {
  const photo = wantedPhoto(row);
  const id = intake.driveFileId(row.posterUrl);
  if (!id) {
    const note = row.posterUrl && photo.url ? "the 2x2 picture is used: the poster link is not a Google Drive link" : "";
    return { url: photo.url, note: photo.note || note, from: photo.url ? "2x2" : "", facts: null };
  }
  const cache = state && state.posters;
  let facts = cache ? cache.get(id) : null;
  if (!facts) {
    facts = await posterFacts(row.posterUrl);
    if (cache) cache.set(id, facts);
  }
  if (facts.posterStatus !== "READY") {
    const note = photo.url
      ? "the poster could not be opened; the 2x2 picture is used"
      : "the poster could not be opened, and there is no 2x2 picture";
    return { url: photo.url, note: photo.note || note, from: photo.url ? "2x2" : "", facts };
  }
  let note = "";
  if (state && state.shared && !state.shared.has(id)) {
    try { await via("drive", "share", id); state.shared.add(id); }
    catch (_) { note = "the poster could not be opened to everyone with the link; it may not show on the page"; }
  }
  return { url: lib.normalizePhoto(row.posterUrl, photoWidth()).url, note, from: "poster", facts };
}

/* ---------- a picture on a page that nobody else can see ----------

   The page of a student is read by strangers, and a poster is a file in a Drive
   folder that is not public. A page that carries a picture whose file is only
   open to the workshop shows a broken image — the little icon in a square the
   owner sent — while the workbook says the poster is READY, because READY only
   ever said "the workshop can open it".

   This is the repair, per student, on press: the id in the page's <img> is
   asked who may open it, and "anyone with the link" is added when the answer is
   no. Nothing else on the page is touched, so a page that already works is not
   rewritten. */

const PICTURE_IN_PAGE = /lh3\.googleusercontent\.com\/d\/([A-Za-z0-9_-]{10,})/;

/* What a page shows, and whether a stranger can load it. */
async function pictureOfPage(content) {
  const html = String(content || "");
  const found = PICTURE_IN_PAGE.exec(html);
  if (!found) return { fileId: "", url: "", open: false, why: "the page has no picture of a student on it" };
  const fileId = found[1];
  const url = `https://lh3.googleusercontent.com/d/${fileId}`;
  let who = [];
  try {
    const list = await via("drive", "permissions", fileId);
    who = (list && Array.isArray(list.permissions) ? list.permissions : []);
  } catch (e) {
    /* A file this account cannot even ask about is not a file it can open to
       anybody: said as it is, never guessed as public. */
    const mapped = driveError(e, "Reading who may open the picture failed");
    return { fileId, url, open: false, why: mapped.message, unknown: true };
  }
  const anyone = who.some(p => p.type === "anyone" && /reader|writer|commenter/.test(String(p.role || "")));
  return { fileId, url, open: anyone, why: anyone ? "" : "the picture is in a Drive folder only the workshop can open", who };
}

/* The runs before this fix marked a picture READY when the workshop could open
   it. This says so, in one line, beside the list of who has no poster. */
async function posterSharedReport(rows, limit) {
  const out = [];
  const seen = new Set();
  for (const row of (rows || [])) {
    if (out.length >= (limit || 30)) break;
    const id = intake.driveFileId(row.posterUrl);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    try {
      const facts = await posterFacts(row.posterUrl);
      if (facts.posterStatus !== "READY") {
        out.push({ row: row.row, fullName: row.fullName || row.displayName || "", email: row.sourceEmail || "",
          pageId: lib.text(row.pageId), status: facts.posterStatus, shared: false,
          why: "the file could not be opened by the workshop either" });
        continue;
      }
      const who = await via("drive", "permissions", id);
      const anyone = (who && Array.isArray(who.permissions) ? who.permissions : [])
        .some(p => p.type === "anyone");
      if (!anyone) {
        out.push({ row: row.row, fullName: row.fullName || row.displayName || "", email: row.sourceEmail || "",
          pageId: lib.text(row.pageId), status: "READY", shared: false,
          why: "the poster is saved, but only the workshop can open it: the page shows a broken picture" });
      }
    } catch (e) {
      out.push({ row: row.row, fullName: row.fullName || row.displayName || "", email: row.sourceEmail || "",
        pageId: lib.text(row.pageId), status: "CHECK LINK", shared: false,
        why: (driveError(e, "Reading the poster failed").message || "").slice(0, 200) });
    }
  }
  return out;
}

async function updateOneRow(row, dryRun) {
  const base = { row, status: "", fields: [], notes: [] };
  const photo = wantedPhoto(row);
  if (photo.note) base.notes.push(photo.note);
  const membershipNo = lib.sanitizeText(row.membershipNo, 60);
  const finalGrade = lib.formatGrade(row.finalGrade);
  let password = lib.sanitizePassword(row.password);
  let generated = "";
  if (!password) {
    generated = lib.sanitizePassword(lib.generatePassword(row.lastName, row.membershipNo));
    if (generated) password = generated;
    else if (row.membershipNo) base.notes.push("no last name, so no password was generated");
  }
  if (!photo.url && !membershipNo && !finalGrade && !password) {
    return { ...base, status: "NO CHANGE", notes: [...base.notes, "nothing to write: the row has no picture, number, grade or password"] };
  }
  let page;
  try { page = await getPage(row.pageId); }
  catch (e) {
    if (e && e.fatal) throw e;
    return { ...base, status: `ERROR: ${shortError(e)}`, error: true };
  }
  const next = lib.replaceDetails(page.content, { photo: photo.url, membershipNo, finalGrade, password }, { logoUrl: logoUrl() });
  const result = { ...base, title: page.title, url: page.url, fields: next.fields, notes: [...base.notes, ...next.notes], password: generated };
  if (!next.changed) return { ...result, status: "NO CHANGE" };
  if (!dryRun) {
    try { await putPage(row.pageId, lib.pagePayload(page, next.content)); }
    catch (e) {
      if (e && e.fatal) throw e;
      return { ...result, status: `ERROR: ${shortError(e)}`, error: true };
    }
  }
  return { ...result, status: "UPDATED" };
}

const detailResult = (r) => ({
  row: r.row.row, fullName: r.row.fullName, program: r.row.program, pageId: r.row.pageId,
  title: r.title || "", url: r.url || "", status: r.status, fields: r.fields || [], notes: r.notes || [],
  error: !!r.error, password: r.password || ""
});

async function updateDetails(body, user) {
  const wb = await loadWorkbook();
  const options = { mode: body.mode === "all" ? "all" : "pending", cursor: Number(body.cursor) || 0 };
  if (Array.isArray(body.only) && body.only.length) options.only = body.only;
  const { plan, skipped } = lib.planDetails(wb.updates.rows, options);
  const limit = Math.min(Math.max(Number(body.limit) || 20, 1), MAX_BATCH);
  const batch = plan.slice(0, limit);
  const dryRun = body.dryRun === true;
  const results = await runPages(batch, row => updateOneRow(row, dryRun));
  const raw = [];
  const typed = [];
  const cols = wb.updates.columns;
  for (const r of results) {
    raw.push({ range: lib.cellRange(lib.TABS.updates, cols, r.row.row, "status"), values: [[r.status]] });
    if (r.password) raw.push({ range: lib.cellRange(lib.TABS.updates, cols, r.row.row, "password"), values: [[r.password]] });
    if (r.status === "UPDATED") typed.push({ range: lib.cellRange(lib.TABS.updates, cols, r.row.row, "updatedAt"), values: [[nowText()]] });
  }
  if (!dryRun && batch.length) await writeCells({ raw, typed });
  const summary = { updated: 0, unchanged: 0, errors: 0 };
  for (const r of results) {
    if (r.error) summary.errors++;
    else if (r.status === "UPDATED") summary.updated++;
    else summary.unchanged++;
  }
  if (!dryRun && batch.length) {
    await appendLog(user, "UPDATE DETAILS", `${options.mode}: ${summary.updated} updated, ${summary.unchanged} unchanged, ${summary.errors} errors`);
  }
  const remaining = plan.length - batch.length;
  return {
    dryRun, mode: options.mode, processed: batch.length, remaining, skipped, done: remaining === 0,
    nextCursor: batch.length ? batch[batch.length - 1].row : options.cursor,
    summary, results: results.map(detailResult)
  };
}

async function inspectRow(body) {
  const wb = await loadWorkbook();
  const row = findRow(wb.updates.rows, body.row, "row");
  if (!row.pageId) throw lib.fail("no_page", "This row has no Page ID yet.", 409);
  const page = await getPage(row.pageId);
  const photo = wantedPhoto(row);
  const wanted = {
    photo: photo.url,
    membershipNo: lib.sanitizeText(row.membershipNo, 60),
    finalGrade: lib.formatGrade(row.finalGrade),
    password: lib.sanitizePassword(row.password || lib.generatePassword(row.lastName, row.membershipNo))
  };
  const next = lib.replaceDetails(page.content, wanted, { logoUrl: logoUrl() });
  return {
    row: row.row, fullName: row.fullName, program: row.program,
    title: page.title, url: page.url, pageStatus: page.status,
    now: lib.readPageFields(page.content), wanted, changes: next.fields, notes: next.notes, same: !next.changed
  };
}

async function setPassword(body, user) {
  const wb = await loadWorkbook();
  const row = findRow(wb.updates.rows, body.row, "row");
  const password = lib.sanitizePassword(body.password);
  await writeCells({ raw: [{ range: lib.cellRange(lib.TABS.updates, wb.updates.columns, row.row, "password"), values: [[password]] }], typed: [] });
  await appendLog(user, "SET PASSWORD", `${row.fullName} (row ${row.row})`);
  return { row: row.row, fullName: row.fullName, password };
}

async function generatePasswords(body, user) {
  const wb = await loadWorkbook();
  const only = Array.isArray(body.rows) && body.rows.length ? new Set(body.rows.map(Number)) : null;
  const overwrite = body.overwrite === true;
  const dryRun = body.dryRun === true;
  const picks = [];
  for (const row of wb.updates.rows) {
    if (only && !only.has(row.row)) continue;
    if (!overwrite && row.password) continue;
    const password = lib.sanitizePassword(lib.generatePassword(row.lastName, row.membershipNo));
    if (!password) continue;
    picks.push({ row: row.row, fullName: row.fullName, lastName: row.lastName, membershipNo: row.membershipNo, password, previous: row.password });
  }
  if (!dryRun && picks.length) {
    await writeCells({
      raw: picks.map(p => ({ range: lib.cellRange(lib.TABS.updates, wb.updates.columns, p.row, "password"), values: [[p.password]] })),
      typed: []
    });
    await appendLog(user, "GENERATE PASSWORDS", `${picks.length} passwords (first 3 letters of the last name + last 3 of the membership number)`);
  }
  return { dryRun, overwrite, count: picks.length, picks };
}

/* ---------- dates ---------- */

function dateTargets(wb, d, body) {
  const byEmail = lib.studentsByEmail(wb.students.rows);
  const options = body.byTitle === true ? { byTitle: lib.assignByTitle(wb.pages.rows, wb.dates.rows) } : {};
  const m = lib.matchPages(d, wb.pages.rows, byEmail, wb.dates.rows, options);
  let targets = m.matched;
  if (Array.isArray(body.pageIds) && body.pageIds.length) {
    const wanted = new Set(body.pageIds.map(String));
    targets = targets.filter(p => wanted.has(String(p.pageId)));
  }
  return { ...m, targets };
}

const PREVIEW_NOW_LIMIT = 40;

/* VALID UNTIL: the date of the batch, or SINCE + 2 years when it is empty, as
   the old script did. A date that cannot be read is an error, never a silent
   fallback to SINCE + 2 years. */
function untilInfo(d) {
  if (d.validUntil) {
    const until = lib.formatDate(d.validUntil);
    return until ? { until, computed: false, invalid: false } : { until: "", computed: false, invalid: true };
  }
  return { until: lib.formatDate(lib.addYears(d.since, 2)), computed: true, invalid: false };
}
const untilText = (d) => untilInfo(d).until;

async function previewDates(body) {
  const wb = await loadWorkbook();
  const d = findRow(wb.dates.rows, body.row, "batch");
  const m = dateTargets(wb, d, body);
  const until = untilInfo(d);
  // The dates the pages of this batch show right now (the old script's preview).
  const now = await runPages(m.matched.slice(0, PREVIEW_NOW_LIMIT), async (page) => {
    try {
      const fields = lib.readPageFields((await getPage(page.pageId)).content);
      return { ...pageInfo(page), since: fields.since, validUntil: fields.validUntil, dateOfMembership: fields.dateOfMembership, error: "" };
    } catch (e) {
      if (e && e.fatal) throw e;
      return { ...pageInfo(page), since: "", validUntil: "", dateOfMembership: "", error: shortError(e) };
    }
  });
  return {
    row: d.row, program: d.program, batch: d.batch,
    since: lib.formatDate(d.since), validUntil: until.until, computedUntil: until.computed,
    matched: m.matched.map(pageInfo), unknown: m.unknown.map(pageInfo), other: m.other.map(pageInfo),
    now, nowShown: now.length
  };
}

async function updateDates(body, user) {
  const wb = await loadWorkbook();
  const d = findRow(wb.dates.rows, body.row, "batch");
  const since = lib.formatDate(d.since);
  if (!since) {
    throw lib.fail(d.since ? "invalid_date" : "missing_date",
      d.since ? "The SINCE date of this batch cannot be read. Edit the batch and enter a real date."
        : "This batch has no SINCE date. Edit the batch and set the date first.", 409);
  }
  const info = untilInfo(d);
  if (info.invalid) throw lib.fail("invalid_until", "The VALID UNTIL date of this batch cannot be read. Edit the batch and enter a real date.", 409);
  const until = info.until;
  if (lib.toDate(until) < lib.toDate(since)) {
    throw lib.fail("invalid_until", "The VALID UNTIL date is earlier than the SINCE date. Edit the batch first.", 409);
  }
  const m = dateTargets(wb, d, body);
  const dryRun = body.dryRun === true;
  const results = await runPages(m.targets, async (page) => {
    const base = { page, status: "", fields: [], notes: [] };
    let live;
    try { live = await getPage(page.pageId); }
    catch (e) {
      if (e && e.fatal) throw e;
      return { ...base, status: `ERROR: ${shortError(e)}`, error: true };
    }
    const next = lib.replaceDates(live.content, since, until);
    const result = { ...base, fields: next.fields, notes: next.notes };
    if (!next.changed) return { ...result, status: "DATES UNCHANGED" };
    if (!dryRun) {
      try { await putPage(page.pageId, lib.pagePayload(live, next.content)); }
      catch (e) {
        if (e && e.fatal) throw e;
        return { ...result, status: `ERROR: ${shortError(e)}`, error: true };
      }
    }
    return { ...result, status: "UPDATED" };
  });
  const updated = results.filter(r => r.status === "UPDATED").length;
  const errors = results.filter(r => r.error).length;
  if (!dryRun) {
    const cols = wb.dates.columns;
    const typed = [
      { range: lib.cellRange(lib.TABS.dates, cols, d.row, "updatedAt"), values: [[nowText()]] },
      { range: lib.cellRange(lib.TABS.dates, cols, d.row, "pagesUpdated"), values: [[updated]] }
    ];
    if (d.updatedBy !== user.email) typed.push({ range: lib.cellRange(lib.TABS.dates, cols, d.row, "updatedBy"), values: [[String(user.email || "")]] });
    // An empty VALID UNTIL is filled in with SINCE + 2 years, so the sheet says what the pages say.
    if (info.computed) typed.push({ range: lib.cellRange(lib.TABS.dates, cols, d.row, "validUntil"), values: [[lib.isoDate(lib.addYears(d.since, 2))]] });
    await writeCells({ raw: [], typed });
    await appendLog(user, "UPDATE DATES", `${d.program} ${d.batch}: ${since} to ${until} — ${updated} of ${m.targets.length} pages`);
  }
  return {
    dryRun, row: d.row, program: d.program, batch: d.batch, since, validUntil: until, computedUntil: info.computed,
    matched: m.matched.length, unknown: m.unknown.length, selected: m.targets.length,
    updated, unchanged: results.length - updated - errors, errors,
    results: results.map(r => ({ ...pageInfo(r.page), status: r.status, fields: r.fields, notes: r.notes, error: !!r.error }))
  };
}

async function saveDates(body, user) {
  const wb = await loadWorkbook();
  const d = findRow(wb.dates.rows, body.row, "batch");
  const since = lib.isoDate(body.since);
  if (!since) throw lib.fail("invalid_date", "Enter a valid SINCE date.", 400);
  const cols = wb.dates.columns;
  const raw = [];
  const typed = [{ range: lib.cellRange(lib.TABS.dates, cols, d.row, "since"), values: [[since]] }];
  let until = "";
  if (body.validUntil !== undefined) {
    const given = String(body.validUntil === null ? "" : body.validUntil).trim();
    until = given ? lib.isoDate(given) : "";
    if (given && !until) throw lib.fail("invalid_until", "Enter a valid VALID UNTIL date, or leave it empty to use SINCE + 2 years.", 400);
    if (until && until < since) throw lib.fail("invalid_until", "The VALID UNTIL date cannot be earlier than the SINCE date.", 400);
    typed.push({ range: lib.cellRange(lib.TABS.dates, cols, d.row, "validUntil"), values: [[until]] });
  }
  if (body.program !== undefined) raw.push({ range: lib.cellRange(lib.TABS.dates, cols, d.row, "program"), values: [[lib.sanitizeText(body.program, 20).toUpperCase()]] });
  if (body.batch !== undefined) raw.push({ range: lib.cellRange(lib.TABS.dates, cols, d.row, "batch"), values: [[lib.sanitizeText(body.batch, 40).toUpperCase()]] });
  if (body.note !== undefined) raw.push({ range: lib.cellRange(lib.TABS.dates, cols, d.row, "note"), values: [[lib.sanitizeText(body.note, 200)]] });
  await writeCells({ raw, typed });
  await appendLog(user, "EDIT BATCH", `${d.program} ${d.batch} (row ${d.row})`);
  return { row: d.row, program: body.program !== undefined ? lib.sanitizeText(body.program, 20).toUpperCase() : d.program,
    batch: body.batch !== undefined ? lib.sanitizeText(body.batch, 40).toUpperCase() : d.batch,
    since, validUntil: until };
}

/* ---------- pages ---------- */

const fullNameFromTitle = (title) => title.replace(/,\s*[^,]+$/, "").trim();

/* Walks the pages of the blog and refreshes the FOR BLOGGER rows that exist:
   title, status and link. Pages that are not in the sheet are only counted:
   the sheet is a list of passers, not a copy of the whole blog. */
async function syncPages(body, user) {
  const wb = await loadWorkbook();
  const byId = new Map();
  for (const row of wb.pages.rows) byId.set(String(row.pageId), row);
  const start = Math.max(Number(body.start) || 0, 0);
  const max = Math.min(Math.max(Number(body.max) || 2000, 1), 5000);
  const dryRun = body.dryRun === true;
  let pageToken = body.pageToken ? String(body.pageToken) : "";
  let skip = pageToken ? 0 : start;
  let processed = 0;
  let notInSheet = 0;
  let done = false;
  const seen = new Set();
  const changes = [];
  while (processed < max && !done) {
    const query = `?maxResults=500&fields=${encodeURIComponent(PAGE_FIELDS)}` + (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "");
    const data = await bloggerCall("/pages" + query);
    const items = Array.isArray(data.items) ? data.items : [];
    for (const item of items) {
      if (skip > 0) { skip--; continue; }
      if (processed >= max) break;
      processed++;
      const id = String(item.id);
      seen.add(id);
      const row = byId.get(id);
      if (!row) { notInSheet++; continue; }
      const title = lib.text(item.title);
      const status = item.status === "DRAFT" ? "Draft" : "Published";
      const url = lib.text(item.url) || row.url;
      if (title !== row.title || status !== row.pageStatus || url !== row.url) changes.push({ row: row.row, title, status, url });
    }
    pageToken = data.nextPageToken || "";
    done = !pageToken;
  }
  if (!dryRun && changes.length) {
    const cols = wb.pages.columns;
    const raw = [];
    for (const c of changes) {
      raw.push({ range: lib.cellRange(lib.TABS.pages, cols, c.row, "title"), values: [[c.title]] });
      raw.push({ range: lib.cellRange(lib.TABS.pages, cols, c.row, "pageStatus"), values: [[c.status]] });
      raw.push({ range: lib.cellRange(lib.TABS.pages, cols, c.row, "url"), values: [[c.url]] });
    }
    await writeCells({ raw, typed: [] });
    await appendLog(user, "REFRESH PAGES", `${changes.length} rows refreshed, ${notInSheet} blog pages are not in the sheet`);
  }
  const missing = done ? wb.pages.rows.filter(r => r.pageId && !seen.has(String(r.pageId))) : [];
  return {
    dryRun, start, walked: start + processed, done,
    next: done ? null : { start: start + processed, pageToken },
    changed: changes.length, notInSheet, missing: missing.length,
    sample: changes.slice(0, 50),
    missingSample: missing.slice(0, 50).map(p => ({ row: p.row, title: p.title, url: p.url }))
  };
}

/* ---------- pictures in Drive ---------- */

const IMAGE_LIMIT = 50000;
const FOLDER_LIMIT = 1000;
const FOLDER_CONCURRENCY = 8;
const DRIVE_LIST_FIELDS = "nextPageToken,files(id,name,mimeType,modifiedTime,permissions(type,role),thumbnailLink)";

/* A small copy of a picture, made by Drive (`=s220` asks for 220 pixels on its
   longest side). The link Drive hands out lives about an hour, which is long
   enough for the screen that asked for it and short enough to be no use to
   anybody else. When the file has no thumbnail — a format Drive does not
   render — the picture's own address is used instead: the page of the blog
   already shows it to anyone with the link. */
function thumbOf(file, width) {
  const url = String((file && file.thumbnailLink) || "");
  return url ? url.replace(/=s\d+(-\w+)?$/, "=s" + (width || 220)) : "";
}

/* The address of a picture the page already shows, asked for at a size that
   fits a row of a table (`=w400` becomes `=w220`). */
function smallPicture(url, width) {
  const raw = lib.text(url);
  if (!raw) return "";
  return /\/(d\/[A-Za-z0-9_-]{10,})=w\d+$/.test(raw)
    ? raw.replace(/=w\d+$/, "=w" + (width || 220))
    : raw;
}

/* One page after the other of one folder: its pictures and its folders. */
async function listFolder(folder, take) {
  const query = `'${folder.replace(/'/g, "\\'")}' in parents and trashed = false and ` +
    "(mimeType contains 'image/' or mimeType = 'application/vnd.google-apps.folder')";
  const files = [];
  let pageToken = "";
  do {
    const path = `/drive/v3/files?q=${encodeURIComponent(query)}` +
      `&fields=${encodeURIComponent(DRIVE_LIST_FIELDS)}` +
      "&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true" +
      (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "");
    let data;
    try { data = await via("drive", "get", path); }
    catch (e) { throw driveError(e, "Listing the Drive folder failed"); }
    for (const f of data.files || []) files.push(f);
    pageToken = data.nextPageToken || "";
  } while (pageToken && files.length < take);
  return { files, more: !!pageToken };
}

/* The pictures of a folder and of every folder inside it. The posters are kept
   as "POSTER PASSERS PER PROGRAM" / program / batch / picture, so the folder
   itself usually holds no picture at all. */
async function listImages(folder) {
  const images = [];
  const seen = new Set([folder]);
  let queue = [{ id: folder, name: "" }];
  let truncated = false;
  while (queue.length && !truncated) {
    const level = queue;
    queue = [];
    const listed = await runPages(level, async (item) => {
      try {
        const out = await listFolder(item.id, IMAGE_LIMIT);
        return { item, files: out.files, more: out.more };

      } catch (e) {
        return { item, error: e };
      }
    }, FOLDER_CONCURRENCY);
    const next = [];
    for (const entry of listed) {
      if (entry.error) {
        /* A folder that vanished while the scan ran is not a problem; anything
           else (no access, not found at the top) is the answer to the scan. */
        if (entry.item.id === folder || entry.error.status !== 404 || entry.error.fatal) throw entry.error;
        continue;
      }
      for (const f of entry.files) {
        const id = String(f.id || "");
        if (!id || seen.has(id)) continue;
        const mime = String(f.mimeType || "");
        if (mime.startsWith("application/vnd.google-apps.")) {
          if (seen.size < FOLDER_LIMIT) { seen.add(id); next.push({ id, name: String(f.name || "") }); }
          else truncated = true;
        } else if (mime.startsWith("image/")) {
          images.push({
            id,
            name: String(f.name || ""),
            /* A small copy of the picture, made by Drive, so the staff can see
               whose face is on the file without opening it in another tab. */
            thumb: thumbOf(f),
            previewUrl: thumbOf(f, 1600) || lib.normalizePhoto(`https://drive.google.com/file/d/${id}/view`, 1600).url,
            folder: entry.item.name,
            /* When a poster is uploaded again it is a new file with the same
               name; the newer upload is the picture that counts. */
            modifiedTime: String(f.modifiedTime || ""),
            public: (f.permissions || []).some(p => p.type === "anyone")
          });
        }
      }
      if (entry.more || images.length >= IMAGE_LIMIT) truncated = true;
    }
    queue = next;
  }
  return { files: images, folders: Math.max(0, seen.size - 1), truncated };
}

async function scanPhotos(body) {
  const folder = String(body.folderId || "").trim() || photoFolderId();
  if (!folder) throw lib.fail("no_folder", "Enter the Drive folder that holds the student pictures.", 400);
  const listing = await listImages(folder);
  const files = listing.files;
  const wb = await loadWorkbook();
  const rows = wb.updates.rows.filter(r => body.all === true || !r.photo);
  const m = lib.matchPhotos(rows, files);
  const isPublic = new Map(files.map(f => [f.id, f.public]));
  return {
    folderId: folder, files: files.length, folders: listing.folders, truncated: listing.truncated,
    rows: rows.length,
    matches: m.matches.map(x => ({
      row: x.row.row, fullName: x.row.fullName, program: x.row.program,
      fileId: x.file.id, fileName: x.file.name, folder: x.file.folder, how: x.how, public: !!isPublic.get(x.file.id)
    })),
    ambiguous: m.ambiguous.map(x => ({
      row: x.row.row, fullName: x.row.fullName, program: x.row.program,
      files: x.files.map(f => ({ fileId: f.id, fileName: f.name, folder: f.folder }))
    })),
    unmatchedFiles: m.unmatchedFiles.slice(0, 300).map(f => ({ fileId: f.id, fileName: f.name, folder: f.folder })),
    rowsWithoutFile: m.rowsWithoutFile.map(r => ({ row: r.row, fullName: r.fullName, program: r.program })),
    skipped: m.skippedFiles.slice(0, 100).map(f => ({ fileId: f.id, fileName: f.name, folder: f.folder }))
  };
}

async function applyPhotos(body, user) {
  const picks = Array.isArray(body.picks) ? body.picks : [];
  if (!picks.length) throw lib.fail("nothing_to_do", "Choose at least one picture.", 400);
  const wb = await loadWorkbook();
  const raw = [];
  const applied = [];
  for (const pick of picks.slice(0, 500)) {
    const row = findRow(wb.updates.rows, pick.row, "row");
    const id = lib.text(pick.fileId);
    if (!/^[A-Za-z0-9_-]{10,}$/.test(id)) throw lib.fail("invalid_file", "That is not a Google Drive file id.", 400);
    const photo = lib.normalizePhoto(id, photoWidth());
    raw.push({ range: lib.cellRange(lib.TABS.updates, wb.updates.columns, row.row, "photo"), values: [[photo.url]] });
    applied.push({ row: row.row, fullName: row.fullName, url: photo.url });
  }
  await writeCells({ raw, typed: [] });
  await appendLog(user, "SET PICTURES", `${applied.length} pictures from Google Drive`);
  return { applied };
}

const PUBLIC_BATCH = 100;

/* "Anyone with the link can view" for one picture or for a list of them. A
   picture that is not shared that way shows as a broken image on the public
   page. One file that fails does not stop the others. */
async function makePhotosPublic(body) {
  const ids = [...new Set((Array.isArray(body.fileIds) ? body.fileIds : [body.fileId]).map(lib.text).filter(Boolean))];
  if (!ids.length) throw lib.fail("nothing_to_do", "Choose at least one picture.", 400);
  if (ids.length > PUBLIC_BATCH) throw lib.fail("too_many", `Make at most ${PUBLIC_BATCH} pictures public at a time.`, 400);
  for (const id of ids) {
    if (!/^[A-Za-z0-9_-]{10,}$/.test(id)) throw lib.fail("invalid_file", "That is not a Google Drive file id.", 400);
  }
  const done = [];
  const failed = [];
  for (const id of ids) {
    try { await via("drive", "share", id); done.push(id); }
    catch (e) {
      if (e && e.fatal) throw e;
      const mapped = driveError(e, "Making the picture public failed");
      failed.push({ fileId: id, error: mapped.message, code: mapped.code || "upstream", status: mapped.status || 502 });
    }
  }
  if (!done.length) {
    const first = failed[0];
    const error = lib.fail(first.code, first.error, first.status);
    if (first.code === "google_reauth_required") error.fatal = true;
    throw error;
  }
  return { public: true, fileId: ids.length === 1 ? done[0] : "", fileIds: done, failed };
}

const makePhotoPublic = (body) => makePhotosPublic({ fileIds: [body.fileId] });

/* ---------- a new batch: the list of students ---------- */

/* The staff upload a CSV or Excel list; every student is looked up in the
   registration sheet by e-mail; the rows are saved in the tab "FOR POSTER
   (THIS WEEK)" of the ACTI workbook, the list the posters of the passers are
   made from after the exam. The poster, page, QR, result and e-mail steps
   work from that tab. */

const REGISTRATION_HEAD = "A1:AZ10";
const LIST_LIMIT = 2000;
const UPLOAD_LIMIT = 5 * 1024 * 1024;
const INTAKE_VIEW_LIMIT = 500;

function registrationSheetId(body) {
  const given = lib.text(body && body.registrationSheetId);
  if (!given) return env("BLOGGER_REGISTRATION_SHEET_ID", intake.DEFAULT_REGISTRATION_SHEET_ID);
  const id = intake.sheetIdFrom(given);
  if (!id) throw lib.fail("invalid_sheet", "That is not a Google Sheets link or id.", 400);
  return id;
}

function registrationError(e) {
  if (e && e.code && e.status && e.code !== "upstream") return e;
  const status = e && e.status;
  const said = (e && (e.googleMessage || e.message)) || "no access";
  if (status === 401 || status === 403 || status === 404) {
    return lib.fail("registration_not_shared",
      `The Control Center cannot open the registration sheet (${said}). Share it with ${who("sheets")} as Viewer or Editor, then try again.`, 403);
  }
  if (e && e.name === "GmailReauthRequired") return lib.fail("google_reauth_required", e.message, 401);
  return lib.fail("upstream", `Reading the registration sheet failed: ${said}`, 502);
}

/* Every response tab of the registration sheet, by e-mail address. Only the
   columns that are needed are read: the header row first, then the block
   from the first to the last of those columns. */
async function loadRegistration(id, options) {
  let sheets;
  try { sheets = await via("sheets", "metaIn", id); }
  catch (e) { throw registrationError(e); }
  const tabs = [];
  for (const sheet of sheets) {
    const title = lib.text((sheet.properties || sheet).title);
    if (!title) continue;
    let head;
    try { head = await via("sheets", "readIn", id, title, REGISTRATION_HEAD, "FORMATTED_STRING"); }
    catch (e) {
      if (options && options.strict) throw registrationError(e);
      continue; // a chart or a tab that cannot be read as values
    }
    const headerAt = intake.registrationHeaderRow(head);
    if (headerAt < 0) continue;
    const cols = intake.findRegistrationColumns(head[headerAt]);
    const last = lib.colLetter(Math.max(...Object.values(cols)));
    let rows;
    try { rows = await via("sheets", "readIn", id, title, `A${headerAt + 1}:${last}`, "FORMATTED_STRING"); }
    catch (e) { throw registrationError(e); }
    tabs.push({ title, rows });
  }
  if (!tabs.length) {
    throw lib.fail("registration_columns",
      "No tab of the registration sheet has an \"Email Address\" column. Check the link of the registration sheet.", 409);
  }
  return intake.indexRegistration(tabs);
}

/* The uploaded file -> the rows of the list. */
function readUpload(body) {
  const file = body && body.file;
  if (!file || typeof file !== "object") throw lib.fail("no_file", "Choose the CSV or Excel file of the students first.", 400);
  if (typeof file.base64 === "string" && file.base64.length > UPLOAD_LIMIT) {
    throw lib.fail("file_too_large", "The file is too large (more than about 3.5 MB). Save the list as CSV and try again.", 413);
  }
  let parsed;
  try { parsed = intake.readList(file); }
  catch (e) { throw lib.fail("bad_file", e.message || "The file could not be read.", 400); }
  const list = intake.listFromRows(parsed.rows);
  if (!list.rows.length) {
    throw lib.fail("no_students",
      "No student was found in the file. The first row must be the header: " + intake.LIST_HEADERS.join(", ") + ".", 400);
  }
  if (list.rows.length > LIST_LIMIT) {
    throw lib.fail("too_many", `The file has ${list.rows.length} students. Upload at most ${LIST_LIMIT} at a time.`, 400);
  }
  const program = lib.text(body.program);
  const batch = lib.text(body.batch);
  for (const row of list.rows) {
    if (!row.program && program) row.program = program;
    if (!row.batch && batch) row.batch = batch;
  }
  const missingColumns = intake.LIST_FIELDS.filter(f => list.fields[f.key] === undefined).map(f => f.header);
  return { name: parsed.name, kind: parsed.kind, sheetName: parsed.sheetName || "", rows: list.rows, missingColumns };
}

function omitPosterPreviewRows(upload, rawLines) {
  if (rawLines === undefined) return;
  if (!Array.isArray(rawLines) || rawLines.length > LIST_LIMIT) {
    throw lib.fail("bad_omissions", "The deleted preview rows could not be read. Generate the poster-list preview again.", 400);
  }
  const existing = new Set((upload.rows || []).map(row => Number(row.line)));
  const omitted = new Set();
  for (const raw of rawLines) {
    const line = Number(raw);
    if (!Number.isInteger(line) || line < 2 || !existing.has(line) || omitted.has(line)) {
      throw lib.fail("bad_omissions", "A deleted preview row no longer matches the uploaded list. Generate the preview again.", 400);
    }
    omitted.add(line);
  }
  upload.rows = upload.rows.filter(row => !omitted.has(Number(row.line)));
}

function intakeSummary(upload, id, index, merged) {
  return {
    file: { name: upload.name, kind: upload.kind, sheetName: upload.sheetName, students: merged.students.length, missingColumns: upload.missingColumns },
    registration: { sheetId: id, tabs: index.tabs, rows: index.rows, duplicates: index.duplicates },
    total: merged.students.length,
    ready: merged.ready.length,
    blocked: merged.blocked.length,
    needsAttention: merged.students.filter(s => s.needsAttention).length,
    publicHold: merged.students.filter(s => phase3PrivacyHold(s)).length,
    students: merged.students.map(s => ({ ...s, publicHold: Boolean(phase3PrivacyHold(s)) }))
  };
}

/* Reads the list and looks every student up. Nothing is written. */
async function intakeCheck(body) {
  const upload = readUpload(body);
  const id = registrationSheetId(body);
  const index = await loadRegistration(id);
  const merged = intake.mergeList(upload.rows, index);
  const summary = intakeSummary(upload, id, index, merged);
  const doneUpdates = await phase3DoneUpdates();
  let savedRows = [];
  try { savedRows = (await readIntakeTab()).rows; }
  catch (_) { /* the registration-file preview still works without the saved tab */ }
  const doneKeys = new Set(savedRows
    .filter(row => phase3Done(row, doneUpdates))
    .map(intake.intakeKey));
  summary.students = summary.students.map(student => ({
    ...student,
    phase3Done: doneKeys.has(intake.intakeKey(student))
  }));
  return { dryRun: true, ...summary };
}

const intakeRange = (range) => `'${intake.INTAKE_TAB}'!${range}`;

/* The tab with its headers; it is created when the workbook has none. The
   tab already exists with the 14 columns, EXAM DATE and WEEK: the columns
   the system needs are appended the first time a list is saved, and what is
   in the tab is never moved. */
async function ensureIntakeTab(extraRows) {
  const title = intake.INTAKE_TAB;
  const lastColumn = lib.colLetter(intake.INTAKE_HEADERS.length - 1);
  const sheets = await via("sheets", "meta");
  const found = sheets.map(s => s.properties || s).find(p => String(p.title) === title);
  if (!found) {
    try {
      await via("sheets", "add", title, Math.max(1000, extraRows + 1), intake.INTAKE_HEADERS.length);
    } catch (e) {
      if (!/already exists/i.test(String(e.googleMessage || ""))) throw sheetsError(e, `Creating the ${title} tab failed`);
    }
    await writeCells({ raw: [{ range: intakeRange(`A1:${lastColumn}1`), values: [intake.INTAKE_HEADERS] }], typed: [] });
    return { ...intake.parseIntake([intake.INTAKE_HEADERS]), heads: intake.INTAKE_HEADERS, created: true, nextRow: 2 };
  }
  let values = await read(title, `A1:${lastColumn}`);
  let heads = (values[0] || []).map(lib.normHeader);
  const missing = intake.INTAKE_HEADERS.filter(h => !heads.includes(h));
  if (missing.length) {
    const start = heads.reduce((n, h, i) => (h ? i + 1 : n), 0);
    try { await via("sheets", "grid", title, 1, start + missing.length); }
    catch (e) { throw sheetsError(e, `Widening the ${title} tab failed`); }
    await writeCells({ raw: [{ range: intakeRange(`${lib.colLetter(start)}1:${lib.colLetter(start + missing.length - 1)}1`), values: [missing] }], typed: [] });
    values = await read(title, `A1:${lastColumn}`);
    heads = (values[0] || []).map(lib.normHeader);
  }
  const parsed = intake.parseIntake(values);
  return { ...parsed, heads, created: false, nextRow: parsed.rows.length ? parsed.rows[parsed.rows.length - 1].row + 1 : 2 };
}

const INTAKE_EDITABLE_KEYS = new Set(intake.LIST_FIELDS.map(field => field.key));

function applyIntakeEdits(rows, edits) {
  if (edits === undefined) return rows;
  if (!Array.isArray(edits) || edits.length > LIST_LIMIT) {
    throw lib.fail("bad_edits", "The edited list could not be read. Reload the preview and try again.", 400);
  }
  const byLine = new Map(rows.map(row => [Number(row.line), row]));
  for (const edit of edits) {
    const line = Number(edit && edit.line);
    const row = byLine.get(line);
    const fields = edit && edit.fields;
    if (!row || !fields || typeof fields !== "object" || Array.isArray(fields)) {
      throw lib.fail("bad_edits", "One edited row no longer matches the uploaded list. Check the preview and try again.", 400);
    }
    const explicit = new Set(Array.isArray(row.__explicitFields) ? row.__explicitFields : []);
    for (const [key, value] of Object.entries(fields)) {
      if (!INTAKE_EDITABLE_KEYS.has(key) || typeof value !== "string" || value.length > 4000) {
        throw lib.fail("bad_edits", "The edited list contains an unsupported or too-long field.", 400);
      }
      row[key] = value.trim();
      explicit.add(key);
    }
    if (["firstName", "middleName", "lastName"].some(key => Object.prototype.hasOwnProperty.call(fields, key)) && !Object.prototype.hasOwnProperty.call(fields, "fullName")) {
      row.fullName = intake.fullNameOf(row);
      explicit.add("fullName");
    }
    row.__explicitFields = [...explicit];
  }
  return rows;
}

/* Saves the list in the tab. A student whose e-mail, program and batch are
   already there is left alone and reported. */
async function intakeSave(body, user) {
  const upload = readUpload(body);
  omitPosterPreviewRows(upload, body.omitLines);
  if (!upload.rows.length) throw lib.fail("empty_list", "Keep at least one student in the preview before saving for Poster.", 400);
  applyIntakeEdits(upload.rows, body.edits);
  const id = registrationSheetId(body);
  const index = await loadRegistration(id);
  const merged = intake.mergeList(upload.rows, index);
  const tab = await ensureIntakeTab(merged.students.length);
  const seen = new Set(tab.rows.map(intake.intakeKey));
  const rows = [];
  const skipped = [];
  const savedRowBySource = new Map();
  const addedAt = nowText();
  const addedBy = user && user.email;
  for (const student of merged.students) {
    const key = intake.intakeKey(student);
    if (seen.has(key)) {
      skipped.push({ line: student.line, email: student.sourceEmail, fullName: student.fullName, reason: `already in ${intake.INTAKE_TAB}` });
      continue;
    }
    seen.add(key);
    savedRowBySource.set(`${student.line}|${String(student.sourceEmail || "").toLowerCase()}`, tab.nextRow + rows.length);
    rows.push(intake.intakeRowValues(tab.heads, student, addedAt, addedBy));
  }
  const firstRow = rows.length ? tab.nextRow : 0;
  if (rows.length) {
    const width = Math.max(...rows.map(r => r.length));
    const last = lib.colLetter(width - 1);
    const values = rows.map(r => (r.length === width ? r : [...r, ...new Array(width - r.length).fill("")]));
    await writeCells({ raw: [{ range: intakeRange(`A${firstRow}:${last}${firstRow + rows.length - 1}`), values }], typed: [] });
    await appendLog(user, "NEW BATCH", `${rows.length} students saved to ${intake.INTAKE_TAB} (${upload.name || "list"})`);
  }
  const summary = intakeSummary(upload, id, index, merged);
  summary.students = summary.students.map(student => ({
    ...student,
    savedRow: savedRowBySource.get(`${student.line}|${String(student.sourceEmail || "").toLowerCase()}`) || 0
  }));
  return {
    dryRun: false, ...summary,
    tab: intake.INTAKE_TAB, created: tab.created,
    saved: rows.length, firstRow, lastRow: rows.length ? firstRow + rows.length - 1 : 0, skipped
  };
}

/* The tab for the page: the newest rows first. */
// Each server request is a separately recorded chunk, not a claim that the
// browser's entire multi-request batch finished. An unfinished record means
// its outcome must be reconciled against the workbook, Gmail and Blogger.
const RUN_HISTORY = "blogger_run_history";
const VERIFIED_HISTORY_KINDS = new Set(['failed page deletion','interrupted page review','independent Blogger update','failed QR trash','batch scoped reset','batch reset restore']);
async function beginRunHistory(kind, body, before, user) {
  if (process.env.VERCEL && !supa.enabled()) {
    throw lib.fail("history_unavailable", "Persistent run history is unavailable; no changes were made.", 503);
  }
  const record = {
    id: crypto.randomUUID(), kind, program: lib.text(body.program), batch: lib.text(body.batch),
    startedAt: new Date().toISOString(), actor: lib.text(user && user.email),
    state: "in progress — outcome requires review if interrupted", before,
    ...(kind === "Blogger update chunk" && /^[A-Za-z0-9_-]{8,100}$/.test(lib.text(body.batchRunId)) &&
      Number.isInteger(body.chunkIndex) && body.chunkIndex >= 0 && body.chunkIndex < 10000
      ? { batchRunId: lib.text(body.batchRunId), chunkIndex: body.chunkIndex } : {})
  };
  try {
    await store.create(RUN_HISTORY, record);
    if (VERIFIED_HISTORY_KINDS.has(kind)) {
      const saved = await store.get(RUN_HISTORY, record.id);
      if (!saved || saved.state !== record.state || saved.kind !== kind) throw new Error("history read-back failed");
    }
  } catch (_) { throw lib.fail("history_unavailable", "The run could not be recorded; no changes were made.", 503); }
  return record.id;
}
async function finishRunHistory(id, outcome) {
  try {
    const saved = await store.update(RUN_HISTORY, id, { state: "finished", finishedAt: new Date().toISOString(), outcome });
    if (!saved) throw new Error("missing history record");
    if (VERIFIED_HISTORY_KINDS.has(saved.kind)) {
      const verified = await store.get(RUN_HISTORY, id);
      if (!verified || verified.state !== "finished" || !require("node:util").isDeepStrictEqual(verified.outcome, outcome)) {
        throw new Error("history outcome read-back failed");
      }
    }
  } catch (_) {
    throw lib.fail("history_outcome_unknown", "The operation ran but its final summary could not be saved. Check the workbook, Gmail and Blogger before retrying.", 503);
  }
}

async function intakeView() {
  const lastColumn = lib.colLetter(intake.INTAKE_HEADERS.length - 1);
  let parsed;
  try { parsed = intake.parseIntake(await read(intake.INTAKE_TAB, `A1:${lastColumn}`)); }
  catch (e) {
    if (e && e.code === "missing_tab") return { exists: false, tab: intake.INTAKE_TAB, total: 0, ready: 0, blocked: 0, rows: [] };
    throw e;
  }
  const doneUpdates = await phase3DoneUpdates();
  const rows = markPhase3DoneByPage(parsed.rows.slice(-INTAKE_VIEW_LIMIT).reverse(), doneUpdates)
    .map(row => ({ ...row, publicHold: Boolean(phase3PrivacyHold(row)) }));
  const batchMap = new Map();
  for (const row of parsed.rows) {
    const program = lib.text(row.program);
    const batch = lib.text(row.batch);
    const key = `${lib.normProgram(program)}|${lib.normBatch(batch)}`;
    if (!batchMap.has(key)) batchMap.set(key, { program, batch, total: 0, withPage: 0, withoutPage: 0, withQr: 0, publicHold: 0, heldWithoutPage: 0 });
    const group = batchMap.get(key);
    group.total++;
    group.resulted = (group.resulted || 0) + (lib.text(row.result) ? 1 : 0);
    group.passed = (group.passed || 0) + (lib.text(row.result).toUpperCase() === "PASSED" ? 1 : 0);
    group.failed = (group.failed || 0) + (lib.text(row.result).toUpperCase() === "FAILED" ? 1 : 0);
    group.emailSent = (group.emailSent || 0) + (/^SENT$/i.test(lib.text(row.emailStatus)) ? 1 : 0);
    group.emailReview = (group.emailReview || 0) + (/^(ERROR|SENDING)/i.test(lib.text(row.emailStatus)) ? 1 : 0);
    group.phase3Updated = (group.phase3Updated || 0) + (phase3Done(row, doneUpdates) ? 1 : 0);
    group.missingPoster = (group.missingPoster || 0) + (lib.text(row.result).toUpperCase() === "PASSED" && !lib.text(row.posterUrl) ? 1 : 0);
    group.blocked = (group.blocked || 0) + (row.blocked ? 1 : 0);
    if (row.pageId) group.withPage++;
    if (row.qrStatus === "SAVED" && row.qrUrl) group.withQr++;
    if (phase3PrivacyHold(row)) {
      group.publicHold++;
      if (!row.pageId) group.heldWithoutPage++;
    }
  }
  const batches = [...batchMap.values()].map(group => ({ ...group, withoutPage: group.total - group.withPage }));
  const allHistory = (await store.list(RUN_HISTORY)).sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
  const history = allHistory.slice(0, 100);
  const runSummaries = summarizeBloggerRuns(allHistory).slice(0, 100);
  return {
    history, runSummaries,
    exists: true, tab: intake.INTAKE_TAB,
    total: parsed.rows.length,
    batches,
    ready: parsed.rows.filter(r => !r.blocked).length,
    blocked: parsed.rows.filter(r => r.blocked).length,
    needsAttention: parsed.rows.filter(r => r.needsAttention).length,
    publicHold: parsed.rows.filter(r => phase3PrivacyHold(r)).length,
    rows
  };
}

function pageRecordWorkbook(rows) {
  const guide = [
    ["FIELD / STEP", "INSTRUCTIONS"],
    ["Workflow", "Phase 1 → Phase 2 → Phase 3 → Phase 4. Save the student list in Phase 1 first."],
    ["PAGE ID", "Keep as Text. Paste the full Blogger ID (usually 19 digits); never use a rounded number or scientific notation."],
    ["LIVE URL", "Use the exact URL returned by authenticated Blogger. A draft address is not public until published; leave it blank if unavailable."],
    ["Control Center", "The saved FOR POSTER (THIS WEEK) roster is the record. This Excel file is a download/template, not a shared workbook updater."],
    ["Apps Script", "Read-only helper for Page ID discovery only. It must not write Blogger, Sheets, Drive permissions, or this record."],
    ["Page references", "If a page already exists, verify its ID/URL and title in Phase 1 before recording it. Do not guess or overwrite a different saved reference."],
    ["Export", "Download Excel records again after page creation or verification. The export includes all saved rows for one exact program and batch."],
    ["Results / certificates", "Phase 2 saves results; Phase 3 updates Blogger; Phase 4 downloads certificate and membership lists. No email is sent by Phase 3."]
  ];
  return xlsx.writeXlsx([
    { title: "Page Records", rows: [intake.PAGE_RECORD_HEADERS, ...rows.map(intake.pageRecordRow)], widths: intake.PAGE_RECORD_FIELDS.map(field => field.width), textColumns: [1, 6], hyperlinkColumns: [7, 8] },
    { title: "Guide", rows: guide, widths: [25, 115] }
  ]);
}
const excelFilePart = value => lib.text(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase() || 'ALL';
async function intakeExport(body) {
  const template = lib.text(body.kind) === 'template';
  if (!template && lib.text(body.kind) && lib.text(body.kind) !== 'records') throw lib.fail('bad_export', 'Choose the Phase 1 template or records export.', 400);
  let cohort = null;
  if (!template) cohort = phase1Cohort(await readIntakeTab(), body, { exact: true });
  const buffer = pageRecordWorkbook(template ? [] : cohort.rows);
  return {
    fileName: template ? 'phase1-page-record-template.xlsx' : `phase1_page_records_${excelFilePart(cohort.program)}_${excelFilePart(cohort.batch)}.xlsx`,
    mimeType: XLSX_MIME, base64: buffer.toString('base64'), rows: template ? 0 : cohort.rows.length,
    ...(cohort ? { scope: { program: cohort.program, batch: cohort.batch } } : {}),
    summary: template ? 'Phase 1 Excel template' : `${cohort.rows.length} Phase 1 page record(s)`
  };
}

function blankIntakeRowRange(row) {
  const last = lib.colLetter(intake.INTAKE_HEADERS.length - 1);
  return {
    range: intakeRange(`A${row}:${last}${row}`),
    values: [new Array(intake.INTAKE_HEADERS.length).fill("")]
  };
}

/* Reset only exact batch-owned records. Shared page/update rows and delivery
   evidence are inventoried but never deletion targets; external pages and QR
   files are never touched. Sheet rows are cleared in place, never deleted. */
function resetScope(body) {
  if (!lib.normProgram(body.program) || !lib.normBatch(body.batch)) throw lib.fail('scope_required', 'Choose the exact program and batch for the reset.', 400);
  return {program:lib.text(body.program), batch:lib.text(body.batch)};
}
function hash(value) { return crypto.createHash('sha256').update(stableJson(value)).digest('hex'); }
const resetSheetKey = (kind, row) => `${kind}:${row}`;
const resetStoreKey = (kind, id) => `${kind}:${id}`;
async function resetNoPoster() {
  try { return await read(intake.BLANK_TAB, `A1:${lib.colLetter(intake.BLANK_HEADERS.length - 1)}`); }
  catch (e) { if (e && e.code === 'missing_tab') return []; throw e; }
}
async function batchResetPreview(body) {
  const scope = resetScope(body);
  const [tab, wb, links, mailLog, independent, independentPages, independentMail, corrections, legacyReviews, noPoster] = await Promise.all([
    readIntakeTab(), loadWorkbook(), readResultLinks(), readMailLog(), existingResultsView(scope),
    store.list(EXISTING_PAGES), store.list('blogger_existing_mail'), store.list('blogger_existing_email_corrections'), store.list(LEGACY_MAIL_REVIEWS), resetNoPoster()
  ]);
  const rows = scopeRows(tab.rows, scope);
  const rowItems = rows.map(row => ({...studentBase(row), result:lib.text(row.result), grade:lib.text(row.grade),
    pageId:lib.text(row.pageId), pageStatus:lib.text(row.pageStatus), pageUrl:lib.text(row.liveUrl),
    qrFileId:lib.text(row.qrFileId), qrStatus:lib.text(row.qrStatus), qrUrl:lib.text(row.qrUrl),
    qrPageUrl:lib.text(row.qrPageUrl), posterUrl:lib.text(row.posterUrl), emailStatus:lib.text(row.emailStatus)}));
  const selected = new Set(rows.map(r => lib.normEmail(r.sourceEmail)).filter(Boolean));
  const sameStudent = r => selected.has(lib.normEmail(r.email)) && lib.normProgram(r.program) === lib.normProgram(scope.program);
  const pages = wb.pages.rows.filter(sameStudent), updates = wb.updates.rows.filter(sameStudent);
  const sourceLinks = links.filter(r => lib.normProgram(r.program) === lib.normProgram(scope.program) && lib.sameBatch(r.batch, scope.batch));
  const sharedRoster = tab.rows.filter(r => selected.has(lib.normEmail(r.sourceEmail)) && lib.normProgram(r.program) === lib.normProgram(scope.program) && !lib.sameBatch(r.batch, scope.batch));
  const matchingMail = mailLog.filter(r => selected.has(lib.normEmail(r.email)) && lib.normProgram(r.program) === lib.normProgram(scope.program));
  const batchId = existingBatchId(scope.program, scope.batch);
  const pageRecords = independentPages.filter(r => r.batchId === batchId || (lib.normProgram(r.program) === lib.normProgram(scope.program) && lib.sameBatch(r.batch, scope.batch)));
  const mailRecords = independentMail.filter(r => r.batchId === batchId || (lib.normProgram(r.program) === lib.normProgram(scope.program) && lib.sameBatch(r.batch, scope.batch)));
  const correctionRecords = corrections.filter(r => r.batchId === batchId);
  const legacyRecords = legacyReviews.filter(r => r.batchId === batchId);
  const blankRows = (noPoster || []).map((r, i) => ({row:i + 1, email:lib.text(r[0]), name:lib.text(r[1]), program:lib.text(r[2]), batch:lib.text(r[3])})).filter(r => r.row > 1 && lib.normProgram(r.program) === lib.normProgram(scope.program) && lib.sameBatch(r.batch, scope.batch));
  const targets = [
    ...rows.map(r => ({key:resetSheetKey('roster', r.row), kind:'roster', sheet:intake.INTAKE_TAB, row:r.row, label:`${r.displayName || r.fullName || r.sourceEmail} · roster row ${r.row}`, email:r.sourceEmail})),
    ...sourceLinks.map(r => ({key:resetSheetKey('result-link', r.sheetRow), kind:'result-link', sheet:RESULT_LINKS, row:r.sheetRow, label:`RESULT LINKS row ${r.sheetRow} · ${r.link}`, link:r.link})),
    ...blankRows.map(r => ({key:resetSheetKey('no-poster', r.row), kind:'no-poster', sheet:intake.BLANK_TAB, row:r.row, label:`${r.name || r.email} · NO POSTER row ${r.row}`, email:r.email})),
    ...(independent.batch ? [{key:resetStoreKey('independent-results', independent.batch.id), kind:'independent-results', collection:EXISTING_RESULTS, id:independent.batch.id, label:`Independent results · ${independent.batch.students.length} student(s)`}] : []),
    ...pageRecords.map(r => ({key:resetStoreKey('independent-page', r.id), kind:'independent-page', collection:EXISTING_PAGES, id:r.id, label:`Independent page link · ${r.email || r.id}`, email:r.email}))
  ];
  const shared = {pages:pages.map(r => ({row:r.row, pageId:r.pageId, title:r.title, email:r.email})), updates:updates.map(r => ({row:r.row, pageId:r.pageId, email:r.email})), legacyMail:matchingMail, sameStudentOtherBatch:sharedRoster.map(r => ({row:r.row, email:r.sourceEmail, batch:r.batch})), independentMail:mailRecords.map(r => ({id:r.id, email:r.email, status:r.status, attempts:(r.attempts || []).length})), corrections:correctionRecords.map(r => ({id:r.id, email:r.email})), legacyReviews:legacyRecords.map(r => ({id:r.id, decision:r.decision, status:r.status}))};
  const fingerprint = hash({scope, targets, rows:rowItems, shared});
  return {dryRun:true, scope, rows:rowItems, targets, shared, fingerprint,
    counts:{roster:rows.length, withResults:rows.filter(r => lib.text(r.result) || lib.text(r.grade)).length,
      withPage:rows.filter(r => lib.text(r.pageId) || lib.text(r.liveUrl)).length,
      withQr:rows.filter(r => lib.text(r.qrFileId) || lib.text(r.qrUrl)).length,
      uncertainEmail:rows.filter(r => /^(SENDING|ERROR)/i.test(lib.text(r.emailStatus))).length,
      matchingPageListRecords:pages.length, matchingUpdateRecords:updates.length, matchingResultLinks:sourceLinks.length,
      matchingLegacyEmailLog:matchingMail.length, sameStudentOtherBatchRows:sharedRoster.length, independentBatchPresent:Boolean(independent.batch),
      independentPageRecords:pageRecords.length, independentMailAttempts:mailRecords.length, noPoster:blankRows.length},
    note:'Inventory only: no backup or deletion was performed. Exact deletion candidates are listed separately. FOR BLOGGER, BLOG UPDATES, delivery history, external Blogger pages and Drive QR/poster files are preserved. Matching shared rows are references, not deletion targets. External file contents are not downloaded or modified by this inventory.'};
}

function resetTargetRange(target) {
  const headers = target.kind === 'roster' ? intake.INTAKE_HEADERS : target.kind === 'result-link' ? RESULT_LINKS_HEADERS : target.kind === 'no-poster' ? intake.BLANK_HEADERS : null;
  if (!headers || !Number.isInteger(target.row) || target.row < 2) throw lib.fail('reset_target', 'A reset target could not be identified exactly.', 409);
  return `A${target.row}:${lib.colLetter(headers.length - 1)}${target.row}`;
}
async function resetSnapshot(target) {
  if (target.collection) {
    const record = await store.get(target.collection, target.id);
    if (!record) return null;
    return {kind:'store', record};
  }
  const range = resetTargetRange(target);
  const raw = await read(target.sheet, range);
  const formula = await via('sheets', 'readIn', sheetId(), target.sheet, range, 'FORMULA');
  const values = raw[0] || [], formulas = formula[0] || [];
  if (!values.some(v => v !== '' && v !== null && v !== undefined) && !formulas.some(v => v !== '' && v !== null && v !== undefined)) return null;
  return {kind:'sheet', values, formulas};
}
function resetSelected(preview, requested) {
  if (!Array.isArray(requested) || !requested.length || requested.length > 1000 || new Set(requested).size !== requested.length) throw lib.fail('reset_targets', 'Choose distinct exact target keys from the inventory.', 400);
  const map = new Map(preview.targets.map(t => [t.key, t]));
  if (requested.some(key => !map.has(key))) throw lib.fail('reset_targets', 'A selected target is no longer in this exact batch; refresh the inventory.', 409);
  return requested.map(key => map.get(key));
}
async function resetManifest(id) {
  const manifest = await store.get(RESET_BACKUPS, id);
  if (!manifest) throw lib.fail('backup_not_found', 'That reset backup was not found.', 404);
  return manifest;
}
async function resetReadChunks(manifest) {
  const parts = [];
  for (const target of manifest.targets) {
    const part = await store.get(RESET_BODIES, `${manifest.id}:${target.key}`);
    if (!part || part.key !== target.key || part.hash !== hash(part.snapshot) || part.hash !== target.hash) throw lib.fail('backup_corrupt', `Backup content could not be verified for ${target.label}.`, 503);
    parts.push({...target, snapshot:part.snapshot});
  }
  if (hash(parts.map(p => ({key:p.key, hash:p.hash}))) !== manifest.hash) throw lib.fail('backup_corrupt', 'Backup manifest does not match its stored contents.', 503);
  return parts;
}
async function batchResetBackup(body, user) {
  if (body.confirm !== true || !lib.text(body.fingerprint)) throw lib.fail('confirm_required', 'Review the exact inventory and confirm making a backup; no reset is authorized.', 400);
  if (process.env.VERCEL && !supa.enabled()) throw lib.fail('storage_unavailable', 'Durable shared backup storage is unavailable; nothing was changed.', 503);
  const preview = await batchResetPreview(body);
  if (body.fingerprint !== preview.fingerprint) throw lib.fail('preview_changed', 'The exact inventory changed; preview again before backup.', 409);
  const targets = body.targets === undefined ? preview.targets : resetSelected(preview, body.targets);
  if (!targets.length) throw lib.fail('nothing_to_backup', 'No exact batch-owned records were found.', 409);
  const parts = [];
  for (const target of targets) {
    const snapshot = await resetSnapshot(target);
    if (!snapshot) throw lib.fail('reset_target_missing', `The exact target disappeared: ${target.label}.`, 409);
    parts.push({...target, snapshot, hash:hash(snapshot)});
  }
  const id = 'reset_' + crypto.randomUUID();
  const manifest = {id, scope:preview.scope, inventoryFingerprint:preview.fingerprint, targets:parts.map(({snapshot, ...target}) => target), hash:hash(parts.map(p => ({key:p.key, hash:p.hash}))), createdAt:new Date().toISOString(), by:lib.text(user && user.email), restoreVerified:false};
  for (const part of parts) {
    const chunk = {id:`${id}:${part.key}`, key:part.key, hash:part.hash, snapshot:part.snapshot};
    await store.create(RESET_BODIES, chunk);
    const saved = await store.get(RESET_BODIES, chunk.id);
    if (!saved || stableJson(saved) !== stableJson(chunk)) throw lib.fail('backup_uncertain', 'A backup part could not be verified; no reset was performed.', 503);
  }
  await store.create(RESET_BACKUPS, manifest);
  const saved = await store.get(RESET_BACKUPS, id);
  if (!saved || stableJson(saved) !== stableJson(manifest)) throw lib.fail('backup_uncertain', 'The backup manifest could not be verified; no reset was performed.', 503);
  return {backupId:id, scope:preview.scope, inventoryFingerprint:preview.fingerprint, targets:manifest.targets, restoreVerified:false, note:'Backup read back; restore verification is still required. No records, pages, QR or email were changed.'};
}
async function batchResetVerify(body) {
  const scope = resetScope(body);
  if (!lib.text(body.backupId)) throw lib.fail('backup_required', 'Choose a reset backup to verify.', 400);
  const manifest = await resetManifest(body.backupId);
  if (lib.normProgram(manifest.scope.program) !== lib.normProgram(scope.program) || !lib.sameBatch(manifest.scope.batch, scope.batch)) throw lib.fail('backup_scope', 'This backup belongs to a different program or batch.', 409);
  const parts = await resetReadChunks(manifest);
  const current = [];
  for (const part of parts) {
    const now = await resetSnapshot(part);
    current.push({key:part.key, label:part.label, state:!now ? 'empty' : hash(now) === part.hash ? 'unchanged' : 'changed'});
  }
  if (current.some(r => r.state === 'changed')) return {backupId:manifest.id, scope:manifest.scope, restoreVerified:false, current, note:'Backup contents are valid, but live targets changed. Do not reset or overwrite them; refresh and back up again.'};
  if (!manifest.restoreVerified) {
    const verified = {...manifest, restoreVerified:true, verifiedAt:new Date().toISOString()};
    await store.update(RESET_BACKUPS, manifest.id, verified);
    const saved = await store.get(RESET_BACKUPS, manifest.id);
    if (!saved || stableJson(saved) !== stableJson(verified)) throw lib.fail('backup_uncertain', 'Restore verification could not be saved; no reset was performed.', 503);
  }
  return {backupId:manifest.id, scope:manifest.scope, restoreVerified:true, current, targets:manifest.targets, note:'Backup chunks and restore inputs verified; no live data was changed. Restoration can write only to empty or unchanged exact targets. A separate exact deletion confirmation is still required.'};
}
function resetSheetWrite(target, snapshot) {
  const width = target.kind === 'roster' ? intake.INTAKE_HEADERS.length : target.kind === 'result-link' ? RESULT_LINKS_HEADERS.length : intake.BLANK_HEADERS.length;
  const values = snapshot ? Array.from({length:width}, (_, i) => snapshot.values[i] === undefined ? '' : snapshot.values[i]) : new Array(width).fill('');
  const raw = [], typed = [];
  if (snapshot) {
    for (let i = 0; i < width; i++) {
      const formula = snapshot.formulas[i];
      if (typeof formula === 'string' && formula.startsWith('=') && formula !== values[i]) {
        typed.push({range:lib.cellRange(target.sheet, {cell:i}, target.row, 'cell'), values:[[formula]]});
        values[i] = '';
      }
    }
  }
  raw.push({range:`'${target.sheet.replace(/'/g, "''")}'!${resetTargetRange(target)}`, values:[values]});
  return {raw, typed};
}
async function resetApply(target, snapshot) {
  if (target.collection) {
    if (snapshot) await store.create(target.collection, snapshot.record);
    else await store.remove(target.collection, target.id);
    const checked = await store.get(target.collection, target.id);
    if (snapshot ? !checked || stableJson(checked) !== stableJson(snapshot.record) : Boolean(checked)) throw lib.fail('reset_readback', `Read-back failed for ${target.label}; stop and inspect before retrying.`, 503);
    return;
  }
  const changes = resetSheetWrite(target, snapshot);
  await writeCells(changes, target.sheet);
  const checked = await resetSnapshot(target);
  if (snapshot) {
    if (!checked || checked.formulas.some((v, i) => typeof snapshot.formulas[i] === 'string' && snapshot.formulas[i].startsWith('=') && snapshot.formulas[i] !== snapshot.values[i] && v !== snapshot.formulas[i]) ||
        snapshot.values.some((v, i) => !(typeof snapshot.formulas[i] === 'string' && snapshot.formulas[i].startsWith('=') && snapshot.formulas[i] !== v) && (checked.values[i] === undefined ? '' : checked.values[i]) !== v)) throw lib.fail('reset_readback', `Restore read-back failed for ${target.label}; stop and inspect.`, 503);
  } else if (checked) throw lib.fail('reset_readback', `Clear read-back failed for ${target.label}; stop and inspect.`, 503);
}
async function batchResetRun(body, user, restore) {
  if (body.confirm !== true || !lib.text(body.backupId) || !lib.text(body.fingerprint) || !Array.isArray(body.targets) || !body.targets.length) throw lib.fail('confirm_required', 'A verified backup and a separate explicit confirmation of every exact target are required.', 400);
  if (process.env.VERCEL && !supa.enabled()) throw lib.fail('storage_unavailable', 'Shared durable storage unavailable; nothing was changed.', 503);
  const scope = resetScope(body), manifest = await resetManifest(body.backupId);
  if (lib.normProgram(manifest.scope.program) !== lib.normProgram(scope.program) || !lib.sameBatch(manifest.scope.batch, scope.batch) || !manifest.restoreVerified) throw lib.fail('backup_unverified', 'The backup must be for this exact batch and have verified restore inputs first.', 409);
  const parts = await resetReadChunks(manifest);
  if (body.targets.length > 1000 || new Set(body.targets).size !== body.targets.length || body.targets.some(k => !parts.some(p => p.key === k))) throw lib.fail('reset_targets', 'The deletion/restore list must contain distinct exact targets from this backup.', 409);
  const selected = parts.filter(p => body.targets.includes(p.key));
  const preview = await batchResetPreview(body);
  if (body.fingerprint !== manifest.inventoryFingerprint && !restore) throw lib.fail('preview_changed', 'The live inventory changed since backup; back up and verify again.', 409);
  if (body.fingerprint !== preview.fingerprint) throw lib.fail('preview_changed', 'The live inventory changed since confirmation; review it again.', 409);
  const current = [];
  for (const target of selected) {
    const now = await resetSnapshot(target);
    if (restore ? (now && hash(now) !== target.hash) : (!now || hash(now) !== target.hash)) throw lib.fail('reset_target_changed', `Target changed or is not in the expected state: ${target.label}. Nothing was changed for this request.`, 409);
    current.push({target, now});
  }
  const history = await beginRunHistory(restore ? 'batch reset restore' : 'batch scoped reset', scope, {backupId:manifest.id, selected:selected.map(t => t.key), targets:selected.map(t => ({key:t.key, label:t.label}))}, user);
  const outcomes = [];
  for (const entry of current) {
    const t = entry.target;
    if (restore && entry.now) { outcomes.push({key:t.key, status:'already_restored'}); continue; }
    try { await resetApply(t, restore ? t.snapshot : null); outcomes.push({key:t.key, status:restore ? 'restored' : 'cleared', verified:true}); }
    catch (e) { await finishRunHistory(history, {status:'uncertain', outcomes, target:t.key, error:shortSaid(e)}); throw e; }
  }
  await finishRunHistory(history, {status:restore ? 'restored' : 'cleared', outcomes, verified:true});
  return {scope, backupId:manifest.id, outcomes, verified:true, note:'Only the exact listed workbook cells or independent records were changed. External Blogger pages, QR/poster files, shared page/update rows and delivery history were preserved.'};
}
async function batchResetConfirm(body, user) { return batchResetRun(body, user, false); }
async function batchResetRestore(body, user) { return batchResetRun(body, user, true); }

/* The admin may remove saved poster-list rows. This clears only the workbook
   record; Blogger pages and Drive files are left untouched. */
async function intakeDelete(body, user) {
  const requested = body && body.rows;
  if (!Array.isArray(requested) || !requested.length || requested.length > INTAKE_VIEW_LIMIT) {
    throw lib.fail("bad_deletions", `Choose between 1 and ${INTAKE_VIEW_LIMIT} saved row(s) to delete.`, 400);
  }
  const parsed = await readIntakeTab();
  const existing = new Set(parsed.rows.map(row => Number(row.row)));
  const rows = [];
  const seen = new Set();
  for (const raw of requested) {
    const row = Number(raw);
    if (!Number.isInteger(row) || row < 2 || !existing.has(row) || seen.has(row)) {
      throw lib.fail("bad_deletions", "A saved poster-list row could not be identified. Refresh the list and try again.", 400);
    }
    seen.add(row);
    rows.push(row);
  }
  await writeCells({ raw: rows.map(blankIntakeRowRange) });
  await appendLog(user, "DELETE POSTER LIST", `${rows.length} row(s) removed from ${intake.INTAKE_TAB}`);
  return intakeView();
}

/* Clears every saved student record from the poster-list tab, preserving its
   headers. The caller asks for an explicit confirmation before this action. */
async function intakeClearSaved(body, user) {
  const parsed = await readIntakeTab();
  if (!parsed.rows.length) return intakeView();
  const rows = parsed.rows.map(row => Number(row.row));
  for (let start = 0; start < rows.length; start += 200) {
    await writeCells({ raw: rows.slice(start, start + 200).map(blankIntakeRowRange) });
  }
  await appendLog(user, "CLEAR POSTER LIST", `${rows.length} row(s) removed from ${intake.INTAKE_TAB}`);
  return intakeView();
}

/* The admin may correct a saved poster-list row. Only the student/list
   columns are editable; status, page ids and audit fields remain system-owned. */
async function intakeUpdate(body, user) {
  const updates = body && body.rows;
  if (!Array.isArray(updates) || !updates.length || updates.length > INTAKE_VIEW_LIMIT) {
    throw lib.fail("bad_edits", `Choose between 1 and ${INTAKE_VIEW_LIMIT} saved row(s) to update.`, 400);
  }
  const lastColumn = lib.colLetter(intake.INTAKE_HEADERS.length - 1);
  const parsed = intake.parseIntake(await read(intake.INTAKE_TAB, `A1:${lastColumn}`));
  const existing = new Map(parsed.rows.map(row => [Number(row.row), row]));
  const seen = new Set();
  const raw = [];
  for (const update of updates) {
    const rowNumber = Number(update && update.row);
    const fields = update && update.fields;
    const current = existing.get(rowNumber);
    if (!Number.isInteger(rowNumber) || rowNumber < 2 || !current || seen.has(rowNumber) || !fields || typeof fields !== "object" || Array.isArray(fields)) {
      throw lib.fail("bad_edits", "One saved row could not be identified. Refresh the list and try again.", 400);
    }
    seen.add(rowNumber);
    const writeFields = { ...fields };
    if (["firstName", "middleName", "lastName"].some(key => Object.prototype.hasOwnProperty.call(fields, key)) && !Object.prototype.hasOwnProperty.call(fields, "fullName")) {
      writeFields.fullName = intake.fullNameOf({ ...current, ...fields });
    }
    const keys = Object.keys(writeFields);
    if (!keys.length || keys.some(key => !INTAKE_EDITABLE_KEYS.has(key))) {
      throw lib.fail("bad_edits", "Only the student details in the poster list can be edited.", 400);
    }
    for (const key of keys) {
      const value = writeFields[key];
      if (typeof value !== "string" || value.length > 4000) {
        throw lib.fail("bad_edits", "A detail is too long or invalid.", 400);
      }
      const next = value.trim();
      if (key === "sourceEmail" && !intake.isEmail(next)) {
        throw lib.fail("invalid_email", "Enter a valid SOURCE EMAIL before saving this row.", 400);
      }
      const range = lib.cellRange(intake.INTAKE_TAB, parsed.columns, rowNumber, key);
      if (!range) throw lib.fail("intake_columns", `The ${key} column is missing from the poster-list tab.`, 409);
      raw.push({ range, values: [[next]] });
    }
  }
  await writeCells({ raw: raw.map(cell => ({ range: cell.range, values: cell.values })) });
  await appendLog(user, "EDIT POSTER LIST", `${updates.length} row(s) in ${intake.INTAKE_TAB}`);
  return intakeView();
}

/* ---------- the exam-result e-mails ---------- */

/* One PASSED and one FAILED template for every program; what differs per
   program and per institute is in the tabs EMAIL PROGRAMS and
   EMAIL INSTITUTES. Nothing is sent from here yet: this is the text the
   staff review, and the same text the result step will send. */

const emailRange = (title, range) => `'${title}'!${range}`;

async function readEmailTab(title, lastColumn) {
  try { return await read(title, `A1:${lastColumn}`); }
  catch (e) {
    if (e && e.code === "missing_tab") return null;
    throw e;
  }
}

function emailTemplateRow(parsed, result) {
  const row = parsed.rows.find(r => r.result === result);
  return row ? { row: row.row, subject: row.subject, body: row.body } : { row: 0, subject: "", body: "" };
}

/* What the page shows. A tab that does not exist yet is answered with the
   text that "Create the e-mail tabs" would write. */
async function emailView() {
  const [programs, institutes, passed, failed] = await Promise.all([
    readEmailTab(email.TABS.programs, lib.colLetter(email.PROGRAM_HEADERS.length - 1)),
    readEmailTab(email.TABS.institutes, lib.colLetter(email.INSTITUTE_HEADERS.length - 1)),
    store.get("blogger_email_template", "PASSED"), store.get("blogger_email_template", "FAILED")
  ]);
  const p = programs ? email.parsePrograms(programs) : null;
  const i = institutes ? email.parseInstitutes(institutes) : null;
  return {
    exists: !!(programs && institutes),
    tabs: { template: true, programs: !!programs, institutes: !!institutes },
    tabNames: { template: "Control Center template", programs: email.TABS.programs, institutes: email.TABS.institutes },
    template: {
      passed: passed ? { row:0, subject:passed.subject, body:passed.body } : { row:0, ...email.DEFAULT_TEMPLATE.PASSED },
      failed: failed ? { row:0, subject:failed.subject, body:failed.body } : { row:0, ...email.DEFAULT_TEMPLATE.FAILED }
    },
    programs: p ? p.rows : email.DEFAULT_PROGRAMS.map(r => ({ row: 0, ...r })),
    institutes: i ? i.rows : email.DEFAULT_INSTITUTES.map(r => ({ row: 0, ...r })),
    placeholders: email.PLACEHOLDERS
  };
}

/* A tab that is missing is created with its headers and the standard text;
   a tab that exists only gets the headers it lacks. */
async function ensureEmailTab(kind) {
  const title = email.TABS[kind];
  const headers = email.HEADERS[kind];
  const lastColumn = lib.colLetter(headers.length - 1);
  const sheets = await via("sheets", "meta");
  const found = sheets.map(s => s.properties || s).find(p => String(p.title) === title);
  if (!found) {
    const seed = email.seedRows(kind);
    try { await via("sheets", "add", title, Math.max(200, seed.length), headers.length); }
    catch (e) {
      if (!/already exists/i.test(String(e.googleMessage || ""))) throw sheetsError(e, `Creating the ${title} tab failed`);
    }
    await writeCells({ raw: [{ range: emailRange(title, `A1:${lastColumn}${seed.length}`), values: seed }], typed: [] }, title);
    return { created: true };
  }
  const values = await read(title, `A1:${lastColumn}`);
  const heads = (values[0] || []).map(lib.normHeader);
  const missing = headers.filter(h => !heads.includes(h));
  if (missing.length) {
    const start = heads.reduce((n, h, index) => (h ? index + 1 : n), 0);
    try { await via("sheets", "grid", title, 1, start + missing.length); }
    catch (e) { throw sheetsError(e, `Widening the ${title} tab failed`); }
    await writeCells({ raw: [{ range: emailRange(title, `${lib.colLetter(start)}1:${lib.colLetter(start + missing.length - 1)}1`), values: [missing] }], typed: [] });
  }
  return { created: false };
}

async function emailSetup(body, user) {
  const created = [];
  for (const kind of ["programs", "institutes"]) {
    const out = await ensureEmailTab(kind);
    if (out.created) created.push(email.TABS[kind]);
  }
  if (created.length) await appendLog(user, "EMAIL TEMPLATES", `created ${created.join(", ")}`);
  return { created, ...(await emailView()) };
}

/* The cells of one row: only the columns the tab really has. */
function emailCells(title, columns, fields, row, values) {
  return fields
    .filter(f => columns[f.key] >= 0)
    .map(f => ({ range: emailRange(title, `${lib.colLetter(columns[f.key])}${row}`), values: [[values[f.key]]] }));
}

async function emailTemplateSave(body, user) {
  const result = lib.text(body.result).toUpperCase();
  if (!email.RESULTS.includes(result)) throw lib.fail("invalid_result", "Choose PASSED or FAILED.", 400);
  const subject = email.cleanLine(body.subject, 300);
  const text = email.cleanBody(body.body, 30000);
  if (!subject || !text) throw lib.fail("empty_template", "The subject and the message of the template cannot be empty.", 400);
  if (process.env.VERCEL && !supa.enabled()) throw lib.fail("storage_unavailable", "Shared storage is unavailable; template not saved.", 503);
  let held;
  try { held = await lease.acquire("blogger_result_emails", 300000); }
  catch (_) { throw lib.fail("send_lock_unavailable", "Email lock unavailable; template not saved.", 503); }
  if (!held.ok) throw lib.fail("send_in_progress", "An email operation is in progress; try again later.", 409);
  try {
    const before = await store.get("blogger_email_template", result);
    const value = { id:result, subject, body:text };
    if (before) await store.update("blogger_email_template", result, value);
    else await store.create("blogger_email_template", value);
    const saved = await store.get("blogger_email_template", result);
    if (!saved || saved.subject !== subject || saved.body !== text) throw lib.fail("template_save_uncertain", "Template save could not be verified; refresh before retrying.", 503);
    await appendLog(user, "EMAIL TEMPLATE", `${result} template saved`);
    return { result, row:0, created:!before, subject, body:text };
  } finally { try { await held.release(); } catch (_) {} }
}

async function emailProgramSave(body, user) {
  const input = body.program && typeof body.program === "object" ? body.program : {};
  const values = email.cleanFields(email.PROGRAM_FIELDS, input);
  values.program = values.program.toUpperCase();
  if (!values.program) throw lib.fail("invalid_program", "Type the code of the program (for example NCB).", 400);
  if (!values.programName) throw lib.fail("invalid_program", `Type the name of ${values.program}.`, 400);
  if (!values.institute) throw lib.fail("invalid_program", `Choose the institute that awards the ${values.program} designation.`, 400);
  await ensureEmailTab("programs");
  await ensureEmailTab("institutes");
  const title = email.TABS.programs;
  const parsed = email.parsePrograms(await read(title, `A1:${lib.colLetter(email.PROGRAM_HEADERS.length - 1)}`));
  const institutes = email.parseInstitutes(await read(email.TABS.institutes, `A1:${lib.colLetter(email.INSTITUTE_HEADERS.length - 1)}`));
  if (!institutes.rows.some(r => r.institute === values.institute)) {
    throw lib.fail("unknown_institute",
      `${values.program} names the institute ${values.institute}, which is not in the ${email.TABS.institutes} tab. Add the institute first, or choose one that is there.`, 409);
  }
  const found = parsed.rows.find(r => r.program === values.program);
  const row = found ? found.row : (parsed.rows.length ? parsed.rows[parsed.rows.length - 1].row + 1 : 2);
  await writeCells({ raw: emailCells(title, parsed.columns, email.PROGRAM_FIELDS, row, values), typed: [] });
  await appendLog(user, "EMAIL PROGRAM", `${values.program} saved (${values.institute})`);
  return { row, created: !found, program: values };
}

async function emailInstituteSave(body, user) {
  const input = body.institute && typeof body.institute === "object" ? body.institute : {};
  const values = email.cleanFields(email.INSTITUTE_FIELDS, input);
  values.institute = values.institute.toUpperCase();
  if (!values.institute) throw lib.fail("invalid_institute", "Type the code of the institute (for example NCBI).", 400);
  if (!values.instituteName) throw lib.fail("invalid_institute", `Type the name of ${values.institute}.`, 400);
  await ensureEmailTab("institutes");
  const title = email.TABS.institutes;
  const parsed = email.parseInstitutes(await read(title, `A1:${lib.colLetter(email.INSTITUTE_HEADERS.length - 1)}`));
  const found = parsed.rows.find(r => r.institute === values.institute);
  const row = found ? found.row : (parsed.rows.length ? parsed.rows[parsed.rows.length - 1].row + 1 : 2);
  await writeCells({ raw: emailCells(title, parsed.columns, email.INSTITUTE_FIELDS, row, values), typed: [] });
  await appendLog(user, "EMAIL INSTITUTE", `${values.institute} saved`);
  return { row, created: !found, institute: values };
}

/* The e-mail a student of one program would get, with the text typed on the
   page (drafts) when there is any, otherwise with the saved template. */
async function emailPreview(body) {
  const view = await emailView();
  const code = lib.text(body.program).toUpperCase();
  const program = view.programs.find(p => p.program === code);
  if (!program) throw lib.fail("unknown_program", `${code || "That program"} is not in the ${email.TABS.programs} tab.`, 404);
  const institute = view.institutes.find(i => i.institute === program.institute) || {};
  const drafts = body.drafts && typeof body.drafts === "object" ? body.drafts : {};
  const student = { name: lib.text(body.name), grade: lib.text(body.grade), examDate: lib.text(body.examDate) };
  const one = (result) => {
    const draft = drafts[result] && typeof drafts[result] === "object" ? drafts[result] : {};
    const saved = view.template[result.toLowerCase()];
    const template = {
      subject: lib.text(draft.subject) || saved.subject,
      body: email.cleanBody(draft.body, 30000) || saved.body
    };
    return email.render(template, { result, program, institute, student });
  };
  return { program: program.program, institute: program.institute, student, passed: one("PASSED"), failed: one("FAILED") };
}

/* ---------- a new batch: the three phases ---------- */

/* Phase 1  the list is in the tab: the title of every page and the QR picture
            of its address are made, and the finished posters are linked.
   Phase 2  the results are uploaded and the result e-mails are sent.
   Phase 3  Blogger: a page is made for every passer, and the pages that are
            already there are brought up to date.
   Every phase is one request with a dry run, and works on the rows of the
   "FOR POSTER (THIS WEEK)" tab. Moving from one phase to the next sends
   nothing and writes nothing. */

const QR_RUN = 12;
const MAIL_RUN = 10;
const BLOG_RUN = 12;
/* Blogger makes a page in a call, but it does not like a burst of them: the
   owner's own script waits two seconds between pages, because a batch of three
   hundred made in a minute is a batch that starts failing halfway. The delay
   is between the calls of one run, and the run is short enough that a serverless
   function finishes it. */
const PAGE_DELAY_MS = (() => {
  const set = Number(process.env.BLOGGER_PAGE_DELAY_MS);
  return process.env.BLOGGER_PAGE_DELAY_MS !== undefined && Number.isFinite(set) && set >= 0 ? set : 2000;
})();
const pause = (ms) => (ms > 0 ? new Promise(resolve => setTimeout(resolve, ms)) : Promise.resolve());
/* The two words of a page that is being made, in the owner's own vocabulary.
   "Creating" is written before the call; "Review" says the call went out and
   its answer was lost, so the blog has to be looked at before anything else
   touches that student. Neither is ever a page status: they are remarks about
   a run. */
const CREATE_MARK = "Creating - review if interrupted";
const REVIEW_MARK = "Review - uncertain POST result; check Blogger";
const RUN_LIMIT = (value, fallback) => Math.min(MAX_BATCH, Math.max(1, Math.floor(Number(value)) || fallback));

const studentBase = (row) => ({
  row: row.row,
  fullName: row.displayName || row.fullName || "",
  email: row.sourceEmail || "",
  program: row.program || "",
  batch: row.batch || ""
});

/* The rows of the tab a phase works on: the row numbers that were given, or
   the program and batch typed on the page. */
function scopeRows(rows, body) {
  const wanted = Array.isArray(body.rows) && body.rows.length
    ? new Set(body.rows.map(Number).filter(n => Number.isInteger(n) && n > 0))
    : null;
  const program = lib.normProgram(body.program);
  const batch = lib.normBatch(body.batch);
  return (rows || []).filter(r => {
    if (wanted && !wanted.has(r.row)) return false;
    if (program && lib.normProgram(r.program) !== program) return false;
    if (batch && !lib.sameBatch(r.batch, batch)) return false;
    return true;
  });
}

/* values: { key: value } -> the cells of one row of a tab, in its own columns */
function cellsFor(tab, columns, row, values) {
  const out = [];
  for (const key of Object.keys(values)) {
    const range = lib.cellRange(tab, columns, row, key);
    if (range) out.push({ range, values: [[values[key]]] });
  }
  return out;
}
const intakeCells = (columns, row, values) => cellsFor(intake.INTAKE_TAB, columns, row, values);

/* The tab as it is, without creating or widening it. */
async function readIntakeTab() {
  const lastColumn = lib.colLetter(intake.INTAKE_HEADERS.length - 1);
  try { return intake.parseIntake(await read(intake.INTAKE_TAB, `A1:${lastColumn}`)); }
  catch (e) {
    if (e && e.code === "missing_tab") return { columns: {}, rows: [] };
    throw e;
  }
}

/* The roster saved in Phase 1 is the prerequisite, not a result link or a
   separate page-list snapshot. Historical saved roster rows also qualify. */
function phase1Cohort(tab, body, options = {}) {
  let program = lib.text(body && body.program), batch = lib.text(body && body.batch);
  const scopes = new Map();
  for (const row of tab.rows || []) {
    const p = lib.text(row.program), b = lib.text(row.batch);
    if (p && b) scopes.set(`${lib.normProgram(p)}|${lib.normBatch(b)}`, { program: p, batch: b });
  }
  if (!options.exact && (!program || !batch)) {
    const possible = [...scopes.values()].filter(scope => (!program || lib.normProgram(scope.program) === lib.normProgram(program)) && (!batch || lib.sameBatch(scope.batch, batch)));
    if (possible.length === 1) ({ program, batch } = possible[0]);
  }
  if (!program || !batch) throw lib.fail('scope_required', 'Choose the exact program and batch saved in Phase 1.', 400);
  const rows = (tab.rows || []).filter(row => lib.normProgram(row.program) === lib.normProgram(program) && lib.sameBatch(row.batch, batch));
  if (!rows.length) throw lib.fail('phase1_required', `Phase 1 is required first. Save the student list for ${program} · Batch ${batch} in FOR POSTER (THIS WEEK) before continuing.`, 409);
  return { program: lib.text(rows[0].program) || program, batch: lib.text(rows[0].batch) || batch, rows };
}
function requirePhase2(cohort) {
  if (!cohort.rows.some(row => intake.resultOf(row, intake.PASSING_GRADE))) {
    throw lib.fail('phase2_required', `Phase 2 is required first. Save exam results for ${cohort.program} · Batch ${cohort.batch} before Phase 3.`, 409);
  }
  return cohort;
}
async function sequentialCohort(body, phase, options) {
  const tab = await readIntakeTab();
  const cohort = phase1Cohort(tab, body, options);
  if (phase >= 3) requirePhase2(cohort);
  return { ...cohort, tab };
}

/* body.file -> the rows of the uploaded CSV or Excel file. */
function uploadRows(body, what) {
  const file = body && body.file;
  if (!file || typeof file !== "object") throw lib.fail("no_file", `Choose the CSV or Excel file of ${what} first.`, 400);
  if (typeof file.base64 === "string" && file.base64.length > UPLOAD_LIMIT) {
    throw lib.fail("file_too_large", "The file is too large (more than about 3.5 MB). Save it as CSV and try again.", 413);
  }
  try { return intake.readList(file); }
  catch (e) { throw lib.fail("bad_file", e.message || "The file could not be read.", 400); }
}

const shortSaid = (e) => String((e && (e.googleMessage || e.message)) || "unknown error").slice(0, 80);

/* ---------- phase 1: titles and QR pictures ---------- */

const looksLikeDriveId = (value) => /^[A-Za-z0-9_-]{20,}$/.test(String(value || "").trim());

/* The folder of the QR pictures. SETTINGS writes the name of the folder
   ("QR UPLOADING") where an id is needed: the built-in id is used then. */
function qrRootId(settings) {
  const fromEnv = env("BLOGGER_QR_FOLDER_ID", "");
  if (fromEnv) return fromEnv;
  const fromSettings = settings && settings.QR_FOLDER_ID;
  return looksLikeDriveId(fromSettings) ? String(fromSettings).trim() : lib.DEFAULT_QR_FOLDER_ID;
}

function qrSize(settings) {
  const size = Number(process.env.BLOGGER_QR_SIZE) || Number(settings && settings.QR_SIZE) || lib.DEFAULT_QR_SIZE;
  /* Under 200 pixels the dots of a dense code are too small to be read. */
  return Math.min(2000, Math.max(200, Math.round(size)));
}

/* A picture that is already in the batch folder under the student's name is
   written over, unless SETTINGS QR_REPLACE_EXISTING (or the environment
   BLOGGER_QR_REPLACE) says OFF: then the new picture is saved under the next
   free name and the old one stays. */
function qrReplace(settings) {
  const said = lib.text(env("BLOGGER_QR_REPLACE", "") || (settings && settings.QR_REPLACE_EXISTING)).toLowerCase();
  return !/^(0|false|no|off)$/.test(said);
}

/* "NCB" + "153" -> "NCB BATCH 153", the way the folders in QR UPLOADING are named */
function qrFolderName(program, batch) {
  const p = lib.normProgram(program);
  const b = lib.normBatch(batch);
  if (!b) return p;
  if (/^\d+$/.test(b)) return `${p} BATCH ${b}`;
  if (/^BATCH\b/.test(b)) return `${p} ${b}`;
  if (b.startsWith(p + " ")) return b;
  return `${p} ${b}`;
}

/* The name of the QR file: SURNAME.png, SURNAME_F.png when another student of
   the folder has the same surname. Returns { name, file, mine }: file is the
   picture the bytes are written into (null for a new file), mine tells
   whether that picture is the one the student's row already points to.
   A picture of another student is never written over. */
function qrFileName(row, files, state, url) {
  const key = intake.intakeKey(row);
  const letters = (value) => lib.text(value).normalize("NFC").toUpperCase().replace(/[^\p{L}\p{N}]/gu, "");
  const surname = letters(row.lastName) || "STUDENT";
  const initial = letters(row.firstName).charAt(0);
  const lower = (value) => lib.text(value).toLowerCase();
  const list = files || [];
  const own = row.qrFileId ? list.find(f => String(f.id) === String(row.qrFileId)) : null;
  const others = list.filter(f => f !== own);
  /* A picture under the student's name may be written over when it is the
     student's own; when it says in its description that it is the picture of
     this page; or when it is a picture of the old tool that says nothing and
     the student has no picture yet. Replacing can be turned off. */
  const writable = (f) => {
    if (f === own) return true;
    const holder = state.claimed.get(String(f.id));
    if (holder && holder !== key) return false;
    if (!state.replace) return false;
    const said = lib.text(f.description);
    if (said) return said === url;
    return !own;
  };
  const free = (name) => {
    const owner = state.used.get(lower(name));
    if (owner && owner !== key) return null;
    const there = others.find(f => lower(f.name) === lower(name));
    if (there) return writable(there) ? { name, file: there, mine: false } : null;
    return { name, file: own, mine: Boolean(own) };
  };
  const base = `${surname}.png`;
  const first = free(base);
  if (first) return first;
  if (initial) {
    const second = free(`${surname}_${initial}.png`);
    if (second) return second;
  }
  for (let n = 2; n < 100; n++) {
    const next = free(`${surname}_${n}.png`);
    if (next) return next;
  }
  if (own) return { name: own.name, file: own, mine: true };
  return { name: `${surname}_${Date.now()}.png`, file: null, mine: false };
}

async function driveQuery(query, fields, what) {
  try {
    const data = await via("drive", "list", query, fields || "files(id,name)");
    return Array.isArray(data.files) ? data.files : [];
  } catch (e) { throw driveError(e, what || "Listing the Drive folder failed"); }
}

/* The folders of QR UPLOADING, read once for a run. claimed maps the id of a
   picture to the student whose row points to it. */
async function qrState(settings, rows) {
  const rootId = qrRootId(settings);
  const root = await driveQuery(
    `'${rootId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
    "files(id,name)", "Opening the QR folder failed");
  const claimed = new Map();
  for (const row of rows || []) {
    if (row && row.qrFileId) claimed.set(String(row.qrFileId), intake.intakeKey(row));
  }
  return { rootId, root, folders: new Map(), files: new Map(), used: new Map(), claimed, size: qrSize(settings), replace: qrReplace(settings) };
}

/* Makes the QR picture of an address — the code, with the student's name and
   program under it — and saves it in the folder of the student's program and
   batch. A picture that is already in the folder under the student's name is
   written over: it keeps its id, so every link to it shows the new picture,
   and Drive keeps the old bytes in the file's history. The picture the
   student's row pointed to before is retained if a different file is saved. */
async function saveQr(row, url, state) {
  const folderName = qrFolderName(row.program, row.batch);
  let folderId = state.folders.get(folderName);
  if (!folderId) {
    const found = state.root.find(f => lib.text(f.name).toUpperCase() === folderName.toUpperCase());
    if (found) folderId = String(found.id);
    else {
      try { const made = await via("drive", "createFolder", folderName, state.rootId); folderId = String(made.id || ""); }
      catch (e) { throw driveError(e, `Creating the folder "${folderName}" failed`); }
    }
    if (!folderId) throw lib.fail("drive_error", `The folder "${folderName}" could not be created.`, 502);
    state.folders.set(folderName, folderId);
  }
  if (!state.files.has(folderId)) {
    state.files.set(folderId, await driveQuery(`'${folderId}' in parents and trashed = false`, "files(id,name,description)", "Listing the QR folder failed"));
  }
  const files = state.files.get(folderId);
  const { name, file: there, mine } = qrFileName(row, files, state, url);
  const caption = intake.titleNameOf(row);
  const picture = qr.render(url, state.size, { caption });
  let file;
  try {
    file = there
      ? await via("drive", "update", { fileId: there.id, name, rename: there.name !== name, mimeType: "image/png", content: picture.png, description: url })
      : await via("drive", "upload", { folderId, name, mimeType: "image/png", content: picture.png, description: url });
  } catch (e) { throw driveError(e, "Saving the QR picture failed"); }
  try { await via("drive", "share", file.id); } catch (_) { /* the staff can still open it */ }
  // Preserve previous QR files even when a different file was saved. Printed
  // codes may still depend on them; cleanup must never be automatic.
  state.used.set(name.toLowerCase(), intake.intakeKey(row));
  const listed = files.find(f => String(f.id) === String(file.id));
  if (listed) { listed.description = url; listed.name = name; }
  else files.push({ id: file.id, name, description: url });
  return {
    folder: folderName, fileName: name, qrUrl: file.url, qrFileId: String(file.id), qrStatus: "SAVED",
    pixels: picture.width, caption, replaced: Boolean(there), tookOver: Boolean(there && !mine)
  };
}

/* The title of the page and the QR picture of its address, for the students
   of the tab that have none yet. */
async function batchGenerate(body, user) {
  const tab = await ensureIntakeTab(0);
  if (!tab.rows.length) {
    throw lib.fail("no_batch", `There is no student in ${intake.INTAKE_TAB} yet. Upload the list of the batch first.`, 409);
  }
  const settings = lib.parseSettings(await read(lib.TABS.settings, "A:B"));
  const blogUrl = settings.BLOG_URL || "";
  if (!blogUrl) throw lib.fail("no_blog_url", "The SETTINGS tab has no BLOG_URL, so the address of the pages is not known.", 409);
  const state = await qrState(settings, tab.rows);
  const force = body.force === true;
  const inScope = scopeRows(tab.rows, body);
  const skipped = [];
  const todo = [];
  const noPoster = [];
  for (const row of inScope) {
    const base = studentBase(row);
    const title = intake.titleNameOf(row);
    const url = lib.text(row.liveUrl);
    if (!row.posterUrl) noPoster.push(base);
    const stop = row.warnings.find(w => ["no_email", "bad_email", "no_name", "no_program"].includes(w.code)) || phase3PrivacyHold(row);
    if (stop) { skipped.push({ ...base, reason: stop.text.toLowerCase() }); continue; }
    if (!row.pageId || !url) {
      skipped.push({ ...base, reason: "create or verify the Blogger page and its URL before making its QR" });
      continue;
    }
    /* A QR already made for a page that exists is kept. A draft page has a
       draft address, and the published one can differ; remaking the picture
       on every run would leave the printed copies pointing nowhere. When the
       page is published its real address is written over qrPageUrl, and only
       then is the picture made again — once. */
    const pageExists = Boolean(row.pageId);
    if (/^(ERROR|REVIEW)\b/i.test(lib.text(row.qrStatus))) {
      skipped.push({ ...base, reason: "previous QR save failed or is uncertain; inspect the existing Drive file and target before retrying" });
      continue;
    }
    const made = row.qrStatus === "SAVED" && row.qrUrl;
    if (!force && made && (row.qrPageUrl === url || pageExists)) {
      skipped.push({ ...base, reason: pageExists && row.qrPageUrl !== url
        ? "the QR picture is kept: the page is not published yet, and a draft address is not the address of the page"
        : "the QR picture is already saved" });
      continue;
    }
    todo.push({ row, base, title, url });
  }
  const batch = todo.slice(0, RUN_LIMIT(body.limit, QR_RUN));
  const remaining = todo.length - batch.length;
  const raw = [];
  const students = [];
  let qrSaved = 0;
  let qrFailed = 0;
  for (const item of batch) {
    const { row, base, title, url } = item;
    // Do not change the saved QR target until the new image is safely saved.
    const cells = { titleName: title };
    const notes = [];
    if (!row.photoFileId) notes.push("no 2x2 picture");
    if (!row.posterUrl) notes.push("no poster");
    try {
      // An interrupted Drive upload can modify an existing file even when no
      // response reaches us. Persist and verify a hold before touching Drive.
      const markerRange = lib.cellRange(intake.INTAKE_TAB, tab.columns, row.row, "qrStatus");
      if (!markerRange) throw new Error("QR status column is missing; no QR save was attempted");
      await writeCells({ raw: intakeCells(tab.columns, row.row, { qrStatus: "REVIEW - QR save in progress" }), typed: [] });
      const marked = (await readIntakeTab()).rows.find(r => r.row === row.row);
      if (!marked || lib.text(marked.qrStatus) !== "REVIEW - QR save in progress" ||
          lib.normEmail(marked.sourceEmail) !== lib.normEmail(row.sourceEmail) || lib.normProgram(marked.program) !== lib.normProgram(row.program) ||
          !lib.sameBatch(marked.batch, row.batch) || lib.text(marked.qrFileId) !== lib.text(row.qrFileId) ||
          lib.text(marked.pageId) !== lib.text(row.pageId) || lib.text(marked.liveUrl) !== lib.text(row.liveUrl)) throw new Error("QR review marker or student identity could not be verified; no QR save was attempted");
      const verifiedPage = await getPage(row.pageId);
      if (String(verifiedPage.id || "") !== String(row.pageId) || lib.text(verifiedPage.url) !== url ||
          lib.normName(verifiedPage.title) !== lib.normName(title) || !/^(LIVE|DRAFT)$/i.test(lib.text(verifiedPage.status))) {
        throw new Error("The authenticated Blogger page does not match the saved student, program and URL; no QR save was attempted");
      }
      const made = await saveQr(row, url, state);
      cells.qrUrl = made.qrUrl;
      cells.qrFileId = made.qrFileId;
      cells.qrStatus = made.qrStatus;
      cells.qrPageUrl = url;
      if (made.tookOver) notes.push("the picture already in the folder was written over");
      qrSaved++;
      students.push({ ...base, title, url, status: "SAVED", qrUrl: made.qrUrl, qrFileId: made.qrFileId, fileName: made.fileName, folder: made.folder, notes });
    } catch (e) {
      if (e && e.fatal) throw e;
      const said = shortSaid(e);
      // Keep existing references and the recorded target: a failed upload may
      // have changed the file or may not have reached Drive. Require review.
      cells.qrStatus = "ERROR: " + said;
      qrFailed++;
      students.push({ ...base, title, url, status: "ERROR: " + said, notes });
    }
    raw.push(...intakeCells(tab.columns, row.row, cells));
  }
  if (raw.length) await writeCells({ raw, typed: [] }, intake.INTAKE_TAB);
  const summary = { titles: batch.length, qrSaved, qrFailed, noPoster: noPoster.length };
  if (batch.length) await appendLog(user, "GENERATE DETAILS", `${summary.titles} title(s), ${qrSaved} QR saved, ${qrFailed} failed`);
  return {
    processed: batch.length, remaining, done: remaining === 0,
    qrFolder: state.rootId, blogUrl, summary, skipped, noPoster, students
  };
}

/* What the tab says about a poster link. */
async function posterFacts(posterUrl) {
  const id = intake.driveFileId(posterUrl);
  if (!id) return { posterFileId: "", posterFileName: "", posterFolderId: "", posterStatus: "CHECK LINK" };
  try {
    const meta = await via("drive", "get", `/drive/v3/files/${encodeURIComponent(id)}?fields=id,name,parents,trashed&supportsAllDrives=true`);
    if (!meta || String(meta.id || '') !== id || meta.trashed) return { posterFileId: id, posterFileName: "", posterFolderId: "", posterStatus: "CHECK LINK" };
    return {
      posterFileId: id,
      posterFileName: lib.text(meta && meta.name),
      posterFolderId: lib.text(meta && Array.isArray(meta.parents) ? meta.parents[0] : ""),
      posterStatus: "READY"
    };
  } catch (e) {
    if (e && e.fatal) throw e;
    return { posterFileId: id, posterFileName: "", posterFolderId: "", posterStatus: "CHECK LINK" };
  }
}

/* The link of the finished poster of every student: a file with an e-mail
   and a POSTER LINK column, or the links typed next to the students. */
async function batchPosters(body, user) {
  const tab = await ensureIntakeTab(0);
  const entries = [];
  if (body.file && typeof body.file === "object") {
    const parsed = uploadRows(body, "the posters");
    const list = intake.listFromRows(parsed.rows);
    if (!list.rows.length) {
      throw lib.fail("bad_file", "No student was found in the file. It needs an e-mail column (EMAIL or SOURCE EMAIL) and a POSTER LINK column.", 400);
    }
    const hasPoster = list.headers.some(h => intake.POSTER_FIELDS.some(f => f.match.includes(intake.norm(h))));
    if (!hasPoster) throw lib.fail("no_poster_column", "The file has no POSTER LINK column.", 400);
    for (const r of list.rows) {
      if (!r.posterUrl) continue;
      entries.push({ line: r.line, email: lib.text(r.sourceEmail).toLowerCase(), program: r.program, batch: r.batch, posterUrl: r.posterUrl });
    }
  }
  const byRow = [];
  for (const given of Array.isArray(body.rows) ? body.rows : []) {
    const row = Number(given && given.row);
    const posterUrl = lib.text(given && given.posterUrl);
    if (!posterUrl) continue;
    byRow.push({ row, posterUrl });
  }
  if (!entries.length && !byRow.length) {
    throw lib.fail("nothing_to_do", "Choose the file with the poster links, or paste a poster link next to a student.", 400);
  }
  const agree = (a, b) => !lib.text(a) || !lib.text(b) || lib.normProgram(a) === lib.normProgram(b);
  const batchAgree = (a, b) => !lib.text(a) || !lib.text(b) || lib.sameBatch(a, b);
  const rows = [];
  const unmatched = [];
  const ambiguous = [];
  const raw = [];
  const save = async (row, posterUrl) => {
    const facts = await posterFacts(posterUrl);
    raw.push(...intakeCells(tab.columns, row.row, { posterUrl, ...facts }));
    rows.push({ ...studentBase(row), posterUrl, ...facts });
  };
  for (const entry of entries) {
    const found = tab.rows.filter(r => lib.normEmail(r.sourceEmail) === entry.email && agree(entry.program, r.program) && batchAgree(entry.batch, r.batch));
    if (!found.length) { unmatched.push({ line: entry.line, email: entry.email, fullName: "", reason: "no student with this e-mail in the tab" }); continue; }
    if (found.length > 1) { ambiguous.push({ line: entry.line, email: entry.email, rows: found.map(r => r.row), reason: "more than one student matches" }); continue; }
    await save(found[0], entry.posterUrl);
  }
  for (const given of byRow) {
    const row = findRow(tab.rows, given.row, "row");
    await save(row, given.posterUrl);
  }
  if (raw.length) {
    await writeCells({ raw, typed: [] }, intake.INTAKE_TAB);
    await appendLog(user, "POSTERS", `${rows.length} poster link(s) saved`);
  }
  return { saved: rows.length, rows, unmatched, ambiguous };
}

/* The posters of a batch, read from the Drive folder they are made in.
   The staff choose a program and a batch and paste the link of the folder;
   every passer of that batch is looked for by name in it — first name, last
   name, or last name then first name, which is how the files are named. A
   poster that was uploaded again is the newer file with the same name.

   Nothing is written until the staff press Save, and a poster that is missing
   is a warning, not a wall: the pages of the other passers go on. */
async function postersScan(body, user) {
  const link = lib.text(body.folderId);
  const folder = intake.driveFolderId(link) || (String(body.folderId || "").trim() || photoFolderId());
  if (!folder) {
    throw lib.fail("no_folder",
      "Paste the Google Drive link of the folder that holds the posters of this batch.", 400);
  }
  if (link && !intake.driveFolderId(link) && !/^[A-Za-z0-9_-]{10,}$/.test(link)) {
    throw lib.fail("bad_folder",
      "That is not a Google Drive folder link. Open the folder in Drive and copy the address; it looks like https://drive.google.com/drive/folders/…", 400);
  }
  const tab = await ensureIntakeTab(0);
  /* Every program keeps its own Drive folder, so a scan is always the scan of
     one folder: the program and the batch decide which passers that folder is
     for. */
  const scope = scopeRows(tab.rows, body);
  /* Only the passers: a poster is the picture of a passer's page, and a
     student who failed has no page to put it on. A student whose result is not
     saved yet is not a passer yet, so this step waits for step 2, as it should. */
  const passers = scope.filter(r => intake.resultOf(r, intake.PASSING_GRADE) === "PASSED");
  if (!passers.length) {
    throw lib.fail("no_students",
      `No student of ${lib.text(body.program) || "that program"} · Batch ${lib.text(body.batch) || "—"} is in the tab. Check the program and the batch.`, 409);
  }
  const listing = await listImages(folder);
  const rows = passers.map(r => ({
    row: r.row, fullName: r.displayName, lastName: r.lastName,
    program: r.program, batch: r.batch
  }));
  const m = lib.matchPhotos(rows, listing.files);
  const byRow = new Map(passers.map(r => [r.row, r]));
  const posterUrlOf = (id) => `https://drive.google.com/file/d/${id}/view`;
  const scan = {
    folderId: folder,
    files: listing.files.length,
    folders: listing.folders,
    truncated: listing.truncated,
    rows: passers.length,
    matches: m.matches.map(x => ({
      row: x.row.row, fullName: x.row.fullName, program: x.row.program, batch: x.row.batch,
      fileId: x.file.id, fileName: x.file.name, folder: x.file.folder,
      modifiedTime: x.file.at ? new Date(x.file.at).toISOString() : "",
      how: x.how, posterUrl: posterUrlOf(x.file.id),
      /* The picture itself, small, so the name on the file is confirmed by a
         face on the screen and not by opening Drive in another tab. */
      thumb: x.file.thumb || thumbOf(x.file),
      already: lib.text((byRow.get(x.row.row) || {}).posterFileId) === x.file.id
    })),
    replaced: m.replaced.map(f => ({
      fileId: f.id, fileName: f.name, modifiedTime: f.at ? new Date(f.at).toISOString() : "",
      replacedBy: { fileId: f.replacedBy.id, fileName: f.replacedBy.name, modifiedTime: f.replacedBy.at ? new Date(f.replacedBy.at).toISOString() : "" }
    })),
    ambiguous: m.ambiguous.map(x => ({
      row: x.row.row, fullName: x.row.fullName, program: x.row.program,
      files: x.files.map(f => ({ fileId: f.id, fileName: f.name, folder: f.folder,
        thumb: f.thumb || thumbOf(f), posterUrl: posterUrlOf(f.id),
        modifiedTime: f.at ? new Date(f.at).toISOString() : "" }))
    })),
    /* The warning the staff asked for: who of this batch has no poster yet.
       The names that were looked for travel with it: "no file is named after
       this student" is not something a person can act on until they see what
       the scan actually looked for — and a file named after the first name,
       the middle name or the last name is exactly what a re-upload gets. */
    missing: m.rowsWithoutFile.map(r => ({
      row: r.row, fullName: r.fullName, program: r.program, batch: r.batch,
      lookedFor: lib.missingKeys(r),
      reason: "no file in the folder is named after this student"
    })),
    unmatchedFiles: m.unmatchedFiles.slice(0, 300).map(f => ({ fileId: f.id, fileName: f.name, folder: f.folder })),
    skipped: m.skippedFiles.slice(0, 100).map(f => ({ fileId: f.id, fileName: f.name, folder: f.folder }))
  };
  /* A scan is the moment a person's absence is known, so it is written down:
     the passers of this folder who are still without a poster go on the
     standing list, program and batch and all. A found poster later clears them
     in the same place — see postersSave. */
  scan.blanks = await recordBlanks(passers, `seen by a scan ${nowText()}`, user);
  return withDecisions(scan, await posterDecisions());
}

/* Puts the passers without a poster on the NO POSTER tab, and never twice:
   the line of a person who is already waiting is left as it is, with the day
   they were first seen. A found entry that goes missing again is written as a
   new wait; the old FOUND AT was true when it was written. */
async function recordBlanks(rows, note, user) {
  const waiting = blanksOf(rows);
  if (!waiting.length) return { added: 0, already: 0 };
  try {
    const tab = await ensureBlankTab();
    const { fresh, again } = await writeBlanks(tab, waiting, note, nowText());
    const raw = [];
    let at = tab.nextRow;
    for (const f of fresh) {
      raw.push({ range: blankRange(`A${at}:${lib.colLetter(intake.BLANK_HEADERS.length - 1)}${at}`), values: [f.values] });
      at += 1;
    }
    /* Back on the list after being found: FOUND AT and FOUND ON are cleared,
       the note says why, and the day is today. */
    for (const a of again) {
      if (a.line.foundAt) {
        raw.push({ range: blankRange(`A${a.line.line}:${lib.colLetter(intake.BLANK_HEADERS.length - 1)}${a.line.line}`), values: [a.values] });
      }
    }
    if (raw.length) {
      await writeCells({ raw, typed: [] }, intake.BLANK_TAB);
      await appendLog(user, "POSTERS", `${fresh.length} passer(s) written on ${intake.BLANK_TAB}`);
    }
    return { added: fresh.length, already: again.filter(a => !a.line.foundAt).length };
  } catch (e) {
    /* The list is a record, not the work: a workbook that refuses the tab must
       not fail a scan that did its job. The warning says so plainly. */
    return { added: 0, already: 0, warning: `the ${intake.BLANK_TAB} tab could not be written: ${String(e && (e.googleMessage || e.message) || e)}` };
  }
}

/* The staff looks at the file the scan found and says yes or no. Yes is a
   poster; no is "this is not that student", and the student waits for another
   upload instead of being given the wrong face. */
async function posterDecide(body, user) {
  const row = Number(body.row);
  const fileId = lib.text(body.fileId);
  const approved = body.approved === true;
  if (!Number.isInteger(row) || row < 2) throw lib.fail("invalid_row", "Choose the student first.", 400);
  const record = await decidePoster({ row, fileId, approved, by: (user && user.email) || "", posterUrl: lib.text(body.posterUrl) });
  await appendLog(user, "POSTERS", approved ? `poster approved for row ${row}` : `poster refused for row ${row}; the student waits for a new upload`);
  return {
    row, fileId, approved, by: record.by, at: record.at,
    /* What the screen says next: no poster is written on a refusal. */
    next: approved ? "press “Save the poster links” when the list is right" : "the page of this student uses the 2x2 picture until a new poster is uploaded"
  };
}

/* Writes the poster links the scan found, and only the ones the staff kept:
   a doubtful pair is never written on a guess. A row that already points at
   the same file is left alone, so a second save is not a second change. */
async function postersSave(body, user) {
  const picks = Array.isArray(body.picks) ? body.picks : [];
  if (!picks.length) throw lib.fail("nothing_to_do", "Choose at least one poster to save.", 400);
  const tab = await ensureIntakeTab(0);
  const raw = [];
  const rows = [];
  for (const pick of picks.slice(0, 500)) {
    const row = findRow(tab.rows, pick.row, "row");
    const fileId = lib.text(pick.fileId);
    if (!/^[A-Za-z0-9_-]{10,}$/.test(fileId)) throw lib.fail("invalid_file", "That is not a Google Drive file id.", 400);
    const posterUrl = lib.text(pick.posterUrl) || `https://drive.google.com/file/d/${fileId}/view`;
    if (lib.text(row.posterFileId) === fileId) { rows.push({ ...studentBase(row), posterUrl, posterStatus: row.posterStatus, unchanged: true }); continue; }
    const facts = await posterFacts(posterUrl);
    raw.push(...intakeCells(tab.columns, row.row, { posterUrl, ...facts }));
    rows.push({ ...studentBase(row), posterUrl, ...facts });
  }
  const changed = rows.filter(r => !r.unchanged).length;
  if (raw.length) {
    await writeCells({ raw, typed: [] }, intake.INTAKE_TAB);
    await appendLog(user, "POSTERS", `${changed} poster link(s) saved from the Drive folder`);
  }
  /* A poster written in the list is the end of that person's wait: the standing
     tab says so with the day it happened, instead of quietly still saying they
     have none. */
  const settled = 0; // Keep the wait open until the poster is verified on the Blogger page.
  /* Saving a poster in the workbook is not the same as putting it on the page.
     The pages are written by the Blogger run, which asks first: the answer says
     how many of the students saved here have a page that does not show this
     file yet, so the staff knows to run it. */
  const wb = await loadWorkbook();
  const shows = [];
  for (const r of rows.filter(x => !x.unchanged)) {
    const onPage = wb.updates.rows.find(u => lib.normEmail(u.email) === lib.normEmail(r.email) && lib.normProgram(u.program) === lib.normProgram(r.program));
    if (!onPage) continue;
    const pageId = lib.text(onPage.pageId);
    if (!pageId) continue;
    try {
      const page = await getPage(pageId);
      const onIt = lib.readPageFields(page.content).photo;
      const wanted = lib.normalizePhoto(r.posterUrl, photoWidth()).url;
      if (onIt !== wanted) shows.push({ row: r.row, fullName: r.fullName, pageId, onPage: onIt, wanted });
    } catch (_) { /* a page that cannot be read is the run's problem, not the save's */ }
  }
  return { saved: changed, rows, pageNeedsUpdate: shows, blanksSettled: settled };
}

/* What a paste really holds: the address, wherever it sits in what was copied
   — an <a href="…"> around it, a chat message, a line of the sheet. The first
   Drive address is the link; a paste with none is not one. */
function cleanPosterUrl(value) {
  const raw = lib.text(value).replace(/&amp;/g, "&").trim();
  const found = /https?:\/\/[^\s"'<>]+/.exec(raw);
  if (found) return found[0];
  /* No address: the text itself, for the message that says it is not a link. */
  return raw.replace(/^[<"']+|[>"']+$/g, "").trim();
}

/* A poster pasted straight from the NO POSTER tab: the person is found by the
   line of THAT tab, never by a row number typed here — the ROW column of the
   tab is the student's row in FOR POSTER, and it is a different number as soon
   as the tab has a blank line in it. The link is written to the student's row
   in the list, with the same four facts a scan would write (file id, name,
   folder, status), and the wait of that person on the tab is settled.
   The page is NOT written here: that is Update Blogger, which previews first. */
async function postersLink(body, user) {
  const line = Number(body.line);
  if (!Number.isInteger(line) || line < 2) throw lib.fail("invalid_line", "Choose the student on the No poster list first.", 400);
  /* The address is read the way Drive copies it: a trailing space, the share
     parameter, an <a> around it. What is written to the list is the clean
     address, not the paste. */
  const posterUrl = cleanPosterUrl(body.posterUrl);
  if (!posterUrl) throw lib.fail("no_link", "Paste the Google Drive link of the poster first.", 400);
  if (!intake.driveFileId(posterUrl)) {
    throw lib.fail("bad_link", "That is not a Google Drive link. Open the poster in Drive and copy the address; it looks like https://drive.google.com/file/d/…/view", 400);
  }
  const blanks = await ensureBlankTab();
  const blank = blanks.rows.find(r => r.line === line);
  if (!blank) throw lib.fail("invalid_line", "That line is no longer on the No poster tab. Press Read the list and try again.", 409);
  const tab = await ensureIntakeTab(0);
  /* One e-mail may sit on two rows of the list (two programs); the program of
     the line decides which one, and a doubt is a question, never a guess. */
  const same = tab.rows.filter(r => lib.normEmail(r.sourceEmail) === blank.email);
  const found = same.filter(r => lib.normProgram(r.program) === lib.normProgram(blank.program) &&
    lib.sameBatch(r.batch, blank.batch));
  if (!found.length) {
    throw lib.fail("not_in_tab", `No row of the list has ${blank.emailText || blank.email} under ${blank.program}. Save the list again, or fix the e-mail on that line of the No poster tab.`, 409);
  }
  if (found.length > 1) throw lib.fail("ambiguous", `More than one row of the list has ${blank.emailText || blank.email} under ${blank.program}: set the poster from the list instead.`, 409);
  const row = found[0];
  const facts = await posterFacts(posterUrl);
  /* A file that Drive will not open is not refused outright: the staff may be
     pasting from a folder the account has not been shared, and the address is
     still the one somebody will fix. It is written, marked CHECK LINK — which
     the list shows as a warning — and the answer says so. Only a trash or a
     wrong id is a question here. */
  const unsure = facts.posterStatus !== "READY";
  if (unsure && body.acceptUnreadable !== true) {
    throw lib.fail("link_not_found",
      "Drive did not open that file: it may be in the trash, the link may be for a folder, or this account has not been given the file. " +
      "Open the poster in Drive and copy its address, or say yes to save it anyway, marked CHECK LINK.", 409);
  }
  await writeCells({ raw: intakeCells(tab.columns, row.row, { posterUrl, ...facts }), typed: [] }, intake.INTAKE_TAB);
  await appendLog(user, "POSTERS", `poster link pasted on No poster line ${line} (${blank.fullName || blank.email})`);
  /* A link saved as CHECK LINK does not close the wait: the picture is not on
     the page and Drive has not confirmed it is anywhere. */
  const settled = 0; // Saving a link is not a Blogger update.
  /* What the page shows now: said plainly, because a saved link is not a
     written page. A page that cannot be read is the run's problem, not this. */
  // Until a matching page is read, never imply the poster is installed.
  let pageNeedsUpdate = true;
  try {
    const wb = await loadWorkbook();
    const onPage = wb.updates.rows.find(u => lib.normEmail(u.email) === lib.normEmail(blank.email) && lib.normProgram(u.program) === lib.normProgram(blank.program));
    if (onPage && lib.text(onPage.pageId)) {
      const page = await getPage(lib.text(onPage.pageId));
      pageNeedsUpdate = lib.readPageFields(page.content).photo !== lib.normalizePhoto(posterUrl, photoWidth()).url;
    }
  } catch (_) { /* the run says what it could not do */ }
  return {
    line, row: row.row, fullName: row.displayName || blank.student || "", email: row.sourceEmail,
    posterUrl, posterFileName: facts.posterFileName, posterStatus: facts.posterStatus,
    blanksSettled: settled, pageNeedsUpdate: unsure ? true : pageNeedsUpdate,
    warning: unsure ? "Drive did not open that file, so it is saved as CHECK LINK. The wait on the list is not closed until a file Drive can open is saved." : ""
  };
}

/* A manual assertion is not a verified page update. Keep legacy clients from
   closing a wait without the authenticated Phase 3 check and read-back. */
async function postersDone() {
  throw lib.fail("poster_verification_required", "A poster wait cannot be closed by hand. Save an accessible poster, then preview and run Phase 3; it closes only after the page is verified.", 409);
}

/* FOUND AT on the standing list, for the people whose poster was just saved.
   Only a line that was waiting is touched: a line of another program with the
   same e-mail is a different wait, and its key says so. */
async function settleBlanks(rows, user) {
  if (!rows.length) return 0;
  try {
    const tab = await ensureBlankTab();
    if (!tab.rows.length) return 0;
    const want = new Map(rows.map(r => [blankKey(r), r]));
    const raw = [];
    const when = nowText();
    for (const line of tab.rows) {
      if (line.foundAt) continue;
      const hit = want.get(blankKey(line));
      if (!hit) continue;
      raw.push({
        range: blankRange(`H${line.line}:J${line.line}`),
        values: [[when, when, `poster verified on Blogger${user && user.email ? ` by ${user.email}` : ""}`]]
      });
    }
    if (!raw.length) return 0;
    await writeCells({ raw, typed: [] }, intake.BLANK_TAB);
    return raw.length;
  } catch (_) {
    /* the list is a record; a save that worked is not undone by it */
    return 0;
  }
}

/* ---------- the standing list: who is still without a poster ----------

   One Drive folder per program, and a batch worked on a Tuesday. The question
   that follows the staff around is not "what did this scan find" but "who is
   still waiting", program after program, week after week. That list is kept in
   a tab of its own — NO POSTER, beside the list — so it survives the session,
   the deploy and the batch: a person is written there when a scan or an update
   finds them without a picture, and FOUND AT is filled in on the day a picture
   reaches their page. Nothing is deleted: the tab is the record. */

const blankRange = (range) => `'${intake.BLANK_TAB}'!${range}`;

/* The tab, made the first time it is used and never again: a workbook that
   already has one keeps it, with whatever it has learned. */
async function ensureBlankTab() {
  const title = intake.BLANK_TAB;
  const lastColumn = lib.colLetter(intake.BLANK_HEADERS.length - 1);
  const sheets = await via("sheets", "meta");
  const found = sheets.map(s => s.properties || s).find(p => String(p.title) === title);
  if (!found) {
    try {
      await via("sheets", "add", title, 1000, intake.BLANK_HEADERS.length);
    } catch (e) {
      if (!/already exists/i.test(String(e.googleMessage || ""))) throw sheetsError(e, `Creating the ${title} tab failed`);
    }
    await writeCells({ raw: [{ range: blankRange(`A1:${lastColumn}1`), values: [intake.BLANK_HEADERS] }], typed: [] });
    return { rows: [], heads: intake.BLANK_HEADERS, created: true, nextRow: 2 };
  }
  let values = await read(title, `A1:${lastColumn}`);
  let heads = (values[0] || []).map(lib.normHeader);
  const missing = intake.BLANK_HEADERS.filter(h => !heads.includes(h));
  if (missing.length) {
    const at = heads.reduce((n, h, i) => (h ? i + 1 : n), 0);
    try { await via("sheets", "grid", title, 1, at + missing.length); }
    catch (e) { throw sheetsError(e, `Widening the ${title} tab failed`); }
    await writeCells({ raw: [{ range: blankRange(`${lib.colLetter(at)}1:${lib.colLetter(at + missing.length - 1)}1`), values: [missing] }], typed: [] });
    values = await read(title, `A1:${lastColumn}`);
    heads = (values[0] || []).map(lib.normHeader);
  }
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    /* A sheet answers a blank line with an empty list, or not at all. */
    const line = Array.isArray(values[i]) ? values[i] : [];
    const get = (header) => {
      const at = heads.indexOf(lib.normHeader(header));
      return at >= 0 ? lib.text(line[at]) : "";
    };
    const email = lib.normEmail(get("EMAIL"));
    if (!email) continue;
    /* line is the row of THIS tab, and the only number a write may use. It is
       kept apart from `row`, which is the ROW column — the student's row in
       FOR POSTER — because the two are different the moment the tab has a
       blank line in it, and writing FOUND AT to the student's row would mark
       somebody else's wait as over. */
    const row = { line: i + 1, row: get("ROW") };
    for (const header of intake.BLANK_HEADERS) row[headerKeyOf(header)] = get(header);
    row.email = email;
    row.emailText = get("EMAIL");
    rows.push(row);
  }
  return { rows, heads, created: false, nextRow: rows.length ? rows[rows.length - 1].line + 1 : 2 };
}

/* "WHAT IS WRITTEN" → whatIsWritten, for the answers the screen reads. */
function headerKeyOf(header) {
  return String(header).toLowerCase().replace(/[^a-z0-9]+([a-z0-9])/g, (_, c) => c.toUpperCase());
}

/* Each email, program and batch is a separate waiting entry. */
function blankKey(row) {
  const batch = lib.batchNumber(row.batch) || lib.normBatch(row.batch);
  return [lib.normEmail(row.email), lib.normProgram(row.program), batch].join("|");
}

/* Writes one line per person, keeping the line that is already there: FOUND AT
   is the only cell a run may fill in later, and a person who waits again after
   a page lost their picture gets a new FOUND AT — the old one was true when it
   was written, and the note says which run saw what. */
async function writeBlanks(tab, found, note, when) {
  const byKey = new Map(tab.rows.map(r => [blankKey(r), r]));
  const fresh = [];
  const again = [];
  for (const row of found) {
    const key = blankKey(row);
    const line = byKey.get(key);
    /* One value per header, in order: the row number of the list is what the
       staff search for, so it is written with the rest. */
    const values = [
      row.emailText || row.email, row.fullName || row.displayName || "", row.program || "", row.batch || "",
      String(row.row || ""),
      row.whatIsWritten || (row.hasPage ? "a 2x2 picture" : "no page yet"),
      (row.lookedFor || []).join(" | "), "", when, row.note || note || ""
    ];
    if (line) { again.push({ line, values, row }); continue; }
    fresh.push({ values, row, key });
  }
  return { fresh, again };
}

/* Reads the list for the screen: the waiting ones first, the found ones after,
   program by program, so the pane can count them without reading the sheet
   again on every paint. */
async function posterBlanks() {
  const tab = await ensureBlankTab();
  const rows = tab.rows.map(r => ({
    /* line: where the person sits on THIS tab (what a write uses).
       row: the student's row in FOR POSTER, from the ROW column — the intake
       row a saved poster is written to. Never the other way round. */
    line: r.line,
    row: Number(r.row || 0) || null,
    email: r.email,
    fullName: r.student,
    program: r.program,
    batch: r.batch,
    intakeRow: Number(r.row || 0) || null,
    whatIsWritten: /^no page yet$/i.test(r.whatIsWritten || "") ? "no page ID recorded at the time of scan; page may exist" : (r.whatIsWritten || ""),
    lookedFor: String(r.lookedFor || "").split("|").map(x => x.trim()).filter(Boolean),
    foundAt: r.foundAt || "",
    foundOn: r.foundOn || "",
    note: r.note || "",
    waiting: !r.foundAt
  }));
  const waiting = rows.filter(r => r.waiting);
  const groups = new Map();
  for (const r of rows) {
    const key = `${lib.normProgram(r.program)}|${lib.normBatch(r.batch)}`;
    if (!groups.has(key)) groups.set(key, { program: r.program, batch: r.batch, waiting: 0, found: 0 });
    const g = groups.get(key);
    if (r.waiting) g.waiting += 1; else g.found += 1;
  }
  return {
    tab: intake.BLANK_TAB,
    rows,
    waiting,
    scopes: [...groups.values()].sort((a, b) =>
      String(a.program).localeCompare(String(b.program)) || String(a.batch).localeCompare(String(b.batch))),
    waitingCount: waiting.length,
    foundCount: rows.length - waiting.length,
    programs: groups.size
  };
}

/* The passers of the batches a press was for, who have no poster link at all:
   what the scan and the update write into the list. A passer who has a poster
   link is not on it — their picture may still be missing from the page, and
   that is the update's own answer (see the run). */
function blanksOf(rows, extra) {
  const out = [];
  for (const row of rows) {
    if (intake.resultOf(row, intake.PASSING_GRADE) !== "PASSED") continue;
    if (lib.text(row.posterUrl)) continue;
    out.push({
      /* What the caller already worked out wins over what the list can guess:
         a line from a run brings its own names and the reason it is there. */
      ...row,
      row: row.row,
      email: row.sourceEmail || row.email || "",
      emailText: row.sourceEmail || row.email || "",
      fullName: row.fullName || row.displayName || "",
      program: lib.text(row.program),
      batch: lib.text(row.batch),
      whatIsWritten: row.whatIsWritten || (lib.text(row.pageId) ? "the 2x2 picture" : "no page yet"),
      lookedFor: row.lookedFor || lib.missingKeys(row),
      hasPage: Boolean(lib.text(row.pageId)),
      ...extra
    });
  }
  return out;
}

/* ---------- the poster decisions ---------- */

/* The staff decides, student by student, which file is the poster of that
   student. The decision is kept, so that the next scan does not ask again
   about the same file, and so that a file the staff refused is never used
   behind their back. A re-upload makes a new file id: that is a new question,
   and it is asked. */
const POSTER_DECISIONS = "blogger_poster_decisions";

const decisionKey = (row, fileId) => `${row}:${fileId}`;

async function posterDecisions() {
  try { return await store.list(POSTER_DECISIONS); }
  catch (_) { return []; }
}

async function decidePoster({ row, fileId, approved, by, posterUrl }) {
  if (!row || !fileId) throw lib.fail("invalid_pick", "A decision needs a row and a file.", 400);
  if (!/^[A-Za-z0-9_-]{10,}$/.test(String(fileId))) throw lib.fail("invalid_file", "That is not a Google Drive file id.", 400);
  const id = decisionKey(row, fileId);
  const record = {
    id, row: Number(row), fileId: String(fileId), approved: approved === true,
    posterUrl: lib.text(posterUrl), by: lib.text(by), at: new Date().toISOString()
  };
  let saved;
  try { saved = await store.update(POSTER_DECISIONS, id, record); }
  catch (_) { saved = null; }
  if (!saved) {
    try { saved = await store.create(POSTER_DECISIONS, record); }
    catch (e) { throw lib.fail("decision_failed", "The decision could not be kept: " + (e && e.message), 500); }
  }
  return saved || record;
}

/* The scan, with what the staff already decided: an approved file is the one
   offered, a refused file is left out, and a row whose only file was refused
   is listed as waiting for a new upload. */
function withDecisions(scan, decisions) {
  const byKey = new Map((decisions || []).map(d => [decisionKey(d.row, d.fileId), d]));
  const approved = new Map();
  const refused = new Set();
  for (const d of decisions || []) {
    if (d.approved === true) approved.set(Number(d.row), d);
    else refused.add(decisionKey(d.row, d.fileId));
  }
  const matches = [];
  const waiting = [];
  for (const m of scan.matches || []) {
    const d = byKey.get(decisionKey(m.row, m.fileId));
    if (d && d.approved !== true) { waiting.push({ ...m, note: "a file for this student was refused; upload a new poster" }); continue; }
    matches.push({ ...m, approved: Boolean(d && d.approved === true) });
  }
  const seen = new Set(matches.map(m => Number(m.row)));
  for (const [row, d] of approved) {
    if (seen.has(row)) continue;
    /* A decided poster that the scan did not find: the file may have been
       renamed, and the decision still names the picture the staff chose. */
    if (!scan.matches.some(m => Number(m.row) === row)) {
      waiting.push({ row, fullName: "", note: "the poster chosen for this student is not in the folder any more: scan again or choose another", fileId: d.fileId });
    }
  }
  return {
    ...scan,
    matches,
    refused: (scan.matches || []).filter(m => refused.has(decisionKey(m.row, m.fileId)))
      .map(m => ({ ...m, note: "refused by the staff: this file is not the poster of this student" })),
    waiting,
    approved: Array.from(approved.values()).map(d => ({ row: d.row, fileId: d.fileId, posterUrl: d.posterUrl, by: d.by, at: d.at }))
  };
}

/* ---------- phase 2: the results ---------- */

/* The rows of the results, wherever they came from: an uploaded file or the
   file behind a link. One shape, so the check and the save behave the same. */
function resultsFromRows(table, name, kind) {
  const list = intake.resultsFromRows(table);
  if (!list.rows.length) {
    throw lib.fail("no_students",
      `No student was found in ${name ? `"${name}"` : "the file"}. The first row must be the header, with an e-mail column (EMAIL) and a CERT. NO., RESULT or GRADE column.`, 400);
  }
  return list.rows;
}

/* An uploaded file: the rows are parsed from the bytes. A workbook with a tab
   called PASSED (or RANK, or RESULTS) is read from that tab — the tab that
   carries the result — not from the first tab, which is QUIZ 1. */
function readResults(body) {
  const file = body && body.file;
  if (!file || typeof file !== "object") {
    throw lib.fail("no_file", "Choose the CSV or Excel file of the results first.", 400);
  }
  let parsed;
  try { parsed = intake.readResults(file); }
  catch (e) { throw lib.fail("bad_file", e.message || "The file could not be read.", 400); }
  const rows = resultsFromRows(parsed.rows, parsed.name, parsed.kind);
  /* Only a workbook has tabs to report; a CSV has none. */
  const sheet = parsed.kind === "xlsx" ? intake.sheetReport(parsed) : null;
  return { name: parsed.name, kind: parsed.kind, rows, sheet };
}

/* The file behind a link: the rows are the cells of the sheet or of the
   workbook, read once, and then treated exactly like an uploaded file. */
function resultsFromLink(body) {
  return readLinkedSheet(body.link).then((linked) => ({
    name: linked.name || "the link",
    kind: linked.kind,
    rows: resultsFromRows(linked.rows, linked.name, linked.kind),
    linked
  }));
}

/* ---------- a results table whose RESULT column says nothing ----------

   A sheet of results is not always finished: the names and the grades are
   there, and the column headed REMARKS / RESULT / STATUS is still empty, or
   says something no program can read ("for evaluation", "—"). The rows above
   were then counted as "without a result", the save wrote nothing, and the
   screen showed 0 passed of 237 rows in the file — a zero with no reason.

   The grade is a result of its own: a grade at or above the passing mark is a
   PASS, below it is a FAILURE. The owner asked for exactly this reading, so an
   unreadable or empty RESULT column is judged by the grade instead of being
   thrown away. Rows with neither a result nor a grade are still reported as
   "without a result" — nothing is invented for them. */

/* What the RESULT column of each row literally says, trimmed, when it is a
   word that is not PASSED or FAILED. Kept short and de-duplicated: the screen
   says "the RESULT column says: PENDING, FOR EVALUATION", which is what the
   staff have to go and fix in the sheet. */
function unreadableResults(rows) {
  const seen = new Map();
  for (const row of rows || []) {
    if (intake.resultOf(row, PASS_MARK_FOR_REPORT) ) continue;
    const said = lib.text(row.result);
    if (!said) continue;
    const key = said.toUpperCase().slice(0, 40);
    if (!seen.has(key)) seen.set(key, said.slice(0, 60));
  }
  return [...seen.values()].slice(0, 6);
}
/* The mark the report above uses; the run's own passing mark is what decides
   anything that is written. */
const PASS_MARK_FOR_REPORT = 75;

/* The same rows, judged by the grade when the RESULT column says nothing a
   program can read. A row that keeps its own readable result is not touched:
   "FAILED" beside a grade of 88 is still FAILED, because the sheet said so. */
function readByGradeWhenTheResultIsSilent(rows, passing) {
  let read = 0;
  const out = (rows || []).map(row => {
    const said = intake.normalizeResult(row.result);
    if (said) return { ...row, result: said, source: row.source || "the RESULT column" };
    const byGrade = intake.resultFromGrade(row.grade, passing, row.gradeScale);
    if (!byGrade) return row;
    read += 1;
    return { ...row, result: byGrade, source: "the grade: the RESULT column is empty or says something else" };
  });
  return { rows: out, read };
}

/* The file against the tab: who passed, who failed, and who is not in the file. */
async function resultsPlan(body, forWrite, source) {
  if (body.importMissing === true) throw lib.fail('phase1_required', 'Phase 2 cannot add students. Save missing students in Phase 1 first, then return to Phase 2.', 409);
  const upload = source || readResults(body);
  const sheet = upload.sheet || (upload.linked && upload.linked.sheet) || null;
  const tab = await readIntakeTab();
  let program = lib.normProgram(body.program);
  let batch = lib.normBatch(body.batch);
  const given = Array.isArray(body.rows) && body.rows.length;
  if (!given && (!program || !batch)) {
    const keys = new Set(tab.rows.map(r => `${intake.norm(r.program)}|${intake.norm(r.batch)}`));
    if (keys.size > 1) {
      throw lib.fail("scope_required",
        `The ${intake.INTAKE_TAB} tab has students of ${keys.size} different program and batch combinations. Choose the program and the batch this file is for.`, 400);
    }
  }
  if (forWrite) {
    const cohort = phase1Cohort(tab, body);
    program = lib.normProgram(cohort.program); batch = lib.normBatch(cohort.batch);
    body = { ...body, program: cohort.program, batch: cohort.batch };
  }
  const inScope = scopeRows(tab.rows, body);
  const wrongScope = (upload.rows || []).filter(r =>
    (program && lib.text(r.program) && lib.normProgram(r.program) !== program) ||
    (batch && lib.text(r.batch) && !lib.sameBatch(r.batch, batch)));
  if (wrongScope.length) {
    throw lib.fail("result_scope_mismatch", "The result file contains a different program or batch from the selected scope. Check the file and selection before saving.", 400);
  }
  const passing = Number(body.passing) > 0 ? Number(body.passing) : intake.PASSING_GRADE;
  /* A finished grade is a result even when the RESULT column was left empty:
     the owner's file had 237 names and grades and a silent status column, and
     every row of it was thrown away as "no result". */
  const judged = readByGradeWhenTheResultIsSilent(upload.rows, passing);
  const rows = judged.rows;
  const withResult = [];
  const noResult = [];
  for (const r of rows) {
    const result = intake.resultOf(r, passing);
    if (result) withResult.push(r);
    /* The reason names the column that was really read, so a staff member who
       exported "Status: Finished" with no grade is told what is missing, not
       sent looking for a column that is already there. */
    else {
      const hasStatus = Boolean(intake.normalizeResult(r.result));
      const hasGradeColumn = r.grade !== "" && r.grade !== undefined;
      const why = hasStatus || hasGradeColumn
        ? "the grade says nothing (it is not a number), and the status is not PASSED or FAILED"
        : "no result and no grade";
      noResult.push({ line: r.line, email: r.sourceEmail, fullName: r.fullName, reason: why });
    }
  }
  const found = intake.matchResults(withResult, inScope, { passing });
  const matched = found.matched.map(m => ({
    line: m.line, row: m.row, fullName: m.student.displayName || m.student.fullName, email: m.student.sourceEmail,
    program: m.student.program, batch: m.student.batch, result: m.result, grade: m.grade, gradeScale: m.gradeScale, examDate: m.examDate, matchedBy: m.matchedBy,
    /* The number is read from the file of passers, and the tab keeps it once
       the results are saved. */
    certNumber: m.certNumber || m.student.certNumber || "",
    /* The name as the file wrote it, so the save can compare it with the
       registration and keep the difference. */
    firstName: m.firstName, middleName: m.middleName, lastName: m.lastName
  }));
  const touched = new Set(matched.map(m => m.row));
  /* A student who is in the file but has no result is not "absent": the file
     simply does not say what the result is. */
  const inFile = new Set(intake.matchResults(noResult, inScope, { passing }).matched.map(m => m.row));
  const failedByAbsence = inScope.filter(r => !touched.has(r.row) && !inFile.has(r.row))
    .map(r => ({ ...studentBase(r), reason: "not in the file" }));
  const passed = matched.filter(m => m.result === "PASSED");
  const failed = matched.filter(m => m.result === "FAILED");
  const mode = body.mode === "all" ? "all" : "passers";
  return {
    tab, mode, passing, inScope, sheet,
    /* What the screen asked to write ONTO, kept beside the rows it found: a
       cohort that is empty tells the screen to add its students, and the
       answer has to say which cohort that is. */
    asked: { program: lib.text(body.program), batch: lib.text(body.batch) },
    file: { name: upload.name, kind: upload.kind, students: upload.rows.length },
    total: upload.rows.length, passed: passed.length, failed: failed.length,
    /* How many rows were read by their grade because the RESULT column said
       nothing: a number the screen says out loud, so a silent column is known
       instead of guessed at. */
    readByGrade: judged.read,
    /* What the RESULT column literally says on the rows that could not be read
       at all (no grade either): the staff fix the sheet, not a guess. */
    unreadableResults: unreadableResults(judged.rows.filter(r => !intake.resultOf(r, passing))),
    matched, failedByAbsence, noResult, unmatched: found.unmatched, ambiguous: found.ambiguous,
    /* What is written to the tab. A FAILURE is written too, and it has to be:
       the failures are in the FAILED tab of the workbook, and a failure that
       is not written is a failure that never gets its e-mail. The mode decides
       only the students the file does NOT name:
         "passers" — nothing more is written; a student not in the file keeps
                     what the tab already says;
         "all"     — a student not in the file is marked FAILED (which can
                     empty the page of somebody whose result never arrived).
       Phase 4's two lists read `resultOf` on the tab, and only a passer has a
       cert number, so a failure is never on a certificate. */
    passers: passed,
    failures: failed,
    toSave: [...passed, ...failed],
    absence: mode === "all" ? failedByAbsence : []
  };
}

const resultsAnswer = (plan, dryRun, saved) => ({
  dryRun, mode: plan.mode, file: plan.file, passing: plan.passing,
  /* The cohort the save was for, and whether the tab has any student in it:
     with an empty cohort the press saves nothing, and the screen says why and
     what adds the students instead of leaving a zero with no reason. */
  scopeAsked: plan.asked || { program: "", batch: "" },
  cohortRows: (plan.inScope || []).length,
  cohortEmpty: (plan.inScope || []).length === 0,
  readByGrade: plan.readByGrade || 0,
  unreadableResults: plan.unreadableResults || [],
  total: plan.total, passed: plan.passed, failed: plan.failed,
  matched: plan.matched, failedByAbsence: plan.failedByAbsence, noResult: plan.noResult,
  unmatched: plan.unmatched, ambiguous: plan.ambiguous,
  /* Which tab the rows were read from, and the tabs the workbook has, so the
     screen can say "read from PASSED" instead of leaving the staff to guess. */
  sheet: plan.sheet || null,
  ...(dryRun ? {} : { saved })
});

async function resultsCheck(body) {
  return resultsAnswer(await resultsPlan(body, false), true, 0);
}

async function resultsSave(body, user, source) {
  const plan = await resultsPlan(body, true, source);
  const scope = linkScope(plan.inScope, body);
  const at = nowText();
  const raw = [];
  for (const m of plan.toSave) {
    const cells = { result: m.result, grade: lib.formatGrade(m.grade, m.gradeScale), resultAt: at };
    const row = plan.tab.rows.find(r => r.row === m.row);
    if (m.examDate && row && !row.examDate) cells.examDate = m.examDate;
    /* The number of the certificate and of the membership ID travel with the
       result, because the file of passers is where they are written. A number
       already in the tab is only replaced when the file carries one. */
    if (m.certNumber) cells.certNumber = m.certNumber;
    /* The name of the file next to the name of the registration, and what
       differs. Nothing is corrected here: a certificate that silently changed a
       name would be printed wrong. */
    const differs = intake.nameDiscrepancy(
      row || {},
      { firstName: m.firstName, middleName: m.middleName, lastName: m.lastName, fullName: m.fullName }
    );
    if (m.firstName || m.lastName) {
      cells.resultFirstName = m.firstName || "";
      cells.resultMiddleName = m.middleName || "";
      cells.resultLastName = m.lastName || "";
    }
    if (differs.length) cells.nameDifference = differs.join("; ");
    raw.push(...intakeCells(plan.tab.columns, m.row, cells));
  }
  for (const s of plan.absence) raw.push(...intakeCells(plan.tab.columns, s.row, { result: "FAILED", grade: "", resultAt: at }));
  const saved = plan.toSave.length + plan.absence.length;
  if (raw.length) {
    await writeCells({ raw, typed: [] }, intake.INTAKE_TAB);
    await appendLog(user, "RESULTS", `${saved} result(s) saved (${plan.mode}) from ${plan.file.name || "a file"}`);
  }
  /* What the tab holds now, and where: the screen of Phase 3 and the lists of
     Phase 4 read the same answer, and the link that made it is kept with it. */
  return {
    ...resultsAnswer(plan, false, saved),
    scope: {
      program: scope.program, batch: scope.batch,
      total: plan.inScope.length, passed: plan.passed, failed: plan.failed
    }
  };
}

/* Takes the results of the chosen students back, so that another file can be
   uploaded. The e-mail status goes with them. */
async function resultsClear(body, user) {
  if (body.confirm !== true) throw lib.fail("confirm_required", "Clearing the results is confirmed with confirm: true.", 400);
  const tab = await ensureIntakeTab(0);
  const inScope = scopeRows(tab.rows, body);
  const withResult = inScope.filter(r => r.result || r.grade || r.emailStatus);
  if (withResult.some(r => /^(SENDING|ERROR)/i.test(lib.text(r.emailStatus)))) throw lib.fail("email_review_required", "An interrupted or uncertain email attempt must be reviewed before results can be cleared; nothing was cleared.", 409);
  const raw = [];
  for (const row of withResult) {
    raw.push(...intakeCells(tab.columns, row.row, { result: "", grade: "", resultAt: "", emailStatus: "", emailAt: "" }));
  }
  if (raw.length) {
    await writeCells({ raw, typed: [] }, intake.INTAKE_TAB);
    await appendLog(user, "RESULTS", `${raw.length} result(s) cleared`);
  }
  return { cleared: withResult.length, rows: withResult.map(studentBase) };
}

/* ---------- phase 2: the result e-mails ---------- */

/* The delivery log: the tab "EMAIL LOG" of the workbook. Every attempt of a
   result e-mail is written there, so the history survives a results_clear
   (which empties EMAIL STATUS) and a row whose status cell could not be
   written. mailPlan reads it and refuses to send an address the log already
   holds as SENT, unless "send again" was chosen. */
const MAIL_LOG = "EMAIL LOG";
const MAIL_LOG_HEADERS = ["TIMESTAMP", "EMAIL", "PROGRAM", "RESULT", "SUBJECT", "STATUS", "DETAIL"];

async function ensureMailLogTab() {
  const last = lib.colLetter(MAIL_LOG_HEADERS.length - 1);
  const sheets = await via("sheets", "meta");
  const found = sheets.map(s => s.properties || s).find(p => String(p.title) === MAIL_LOG);
  if (!found) {
    try { await via("sheets", "add", MAIL_LOG, 500, MAIL_LOG_HEADERS.length); }
    catch (e) {
      if (!/already exists/i.test(String(e.googleMessage || ""))) throw sheetsError(e, `Creating the ${MAIL_LOG} tab failed`);
    }
    await writeCells({ raw: [{ range: emailRange(MAIL_LOG, `A1:${last}1`), values: [MAIL_LOG_HEADERS] }], typed: [] }, MAIL_LOG);
    return { created: true };
  }
  return { created: false };
}

/* The entries of the log, newest last. A workbook without the tab has none. */
async function readMailLog() {
  let rows;
  try { rows = await read(MAIL_LOG, `A2:${lib.colLetter(MAIL_LOG_HEADERS.length - 1)}`); }
  catch (e) { if (e && e.code === "missing_tab") return []; throw e; }
  return (rows || []).map((r, i) => ({
    sheetRow: i + 2, at: lib.text(r && r[0]), email: lib.text(r && r[1]), program: lib.text(r && r[2]),
    result: lib.text(r && r[3]).toUpperCase(), subject: lib.text(r && r[4]),
    status: lib.text(r && r[5]), detail: lib.text(r && r[6])
  })).filter(r => [r.at,r.email,r.program,r.result,r.subject,r.status,r.detail].some(Boolean));
}

const mailLogKey = (email, program, result) =>
  `${lib.normEmail(email)}|${lib.normProgram(program)}|${String(result || "").toUpperCase()}`;

function mailFrom(settings) {
  return {
    email: google.senderEmail(),
    name: env("BLOGGER_EMAIL_FROM_NAME", (settings && settings.EMAIL_SENDER_NAME) || "ACTI Board of Examination"),
    replyTo: env("BLOGGER_EMAIL_REPLY_TO", (settings && settings.EMAIL_REPLY_TO) || "")
  };
}

/* SETTINGS EMAIL_APPEND_PASSWORD = ON adds the password of the page to the
   e-mail: the one in BLOG UPDATES, the one the rule makes from the last name
   and the membership number, or the membership password of SETTINGS. */
/* The surname of a student of the tab. The row carries LAST NAME when the list
   had the column; when it did not, the name the page shows ends in the surname,
   and the surname is what the password is made of. */
function surnameOf(row) {
  const explicit = lib.text(row && row.lastName);
  if (explicit) return explicit;
  const shown = lib.text(row && (row.displayName || row.fullName));
  const words = shown.split(/\s+/).filter(Boolean);
  if (words.length < 2) return "";
  const last = words[words.length - 1];
  /* An initial is not a surname: "JUAN D." has one word before it. */
  return /\.$/.test(last) && words.length < 3 ? "" : last;
}

/* The password of a page: the Del-rule password the staff already use — the
   first three letters of the surname and the last three characters of the
   certificate number ("Del123").

   This is one answer, in one place. The page run wrote nothing at all when the
   row carried no password of its own, while the check and the preview both
   said a batch password was wanted: a page that was told "PASSWORD" stayed
   told "PASSWORD", press after press, with NO CHANGE in between. The password
   is never guessed: a row without a number has no password, and the page keeps
   the one it has until the number arrives. */
function pagePassword(row, update, settings) {
  const saved = lib.sanitizePassword(update && update.password);
  if (saved) return saved;
  const number = lib.text((update && update.membershipNo) || (row && row.certNumber));
  const del = lib.sanitizePassword(lib.generatePassword(surnameOf(row), number));
  if (del) return del;
  return lib.sanitizePassword(settings.MEMBERSHIP_PASSWORD || "");
}

function appendPassword(text, password) {
  return password ? `${text}\n\nPassword: ${password}` : text;
}

/* What every student with a result would be sent. */
async function mailPlan(body) {
  const [tab, view, wb, logRows, independentLog] = await Promise.all([readIntakeTab(), emailView(), loadWorkbook(), readMailLog(), store.list("blogger_existing_mail")]);
  // One Control Center template per result for every program, including CTP.
  /* the addresses the delivery log already holds as sent */
  const loggedSent = new Set(logRows.filter(r => /^SENT$/i.test(r.status)).map(r => mailLogKey(r.email, r.program, r.result)));
  const loggedUncertain = new Set(logRows.filter(r => /^(ERROR|SENDING)/i.test(r.status)).map(r => mailLogKey(r.email, r.program, r.result)));
  const settings = wb.settings;
  const from = mailFrom(settings);
  const resend = body.resend === true;
  const append = /^(1|true|yes|on)$/i.test(lib.text(settings.EMAIL_APPEND_PASSWORD));
  const updates = new Map();
  for (const u of wb.updates.rows) {
    const key = `${lib.normEmail(u.email)}|${lib.normProgram(u.program)}`;
    if (!updates.has(key)) updates.set(key, u);
  }
  const students = [];
  for (const row of scopeRows(tab.rows, body)) {
    const result = lib.text(row.result).toUpperCase();
    if (!result) continue;
    const base = { ...studentBase(row), result, grade: row.grade };
    const sent = /^SENT$/i.test(lib.text(row.emailStatus));
    const key = `${lib.normProgram(row.program)}|${result}`;
    const program = view.programs.find(p => lib.normProgram(p.program) === lib.normProgram(row.program)) || null;
    const template = view.template[result.toLowerCase()] || {};
    base.templateSource = "Control Center template (all programs)";
    const reasons = [];
    if (!intake.isEmail(row.sourceEmail)) reasons.push("no e-mail address");
    if (!program) reasons.push(`${row.program || "the program"} is not in the e-mail programs`);
    if (!lib.text(template.subject) || !lib.text(template.body)) reasons.push(`no ${result} template`);
    let mail = { subject: "", body: "" };
    if (!reasons.length) {
      const institute = view.institutes.find(i => i.institute === program.institute) || {};
      const rendered = email.render(template, {
        result,
        student: {
          name: row.fullName || row.displayName,
          firstName: intake.firstNameOf(row),
          grade: lib.formatGrade(row.grade) || row.grade,
          examDate: row.examDate
        },
        program, institute
      });
      mail = { subject: rendered.subject, body: rendered.body };
      if (rendered.missing.length) reasons.push(`the e-mail is missing: ${rendered.missing.join(", ")}`);
    }
    if (reasons.length) {
      students.push({ ...base, state: "blocked", reason: reasons.join("; "), subject: mail.subject, body: mail.body });
      continue;
    }
    const independentAttempt = independentLog.find(r => [r, ...(r.attempts || [])].some(a => mailLogKey(a.email, r.program, r.result) === mailLogKey(row.sourceEmail, row.program, result) || mailLogKey(a.originalEmail, r.program, r.result) === mailLogKey(row.sourceEmail, row.program, result)));
    if (independentAttempt) {
      students.push({ ...base, state:/^SENT(?:_REVIEWED)?$/.test(independentAttempt.status) ? 'sent' : 'blocked', reason:'An independent-batch delivery attempt already exists; review its history before sending.', subject:mail.subject, body:mail.body });
      continue;
    }
    const update = updates.get(`${lib.normEmail(row.sourceEmail)}|${lib.normProgram(row.program)}`);
    const password = append ? pagePassword(row, update, settings) : "";
    /* a row that says SENDING was claimed by a run that did not finish: the
       outcome is unknown, so nothing is sent again without "send again" */
    if (/^(SENDING|ERROR)/i.test(lib.text(row.emailStatus)) || loggedUncertain.has(mailLogKey(row.sourceEmail, row.program, result))) {
      students.push({
        ...base, state: "blocked",
        reason: "a previous attempt may have been delivered — check the sender's Sent folder and reconcile it before any retry",
        subject: mail.subject, body: appendPassword(mail.body, password)
      });
      continue;
    }
    /* the delivery log remembers a send whose status cell was cleared */
    if (!sent && loggedSent.has(mailLogKey(row.sourceEmail, row.program, result))) {
      students.push({
        ...base, state: "sent", reason: "already sent (delivery log; no batch identifier — review the individual history if this may belong to another batch)",
        subject: mail.subject, body: appendPassword(mail.body, password)
      });
      continue;
    }
    students.push({
      ...base, state: sent ? "sent" : "ready",
      reason: sent ? "already sent" : "",
      subject: mail.subject, body: appendPassword(mail.body, password)
    });
  }
  /* A FAILURE is never sent because a run was pressed. Each failure is held
     on its own, and it leaves only when a human ticks THAT STUDENT. The
     passers go as they always did: nothing about a PASSED row changes.
     "sendFailed" is kept for one honest reason — a run that says "all the
     failures" — but the per-student list is what a screen sends. */
  const chosen = new Set();
  if (Array.isArray(body.sendFailedRows)) {
    for (const row of body.sendFailedRows) {
      const n = Number(row);
      if (Number.isFinite(n) && n > 0) chosen.add(n);
    }
  }
  for (const s of students) {
    if (s.state !== "ready") continue;
    if (String(s.result).toUpperCase() !== "FAILED") continue;
    if (body.sendFailed === true) continue;                 // the whole batch, asked for
    if (chosen.has(Number(s.row))) continue;                // this student, ticked
    s.state = "held";
    s.reason = "a failure — held back until you tick this student";
  }
  const count = (state) => students.filter(s => s.state === state).length;
  const of = (result) => students.filter(s => String(s.result).toUpperCase() === result).length;
  /* The failures of this batch, with the two facts a screen needs: the key to
     tick, and whether that tick is allowed to send. */
  const failures = students
    .filter(s => String(s.result).toUpperCase() === "FAILED")
    .map(s => ({
      row: s.row, fullName: s.fullName, email: s.email, grade: s.grade,
      state: s.state, reason: s.reason || "",
      canSend: s.state === "ready" || s.state === "held",
      chosen: s.state === "ready"
    }));
  return {
    tab, from, total: students.length,
    ready: count("ready"), blocked: count("blocked"), sent: count("sent"), held: count("held"),
    passed: of("PASSED"), failed: of("FAILED"),
    failures, students, logRows
  };
}

const mailAnswer = (plan) => ({
  total: plan.total, ready: plan.ready, blocked: plan.blocked, sent: plan.sent, held: plan.held,
  passed: plan.passed, failed: plan.failed, failures: plan.failures || [],
  from: plan.from, students: plan.students
});

/* Sending is the one step that cannot be taken back. When the tab holds more
   than one program and batch and neither was chosen, nothing is guessed: the
   preview and the send both refuse until the staff say which batch this is.
   An empty tab is not refused here — the preview says "nothing to send". */
async function requireMailScope(body) {
  const asking = (Array.isArray(body.rows) && body.rows.length) || lib.normProgram(body.program) || lib.normBatch(body.batch);
  if (asking) return;
  const tab = await readIntakeTab();
  const keys = new Set(tab.rows.filter(r => lib.text(r.result)).map(r => `${intake.norm(r.program)}|${intake.norm(r.batch)}`));
  if (keys.size > 1) {
    throw lib.fail("scope_required",
      `The ${intake.INTAKE_TAB} tab has results in ${keys.size} different program and batch combinations. Choose the program and the batch these e-mails are for.`, 400);
  }
}

function phaseOneMailFingerprint(from, student) {
  return crypto.createHash("sha256").update(stableJson({from, student})).digest("hex");
}
async function resultsEmailPreview(body) {
  await requireMailScope(body);
  const plan = await mailPlan(body);
  const answer = mailAnswer(plan);
  answer.students = answer.students.map(student => ({ ...student, previewFingerprint:phaseOneMailFingerprint(plan.from, student) }));
  return answer;
}

function mimeHeader(value) {
  const raw = String(value === null || value === undefined ? "" : value).replace(/[\r\n]+/g, " ").trim();
  if (!raw) return "";
  return /^[\x20-\x7E]*$/.test(raw) ? raw : `=?UTF-8?B?${Buffer.from(raw, "utf8").toString("base64")}?=`;
}

function mimeAddress(name, email) {
  const mail = String(email || "").trim();
  const display = String(name || "").replace(/["\\]/g, "").trim();
  return display ? `${mimeHeader(display)} <${mail}>` : mail;
}

/* The whole message, ready for the Gmail API. */
function resultMime({ from, fromName, to, subject, text, replyTo }) {
  const body = Buffer.from(String(text || "").replace(/\r\n?/g, "\n"), "utf8").toString("base64").replace(/(.{76})/g, "$1\r\n");
  const headers = [
    `From: ${mimeAddress(fromName, from)}`,
    `To: ${mimeAddress("", to)}`,
    `Subject: ${mimeHeader(subject)}`,
    "MIME-Version: 1.0",
    "X-Mailer: ACTI Control Center"
  ];
  if (replyTo) headers.push(`Reply-To: ${mimeAddress("", replyTo)}`);
  return headers.join("\r\n") + "\r\n" +
    "Content-Type: text/plain; charset=\"UTF-8\"\r\nContent-Transfer-Encoding: base64\r\n\r\n" + body + "\r\n";
}

const base64url = (value) => Buffer.from(value, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

const MAIL_FATAL = new Set(["gmail_not_configured", "gmail_reauth_required", "gmail_unauthorized"]);

/* What a run may send: the rows the preview called ready. A held failure is
   not ready, so a run without "send the failures too" never reaches it. */
function mailTodo(plan) {
  return plan.students.filter(s => s.state === "ready");
}

/* What is written in the tab when a message is not sent. */
function mailErrorText(e) {
  const said = String((e && (e.googleMessage || e.message)) || e || "unknown error");
  return e && (e.status === 401 || e.status === 403) ? "Gmail refused the message: " + said : said;
}

/* An error that will repeat for every student: the run stops there. */
function mailFatal(e) {
  const code = e && e.code;
  if (MAIL_FATAL.has(code)) return { code, status: code === "gmail_reauth_required" ? 401 : code === "gmail_not_configured" ? 503 : 403 };
  if (e && (e.status === 401 || e.status === 403)) return { code: "gmail_forbidden", status: 403 };
  return null;
}

/* One run of the result e-mails. The rows of the batch are claimed in ONE
   write (SENDING) before the first message goes out, so a run that stops in
   the middle cannot leave a row that looks unsent; every claim then gets its
   final word (SENT or ERROR) in one write, and the attempts are appended to
   the delivery log in one write. A lease keeps two runs from sending at the
   same time. Three writes per run also keep the Sheets write quota in view. */
async function resultsEmailSend(body, user) {
  if (body.confirm !== true) throw lib.fail("confirm_required", "Sending the results is confirmed with confirm: true.", 400);
  if (body.resend === true) throw lib.fail("bulk_resend_disabled", "Bulk resend is disabled: it could send duplicates. Review individual delivery history instead.", 409);
  await requireMailScope(body);
  if (process.env.VERCEL && !supa.enabled()) throw lib.fail("send_lock_unavailable", "Shared delivery lock unavailable; nothing was sent.", 503);
  let held;
  try {
    held = await lease.acquire("blogger_result_emails", 300000);
  } catch (_) {
    /* fail closed: without the lease nothing may be sent, and the reason must
       be plain (the concerns_locks table has to exist in Supabase first). */
    throw lib.fail("send_lock_unavailable",
      "The delivery lock could not be taken, so nothing was sent. Ask for the Supabase table \"concerns_locks\" to be created, then try again.", 500);
  }
  if (!held.ok) throw lib.fail("send_in_progress", "Another result e-mail run is still going on. Wait for it to finish, then try again.", 409);
  try {
    const plan = await mailPlan(body);
    if (!body.approved || typeof body.approved !== "object" || Array.isArray(body.approved)) {
      throw lib.fail("preview_required", "Preview and confirm the messages before sending; nothing was sent.", 400);
    }
    if (mailTodo(plan).some(student => body.approved[String(student.row)] !== phaseOneMailFingerprint(plan.from, student))) {
      throw lib.fail("preview_changed", "A ready student or message changed since preview; preview again before sending.", 409);
    }
    return await sendResultEmails(body, user, plan, held);
  } finally {
    try { await held.release(); } catch (_) { /* it expires by itself */ }
  }
}

/* A single Phase 1 result message requires its own current preview. FAILED is
   selected explicitly by this single-student action; resend is never inferred. */
async function singlePhaseOneMailPlan(body) {
  const row = Number(body.row);
  if (!lib.text(body.program) || !lib.text(body.batch) || !Number.isInteger(row) || row < 2) throw lib.fail("scope_required", "Choose the exact program, batch and student row.", 400);
  const scope = {program:lib.text(body.program), batch:lib.text(body.batch)};
  const plan = await mailPlan({ ...scope, rows:[row], sendFailedRows:[row], resend:false });
  if (plan.students.length !== 1 || plan.students[0].row !== row) throw lib.fail("student_not_found", "Exactly one matching student with a saved result is required.", 409);
  const student = plan.students[0];
  const fingerprint = crypto.createHash("sha256").update(stableJson({scope, from:plan.from, student})).digest("hex");
  return { scope, plan, student, fingerprint };
}
function legacyMailReviewId(scope, email, result) { return 'legacy_' + hash([existingBatchId(scope.program, scope.batch), lib.normEmail(email), lib.text(result).toUpperCase()]); }
async function singlePhaseOneMailContext(body) {
  const result = await singlePhaseOneMailPlan(body);
  const row = result.plan.tab.rows.find(r => r.row === result.student.row);
  const history = result.plan.logRows.filter(entry => mailLogKey(entry.email, entry.program, entry.result) === mailLogKey(row.sourceEmail, row.program, row.result))
    .map(entry => ({sheetRow:entry.sheetRow, at:entry.at, email:entry.email, program:entry.program, result:entry.result, status:entry.status, detail:entry.detail}));
  const independent = (await store.list('blogger_existing_mail')).filter(r => [r, ...(r.attempts || [])].some(a => mailLogKey(a.email, r.program, r.result) === mailLogKey(row.sourceEmail, row.program, row.result) || mailLogKey(a.originalEmail, r.program, r.result) === mailLogKey(row.sourceEmail, row.program, row.result)));
  const id = legacyMailReviewId(result.scope, row.sourceEmail, row.result);
  const reconciliation = await store.get(LEGACY_MAIL_REVIEWS, id);
  const attemptFingerprint = hash({scope:result.scope, row:row.row, email:lib.normEmail(row.sourceEmail), result:row.result, rowStatus:lib.text(row.emailStatus), rowAt:lib.text(row.emailAt), history, independent:independent.map(r => ({id:r.id,status:r.status,attempts:r.attempts || []}))});
  const uncertain = /^(SENDING|ERROR)/i.test(lib.text(row.emailStatus)) || history.some(h => /^(SENDING|ERROR)/i.test(h.status));
  const legacySentOnly = !lib.text(row.emailStatus) && history.some(h => /^SENT$/i.test(h.status));
  const currentReview = reconciliation && reconciliation.attemptFingerprint === attemptFingerprint ? reconciliation : null;
  const student = {...result.student};
  const deliveryBlock = student.state === 'ready' || (student.state === 'blocked' && /previous attempt may have been delivered/.test(student.reason || '')) || (student.state === 'sent' && legacySentOnly);
  if (!independent.length && currentReview && currentReview.decision === 'sent') { student.state = 'sent_staff_attested'; student.reason = 'Staff attested to sent evidence for this exact attempt; Gmail was not independently verified.'; }
  if (!independent.length && currentReview && currentReview.decision === 'not_delivered' && deliveryBlock && !/^SENT$/i.test(lib.text(row.emailStatus)) && (uncertain || legacySentOnly || student.state === 'ready')) { student.state = 'retry_ready'; student.reason = 'Staff attested to positive non-delivery evidence. A separate retry confirmation is required; a duplicate is possible.'; }
  const fingerprint = phaseOneMailFingerprint(result.plan.from, student);
  return {...result, student, fingerprint, review:{rowStatus:lib.text(row.emailStatus), rowAt:lib.text(row.emailAt), history, independent:independent.map(r => ({id:r.id,status:r.status,email:r.email})), uncertain, legacySentOnly, canReconcile:!independent.length && !/^SENT$/i.test(lib.text(row.emailStatus)) && (uncertain || legacySentOnly), attemptFingerprint, reconciliation:currentReview || null, staleReconciliation:Boolean(reconciliation && !currentReview), note:'Legacy EMAIL LOG has no batch identifier. A matching entry may belong to a different batch; inspect the sender and positive recipient-specific evidence before any decision. Absence from Gmail Sent is not proof of non-delivery. No attempt is automatically reconciled.'}};
}
async function singlePhaseOneMailPreview(body) {
  const result = await singlePhaseOneMailContext(body);
  return {scope:result.scope, from:result.plan.from, student:result.student, fingerprint:result.fingerprint, dryRun:true, review:result.review};
}
async function singlePhaseOneMailReconcile(body, user) {
  const evidence = lib.text(body.evidence), decision = lib.text(body.decision);
  if (body.confirm !== true || !lib.text(body.attemptFingerprint) || !['sent','not_delivered'].includes(decision) || (decision === 'sent' && (body.checkedSender !== true || evidence.length < 20)) || (decision === 'not_delivered' && (body.checkedBounce !== true || body.acceptDuplicateRisk !== true || evidence.length < 30))) throw lib.fail('confirm_required', 'Confirm the exact attempt and enter positive recipient-specific evidence; non-delivery also requires duplicate-risk acknowledgement.', 400);
  if (process.env.VERCEL && !supa.enabled()) throw lib.fail('storage_unavailable', 'Shared delivery history unavailable; nothing changed.', 503);
  let held;
  try { held = await lease.acquire('blogger_result_emails', 300000); }
  catch (_) { throw lib.fail('send_lock_unavailable', 'The delivery lock is unavailable; nothing changed.', 503); }
  if (!held.ok) throw lib.fail('send_in_progress', 'Another email operation is running.', 409);
  try {
    const context = await singlePhaseOneMailContext(body), review = context.review;
    if (!review.canReconcile || review.attemptFingerprint !== body.attemptFingerprint) throw lib.fail('review_changed', 'The delivery evidence changed or is not an uncertain legacy attempt; refresh before any decision.', 409);
    const row = context.plan.tab.rows.find(r => r.row === context.student.row), id = legacyMailReviewId(context.scope, row.sourceEmail, row.result);
    const prior = await store.get(LEGACY_MAIL_REVIEWS, id);
    if (prior && prior.attemptFingerprint === review.attemptFingerprint && prior.decision && prior.decision !== decision) throw lib.fail('review_conflict', 'A different staff decision already exists for this exact attempt; preserve and inspect that history.', 409);
    const entry = {at:new Date().toISOString(), by:lib.text(user && user.email), decision, evidence:evidence.slice(0,500), verification:'staff attestation; Gmail not independently verified', ...(decision === 'not_delivered' ? {duplicateRiskAcknowledged:true} : {})};
    const record = {id, batchId:existingBatchId(context.scope.program, context.scope.batch), scope:context.scope, row:row.row, email:lib.normEmail(row.sourceEmail), result:row.result, attemptFingerprint:review.attemptFingerprint, decision, status:decision === 'sent' ? 'SENT_REVIEWED' : 'NONDELIVERY_REVIEWED', evidence:entry.evidence, by:entry.by, at:entry.at, history:[...(prior && prior.history || []), entry]};
    if (prior) await store.update(LEGACY_MAIL_REVIEWS, id, record); else await store.create(LEGACY_MAIL_REVIEWS, record);
    const checked = await store.get(LEGACY_MAIL_REVIEWS, id);
    if (!checked || stableJson(checked) !== stableJson(record)) throw lib.fail('review_uncertain', 'The staff decision could not be verified; no email was sent.', 503);
    return {reconciled:true, review:checked, note:'Staff attestation recorded; no email was sent and Gmail was not independently verified. A retry, if applicable, requires a fresh preview and separate confirmation.'};
  } finally { try { await held.release(); } catch (_) {} }
}
async function singlePhaseOneMailSend(body, user) {
  if (body.confirm !== true || !lib.text(body.fingerprint)) throw lib.fail("confirm_required", "Preview and confirm this student's message first.", 400);
  if (process.env.VERCEL && !supa.enabled()) throw lib.fail("send_lock_unavailable", "Shared delivery lock unavailable; nothing sent.", 503);
  let held;
  try { held = await lease.acquire("blogger_result_emails", 300000); }
  catch (_) { throw lib.fail("send_lock_unavailable", "The delivery lock is unavailable; nothing sent.", 503); }
  if (!held.ok) throw lib.fail("send_in_progress", "Another result email operation is running.", 409);
  try {
    const result = await singlePhaseOneMailContext(body);
    if (!['ready','retry_ready'].includes(result.student.state) || result.fingerprint !== body.fingerprint || (result.student.state === 'retry_ready' && body.confirmRetry !== true)) throw lib.fail("preview_changed", "The student, message, or delivery state changed; preview and explicitly confirm any retry again.", 409);
    const plan = {...result.plan, students:result.plan.students.map(s => s.row === result.student.row ? {...result.student, state:'ready'} : s)};
    return await sendResultEmails({ ...result.scope, rows:[result.student.row], sendFailedRows:[result.student.row], limit:1 }, user, plan, held);
  } finally { try { await held.release(); } catch (_) {} }
}

async function requireActiveLease(held, code, message) {
  let renewed = false;
  try { renewed = !!(held && await held.renew()); } catch (_) { /* fail closed */ }
  if (!renewed) {
    const error = lib.fail(code, message, 503);
    error.fatal = true; // do not continue writing status or history under a lost lease
    throw error;
  }
}

async function sendResultEmails(body, user, checkedPlan, held) {
  const plan = checkedPlan || await mailPlan(body);
  const from = plan.from;
  if (!from.email) throw lib.fail("gmail_not_configured", "E-mail is not connected (GOOGLE_SENDER_EMAIL is missing).", 503);
  const todo = mailTodo(plan);
  const batch = todo.slice(0, RUN_LIMIT(body.limit, MAIL_RUN));
  const remaining = todo.length - batch.length;
  if (!batch.length) {
    return { sent: 0, failed: 0, processed: 0, blocked: plan.blocked, remaining, done: remaining === 0, from, results: [], logged: 0 };
  }
  const historyId = await beginRunHistory("result email chunk", body, {
    total: plan.total, ready: plan.ready, held: plan.held, blocked: plan.blocked,
    alreadySent: plan.sent, selected: batch.length, remaining,
    skipped: plan.students.filter(s => s.state === "blocked" || s.state === "held").map(s => ({ row: s.row, name: s.fullName || "", reason: s.reason || s.state }))
  }, user);
  /* the rows as they are now: a claim that never got its final word is put back */
  const prior = new Map(plan.tab.rows.map(r => [r.row, lib.text(r.emailStatus)]));
  const claimedAt = nowText();
  if (!lib.cellRange(intake.INTAKE_TAB, plan.tab.columns, batch[0].row, "emailStatus")) throw lib.fail("email_claim_missing", "Email status column is missing; no email was sent.", 409);
  await writeCells({
    raw: batch.map(s => intakeCells(plan.tab.columns, s.row, { emailStatus: "SENDING " + claimedAt })).flat(),
    typed: []
  }, intake.INTAKE_TAB);
  // A write response alone does not prove that the claim still belongs to the
  // same student. Re-read every claim and its message inputs before Gmail.
  const claimed = await readIntakeTab();
  const inputKeys = ["sourceEmail", "program", "batch", "fullName", "firstName", "middleName", "lastName", "result", "grade", "examDate", "certNumber"];
  const safe = batch.every(s => {
    const before = plan.tab.rows.find(row => row.row === s.row);
    const now = claimed.rows.filter(row => row.row === s.row);
    return before && now.length === 1 && lib.text(now[0].emailStatus) === "SENDING " + claimedAt &&
      inputKeys.every(key => lib.text(now[0][key]) === lib.text(before[key]));
  });
  if (!safe) {
    await finishRunHistory(historyId, { sent:0, attempted:0, state:"claim verification failed; review statuses before retry", uncertain:true });
    throw lib.fail("email_claim_uncertain", "The in-progress marker or student details could not be verified. No emails were sent; review every claimed row before retrying.", 409);
  }

  const results = [];
  const finals = new Map();
  const ledger = [];
  let sent = 0;
  let failed = 0;
  let fatal = null;
  let lastError = "";
  for (const s of batch) {
    // An expired/taken-over lease must not lead to another Gmail request.
    // Leave all claims and the unfinished history for manual reconciliation:
    // an earlier message in this chunk may already have been delivered.
    await requireActiveLease(held, "delivery_lease_lost", "The delivery lock was lost. Stop and review all claimed rows and the sender before any retry; earlier messages may have been sent.");
    const at = nowText();
    let status = "SENT";
    let error = "";
    try {
      /* The result e-mails belong to this module, so they go out through the
         Blogger client - not the shared one Student Concerns uses. */
      await google.gmailSend(base64url(resultMime({
        from: from.email, fromName: from.name, to: s.email, subject: s.subject, text: s.body, replyTo: from.replyTo
      })), google.bloggerClient());
      sent++;
    } catch (e) {
      error = mailErrorText(e);
      status = "ERROR: " + error.slice(0, 80);
      failed++;
      fatal = mailFatal(e);
      lastError = error;
    }
    finals.set(s.row, { emailStatus: status, emailAt: at });
    results.push({ row: s.row, fullName: s.fullName, email: s.email, result: s.result, status, at, error });
    ledger.push([at, s.email, s.program || "", s.result, s.subject || "", status, error ? error.slice(0, 200) : ""]);
    if (fatal) break;
  }
  /* every claim is closed, also when Google refused everything half way; a
     row that was never reached gets its old status back */
  const close = [];
  for (const s of batch) {
    close.push(...intakeCells(plan.tab.columns, s.row, finals.get(s.row) || { emailStatus: prior.get(s.row) || "" }));
  }
  let finalStatusSaved = true;
  try { await writeCells({ raw: close, typed: [] }, intake.INTAKE_TAB); }
  catch (_) { finalStatusSaved = false; /* claims stay: check the sender before retrying */ }

  /* the delivery log: one write for the whole batch */
  let logged = 0;
  try {
    await ensureMailLogTab();
    const first = await nextRowOf(MAIL_LOG);
    await growGrid(MAIL_LOG, first + ledger.length - 1);
    await writeCells({
      raw: [{ range: emailRange(MAIL_LOG, `A${first}:${lib.colLetter(MAIL_LOG_HEADERS.length - 1)}${first + ledger.length - 1}`), values: ledger }],
      typed: []
    }, MAIL_LOG);
    logged = ledger.length;
  } catch (_) { /* the rows themselves are what matter */ }

  await finishRunHistory(historyId, { sent, failed, attempted: results.length, blocked: plan.blocked, held: plan.held, remaining, finalStatusSaved, fatal: fatal ? lastError : "" });
  if (fatal) throw lib.fail(fatal.code, `${sent} e-mail(s) sent. Google then refused: ${lastError}`, fatal.status);
  await appendLog(user, "RESULT EMAILS", `${sent} sent, ${failed} failed`);
  return { sent, failed, processed: batch.length, blocked: plan.blocked, remaining, done: remaining === 0, from, results, logged };
}

/* ---------- phase 3: Blogger ---------- */

/* What a page says before the results are known. It is not a placeholder to be
   filled by hand: step 3 writes the certificate number here, and the password
   the moment the membership number gives one. A page that says this is a page
   that exists and is waiting, which is exactly the point of making it early. */
const MEMBERSHIP_PLACEHOLDER = "FOR UPDATE";

const pageStatusLabel = (status) => (/^LIVE$/i.test(String(status || "")) ? "Published" : "Draft");

/* The dates of a batch: the BLOG DATES row, else what SETTINGS says. */
function datesFor(dateRow, settings) {
  if (dateRow) {
    const since = lib.formatDate(dateRow.since);
    const until = lib.formatDate(dateRow.validUntil) || lib.formatDate(lib.addYears(dateRow.since, 2));
    if (since) return { since, until, from: "BLOG DATES", batch: lib.text(dateRow.batch) };
  }
  const since = lib.formatDate(settings.MEMBERSHIP_START);
  const until = lib.formatDate(settings.MEMBERSHIP_END) || lib.formatDate(lib.addYears(settings.MEMBERSHIP_START, 2));
  return { since, until, from: "SETTINGS", batch: "" };
}

/* The page a student already has: the one the tab names, then FOR BLOGGER by
   e-mail and program, then BLOG UPDATES, then the same title. */
function findExistingPage(row, title, wb) {
  const gone = (status) => /^deleted$/i.test(lib.text(status));
  if (row.pageId && !gone(row.pageStatus)) return { pageId: String(row.pageId), from: "the tab", page: null };
  const email = lib.normEmail(row.sourceEmail);
  const program = lib.normProgram(row.program);
  const pages = wb.pages.rows.filter(p => p.pageId && !gone(p.pageStatus));
  const byEmail = pages.filter(p => email && lib.normEmail(p.email) === email && lib.normProgram(p.program) === program);
  if (byEmail.length === 1) return { pageId: String(byEmail[0].pageId), from: "FOR BLOGGER (e-mail)", page: byEmail[0] };
  if (byEmail.length > 1) return { pageId: "", from: "", page: null, ambiguous: byEmail.map(p => String(p.pageId)) };
  const inUpdates = wb.updates.rows.filter(u => u.pageId && email && lib.normEmail(u.email) === email &&
    lib.normProgram(u.program) === program && !gone(u.pageStatus));
  if (inUpdates.length === 1) return { pageId: String(inUpdates[0].pageId), from: "BLOG UPDATES (e-mail)", page: null };
  const byTitle = pages.filter(p => lib.normName(p.title) === lib.normName(title));
  if (byTitle.length === 1) return { pageId: String(byTitle[0].pageId), from: "FOR BLOGGER (title)", page: byTitle[0] };
  /* A page made before the middle initial was printed once carries it twice
     ("KHATRISSE JOY U. U. ABO, CBLP"). Its student is this one, and only one
     page may exist: a second page for the same certificate is worse than an
     old name, which the run corrects on the page itself. */
  const sameButInitial = (value) => lib.normName(lib.text(value).replace(/(\b\p{L})\.\s+\1\./gu, "$1."));
  const wanted = lib.normName(title);
  const twin = pages.filter(p => sameButInitial(p.title) === wanted);
  if (twin.length === 1) return { pageId: String(twin[0].pageId), from: "FOR BLOGGER (title, made before the fix)", page: twin[0] };
  return { pageId: "", from: "", page: null };
}

/* The content of the template page of the blog, when one is configured. */
async function templateContent() {
  const id = env("BLOGGER_TEMPLATE_PAGE_ID", "");
  if (!id) return { content: "", note: "" };
  try { return { content: String((await getPage(id)).content || ""), note: "" }; }
  catch (e) {
    if (e && e.fatal) throw e;
    return { content: "", note: "the template page could not be read; the built-in template is used" };
  }
}

/* What an existing page gets from the tab: the picture of the list, the
   name, the program, the grade and the dates of the batch. The membership
   number and the password are left as they are: they come from the
   membership application, not from the list. */
function updateContent(content, row, item, picture, opts) {
  const options = opts || {};
  const notes = [];
  const fields = [];
  let out = String(content || "");
  const photo = picture || wantedPhoto(row);
  /* What step 3 fills in once the results are known: the certificate number,
     the grade and the password. A row without a result still reports what it
     holds; only a page whose result exists gets a number. */
  /* The same password the preview and the check compare against: the Del-rule
     password of the number, or the one the row keeps. It used to be read from a
     column the tab does not have, so the run wrote the picture and the grade
     around a password that stayed wrong. */
  const password = pagePassword(row, item.update, options.settings);
  const details = lib.replaceDetails(out, {
    photo: photo.url,
    finalGrade: lib.formatGrade(row.grade),
    membershipNo: lib.text(row.certNumber),
    password: lib.text(item.password)
  }, { logoUrl: logoUrl() });
  out = details.content;
  fields.push(...details.fields);
  notes.push(...details.notes);
  if (photo.note) notes.push(photo.note);
  for (const [label, value, name] of [["NAME", row.displayName, "name"], ["CERTIFICATION PROGRAM", item.programName, "certification program"]]) {
    if (!lib.text(value)) continue;
    const set = lib.setCell(out, label, value);
    out = set.content;
    if (set.changed) fields.push(name);
    else if (!set.found) notes.push(`no ${label} on the page`);
  }
  const dates = lib.replaceDates(out, item.since, item.until);
  out = dates.content;
  fields.push(...dates.fields);
  notes.push(...dates.notes);
  return { content: out, fields, notes, changed: out !== String(content || "") };
}

/* Check the actual blog, including drafts, not just the workbook's page cache.
   A failed or incomplete listing must never be treated as proof of absence. */
async function livePageTitles() {
  const byTitle = new Map();
  const tokens = new Set();
  let token = "";
  do {
    if (tokens.has(token) || tokens.size >= 100) throw lib.fail("pages_incomplete", "The Blogger page list could not be fully checked; no pages were changed.", 503);
    tokens.add(token);
    const query = "?maxResults=500&status=LIVE&status=DRAFT&fields=" + encodeURIComponent(PAGE_FIELDS) + (token ? "&pageToken=" + encodeURIComponent(token) : "");
    const result = await bloggerCall("/pages" + query);
    if (!result || !Array.isArray(result.items) && (result.items !== undefined || result.kind !== 'blogger#pageList' || token || result.nextPageToken)) throw lib.fail('pages_incomplete', 'The Blogger page list could not be fully checked; no pages were changed.', 503);
    for (const page of (result.items || [])) {
      const key = lib.normName(page && page.title);
      if (!key || !page.id) throw lib.fail('pages_incomplete', 'The Blogger page list omitted a page title or ID; no pages were changed.', 503);
      if (!byTitle.has(key)) byTitle.set(key, []);
      byTitle.get(key).push(page);
    }
    token = result.nextPageToken || "";
  } while (token);
  return byTitle;
}

/* The workbook's explicit NO answers the Facebook-sharing question, not the
   separate Blogger update. A missing/unknown response and an explicit do-not-
   post remark still require review. This exception applies only to updates. */
function phase3PrivacyHold(row) {
  const facebookNo = /^(no|n|false|0|hindi|no po|hindi po)$/i.test(lib.text(row.consent).trim());
  return (row.warnings || []).find(w => w.code === "dont_post" || (w.code === "no_consent" && !facebookNo));
}

/* What phase 3 would do with every student of the tab. */
async function bloggerPlan(body) {
  const [tab, wb, view] = await Promise.all([readIntakeTab(), loadWorkbook(), emailView()]);
  const settings = wb.settings;
  const template = await templateContent();
  const publish = body.publish === true;
  const actualTitles = (body.prepare === true || body.safePhase3 === true) ? await livePageTitles() : null;
  const qrInventories = new Map();
  const inventoryFor = row => {
    const key = qrFolderName(row.program, row.batch);
    if (!qrInventories.has(key)) qrInventories.set(key, existingQrInventory(settings, row));
    return qrInventories.get(key);
  };
  // Keep rejecting this legacy flag; Phase 3 never uses a 2x2 as a poster.
  if (body.savedPhotoOverride === true) throw lib.fail("poster_required", "Saved 2x2 override is disabled: an accessible poster is required.", 400);
  const items = [];
  // Different roster rows can produce the same Blogger title, even across
  // batches. A single title-list snapshot cannot protect against creating two
  // pages for those rows in the same run, so hold every affected draft.
  const draftTitles = new Map();
  if (body.prepare === true || body.safePhase3 === true) {
    for (const row of tab.rows) {
      if (!lib.text(row.displayName) || !lib.text(row.program)) continue;
      const key = lib.normName(intake.titleNameOf(row));
      if (key) draftTitles.set(key, (draftTitles.get(key) || 0) + 1);
    }
  }
  for (const row of scopeRows(tab.rows, body)) {
    const result = intake.resultOf(row, intake.PASSING_GRADE);
    const base = { ...studentBase(row), result, grade: row.grade };
    const item = { ...base, action: "skip", pageId: "", title: "", url: "", status: "", fields: [], notes: [],
      issues: body.safePhase3 && result === "FAILED" ? ["failed_result"] : [], student: row };
    items.push(item);
    if (body.safePhase3 && result === "PASSED") {
      const savedQr = /^SAVED$/i.test(lib.text(row.qrStatus)) && lib.text(row.qrUrl);
      if (!savedQr) {
        item.issues.push("missing_qr");
        if (/^(REVIEW|ERROR)\b/i.test(lib.text(row.qrStatus))) {
          item.issues.push("qr_review");
          item.notes.push("a previous QR operation needs review; existing references are preserved");
        } else {
          item.qrNeedsGeneration = true;
          item.notes.push("QR is missing; it will be generated only after the page is verified");
        }
      } else if (lib.text(row.liveUrl) && !lib.text(row.qrPageUrl)) {
        item.issues.push('missing_qr'); item.qrNeedsGeneration = true;
        item.notes.push('the saved QR target is blank; the existing QR will be checked against the authenticated page before any change');
      }
      if (lib.text(row.liveUrl) && lib.text(row.qrPageUrl) && lib.text(row.qrPageUrl) !== lib.text(row.liveUrl)) {
        item.issues.push('qr_mismatch'); item.qrNeedsGeneration = false;
        item.notes.push('saved QR target differs from the recorded page URL; inspect before changing any QR');
      }
    }
    // These checks are independent of page matching and privacy holds. Keep
    // all observable issues visible even when a later safety check stops the
    // write plan early; do not interpret an absent issue as verification.
    if (body.safePhase3 && (!result || (result === "PASSED" &&
        (!lib.formatGrade(row.grade) || !lib.text(row.certNumber) || /^FOR UPDATE$/i.test(lib.text(row.certNumber)))))) {
      item.issues.push("missing_details");
      if (result === "PASSED") {
        const missingBasics = [];
        if (!lib.formatGrade(row.grade)) missingBasics.push("valid grade");
        if (!lib.text(row.certNumber) || /^FOR UPDATE$/i.test(lib.text(row.certNumber))) missingBasics.push("certificate number");
        item.notes.push("incomplete saved details: " + missingBasics.join(", "));
      }
    }
    /* "prepare" makes the page before the exam has a result: a draft, with
       FOR UPDATE where the number and the grade will go. The rest of the
       step, once the results are in, fills those in and publishes. It is the
       only way a batch of 300 pages is made before the result is known,
       because Blogger's creation quota is not something a deadline waits for. */
    const preparing = body.prepare === true;
    if (!result && !preparing) { item.notes.push("no result yet: upload the results first"); continue; }
    const privacyHold = (body.safePhase3 || preparing) ? phase3PrivacyHold(row) : (row.warnings || []).find(w => w.code === "no_consent" || w.code === "dont_post");
    if (privacyHold) { if (body.safePhase3) item.issues.push("privacy_hold"); item.notes.push(`${privacyHold.text}; no public page is made or updated`); continue; }
    if (body.safePhase3 && /^(REVIEW|CREATING)\b/i.test(lib.text(row.pageStatus))) {
      item.issues.push("interrupted");
      item.notes.push("a previous write is uncertain; review the Blogger page and clear the review status before retrying"); continue;
    }
    if (body.safePhase3 && /^DELETED$/i.test(lib.text(row.pageStatus))) {
      item.issues.push('page_match', 'missing_page'); item.notes.push('the saved page is marked Deleted; inspect before recreating it'); continue;
    }
    if (!row.program) { if (body.safePhase3) item.issues.push("missing_details"); item.notes.push("no program"); continue; }
    if (!row.displayName) { if (body.safePhase3) item.issues.push("missing_details"); item.notes.push("no name"); continue; }
    /* The title is worked out from the name every time, never taken from the
       cell of the tab: that cell is written once and then goes stale. The
       tab of one batch still says "KHATRISSE JOY U. U. ABO, CBLP" and the
       page it made is at .../khatrisse-joy-u-u-abo-cblp.html, long after the
       doubled initial was fixed. Reading the name again is what heals the
       name on the page; the address of the page stays where it is (it is
       printed on a QR), so the title and the address are two questions. */
    const matchingUpdates = wb.updates.rows.filter(u => lib.normEmail(u.email) === lib.normEmail(row.sourceEmail) &&
      lib.normProgram(u.program) === lib.normProgram(row.program));
    if (body.safePhase3 && matchingUpdates.length > 1) { item.issues.push("page_match"); item.notes.push("more than one BLOG UPDATES record matches this student and program; review before updating"); continue; }
    item.update = matchingUpdates[0] || null;
    item.password = pagePassword(row, item.update, settings);
    const title = intake.titleNameOf(row);
    item.title = title;
    item.url = intake.pageUrl(settings.BLOG_URL || "", title);
    if (template.note) item.notes.push(template.note);
    if (!row.posterUrl) item.notes.push("no poster");
    else if (!intake.driveFileId(row.posterUrl)) item.notes.push("the poster link is not a Google Drive link");
    if (!row.photoFileId) item.notes.push("no 2x2 picture");
    const program = view.programs.find(p => lib.normProgram(p.program) === lib.normProgram(row.program));
    item.programName = program ? program.programName : "";
    if (!program) item.notes.push(`${row.program} is not in the e-mail programs; the program name of the template is kept`);
    const dateRow = lib.dateRowFor(row.program, row.batch, wb.dates.rows);
    const dates = datesFor(dateRow, settings);
    item.since = dates.since;
    item.until = dates.until;
    if (dates.from === "SETTINGS") item.notes.push("no row for this batch in BLOG DATES; the dates of SETTINGS are used");
    else if (!lib.sameBatch(row.batch, dates.batch) && lib.batchNumber(row.batch)) item.notes.push(`the dates of the BLOG DATES row "${dates.batch}" are used`);
    let found = findExistingPage(row, title, wb);
    item.pageId = found.pageId || '';
    item.foundFrom = found.from || '';
    if (actualTitles) {
      const candidates = new Map();
      for (const page of (actualTitles.get(lib.normName(title)) || [])) candidates.set(String(page.id), page);
      for (const page of Array.from(actualTitles.values()).flat()) if (page && pageTitleMatches(page.title, row, row.program)) candidates.set(String(page.id), page);
      const actual = Array.from(candidates.values());
      if (actual.length > 1) { if (body.safePhase3) item.issues.push("page_match"); item.notes.push("more than one Blogger page has this student and program title; review duplicates"); continue; }
      if (actual.length === 1) {
        if (body.prepare === true) { item.notes.push("the page already exists on Blogger"); continue; }
        const id = String(actual[0].id);
        const linked = [...wb.pages.rows, ...wb.updates.rows].filter(p => String(p.pageId || "") === id);
        const conflicts = linked.some(p => (lib.text(p.email) && lib.normEmail(p.email) !== lib.normEmail(row.sourceEmail)) ||
          (lib.text(p.program) && lib.normProgram(p.program) !== lib.normProgram(row.program)));
        const verified = String(row.pageId || "") === id || linked.some(p =>
          lib.normEmail(p.email) === lib.normEmail(row.sourceEmail) && lib.normProgram(p.program) === lib.normProgram(row.program));
        if (conflicts || !verified) {
          if (body.safePhase3 && !conflicts && !row.pageId && !row.liveUrl && exactPageId(id)) {
            try {
              const discovered = await getPage(id);
              const issues = generationPageIssues(discovered, row, item.programName, true, true);
              if (issues.length) { item.issues.push("page_match", "missing_page"); item.notes.push("matching Blogger title exists but authenticated identity could not be verified: " + issues.join('; ')); continue; }
              found = {pageId:id, from:'authenticated Blogger title and student/program content', page:discovered};
            } catch (e) { if (e && e.fatal) throw e; item.issues.push('page_match', 'missing_page'); item.notes.push('matching Blogger title exists but could not be read; review before updating'); continue; }
          } else {
            if (body.safePhase3) { item.issues.push("page_match"); if (!lib.text(row.pageId)) item.issues.push("missing_page"); }
            item.notes.push("matching Blogger title exists, but its student/program link is missing or conflicts; review before updating"); continue;
          }
        } else found = { pageId: id, from: "Blogger title and student/program link", page: actual[0] };
      }
    }
    if (found.ambiguous) { if (body.safePhase3) item.issues.push("page_match"); item.notes.push("more than one page has this e-mail and program"); continue; }
    item.pageId = found.pageId;
    item.foundFrom = found.from;
    if (preparing) {
      /* A row that says a page was being made, or that its making is in doubt,
         is not made again by a machine. The owner's script stops on those too:
         a second page of the same student is worse than a page that waits. */
      if (/^CREATING\b/i.test(lib.text(row.pageStatus)) || /^REVIEW\b/i.test(lib.text(row.pageStatus))) {
        item.notes.push("this row says a page may already exist: look at the blog, then clear the remark");
        continue;
      }
      /* A page that is already there is left alone, whatever its status: the
         next step of this phase brings it up to date. Only the ones that are
         missing are made, so a run that stops halfway continues where it
         stopped. */
      if (found.pageId) { item.notes.push("the page is already there"); continue; }
      if (result === "FAILED") { item.notes.push("failed; no page is made for a failed student"); continue; }
      if ((draftTitles.get(lib.normName(title)) || 0) > 1) {
        item.notes.push("more than one roster row has this student and program title; review before creating a page");
        continue;
      }
      item.action = "create";
      item.status = "Draft";
      item.publish = false;
      continue;
    }
    if (result === "FAILED") {
      // Deletion is exclusively handled by the separately confirmed,
      // verified failed-page workflow, including for legacy prepare requests.
      item.notes.push(found.pageId ? "failed; the page is kept (use failed-page review for deletion)" : "failed");
      continue;
    }
    if (body.safePhase3) {
      const missing = [];
      if (result !== "PASSED") missing.push("saved PASSED result");
      if (!lib.formatGrade(row.grade)) missing.push("valid grade");
      if (!lib.text(row.certNumber) || /^FOR UPDATE$/i.test(lib.text(row.certNumber))) missing.push("certificate number");
      if (!item.since || !item.until) missing.push("membership dates");
      if (missing.length && !item.issues.includes("missing_details")) item.issues.push("missing_details");
      if (!found.pageId) {
        item.issues.push("missing_page");
        if (row.liveUrl) { item.issues.push('page_match'); missing.push('verifiable page for the recorded URL; inspect before creating another'); }
        if ((draftTitles.get(lib.normName(title)) || 0) > 1) { item.issues.push('page_match'); missing.push('unique roster identity; multiple rows share this student and program title'); }
        if (item.issues.includes('qr_review')) missing.push('QR review resolution before creating a page');
        if (!missing.length) item.notes.push('no matching Blogger page was found in the complete listing; a new page and QR can be created after confirmation');
      }
      if (missing.length) { item.notes.push("not updated: missing " + missing.join(", ")); continue; }
    }
    item.action = found.pageId ? "update" : "create";
    if (body.safePhase3 && item.action === 'create') item.fields = ['page', 'QR'];
    item.status = found.pageId ? "" : (publish ? "Published" : "Draft");
    /* A page the phase prepared is a draft that only waits for its number, and
       the run that brings the number is also the run that puts it live. A page
       with a result and no number yet is not published over a guess. */
    item.publish = publish;
  }
  /* The picture every page would get: the poster when it can be opened */
  await runPages(items, async (item) => {
    item.picture = await pagePicture(item.student, null);
    item.pictureFrom = item.picture.from;
    if (body.safePhase3 && item.result === "PASSED" && item.pictureFrom !== "poster") {
      item.posterMissing = true;
      item.issues.push("no_poster");
      // A missing poster blocks page content changes and creation, but a
      // verified current page can still get its missing QR without a PUT.
      if (item.action !== 'update') item.action = 'skip';
      item.notes.push(lib.text(item.student.posterUrl)
        ? 'poster link cannot be opened in Google Drive; page content will not be updated'
        : 'no poster found in the provided Google Drive link; page content will not be updated');
    }
    if (body.safePhase3 && item.action === 'create' && item.pictureFrom === 'poster') {
      const made = lib.newPageContent({photo:item.picture.url, name:item.student.displayName, programName:item.programName, membershipNo:item.student.certNumber, finalGrade:lib.formatGrade(item.student.grade), password:item.password, since:item.since, until:item.until}, {logoUrl:logoUrl(), template:template.content});
      const fields = lib.readPageFields(made.content);
      if (!item.programName || fields.name !== item.student.displayName || fields.program !== item.programName || fields.membershipNo !== item.student.certNumber || fields.finalGrade !== lib.formatGrade(item.student.grade) || fields.password !== item.password || fields.since !== item.since || fields.validUntil !== item.until || fields.dateOfMembership !== item.since || intake.driveFileId(fields.photo) !== intake.driveFileId(item.student.posterUrl)) {
        item.action = 'skip'; item.issues.push('missing_details'); item.notes.push('page template could not supply all required fields; no page will be created');
      } else item.nextContent = made.content;
    }
  });
  if (body.safePhase3) {
    for (const item of items) {
      if (item.action === "update" && !item.picture) {
        item.action = "skip";
        item.issues.push("no_poster");
        item.notes.push("poster could not be checked; not updated");
      }
    }
  }
  /* What would change on the pages that are already there */
  const updates = items.filter(i => i.action === "update");
  const pages = await runPages(updates, async (item) => {
    try { return await getPage(item.pageId); }
    catch (e) { if (e && e.fatal) throw e; return { error: e }; }
  });
  await runPages(updates, async (item, index) => {
    const page = pages[index];
    if (!page || page.error) {
      const status = page && page.error && page.error.status;
      if (body.safePhase3) { item.action = "skip"; item.issues.push("page_read_failed"); item.notes.push("Blogger page could not be read; check it before updating"); return; }
      if (status === 404) {
        item.action = "create";
        item.pageId = "";
        item.status = publish ? "Published" : "Draft";
        item.notes.push("the page the tab names is no longer on the blog; a new page is made");
      } else item.notes.push("the page could not be read: " + shortError(page && page.error));
      return;
    }
    if (body.safePhase3 && lib.normName(page.title) !== lib.normName(item.title) && !pageTitleMatches(page.title, item.student, item.student.program)) {
      item.action = "skip";
      item.issues.push("page_match");
      item.notes.push("Blogger title does not match this student and program: " + lib.text(page.title));
      return;
    }
    const existing = body.safePhase3 ? lib.readPageFields(page.content) : null;
    if (body.safePhase3) {
      if (lib.text(existing.program) && item.programName && lib.normName(existing.program) !== lib.normName(item.programName)) {
        item.action = "skip";
        item.issues.push("page_match");
        item.notes.push("the page content names a different certification program; verify identity before updating");
        return;
      }
      if (lib.text(existing.name) && !pageNameMatches(existing.name, item.student)) {
        item.action = 'skip'; item.issues.push('page_match'); item.notes.push('the page content names a different student; verify identity before updating'); return;
      }
    }
    item.page = page;
    item.url = lib.text(page.url) || item.url;
    item.status = pageStatusLabel(page.status);
    if (body.safePhase3 && item.student.liveUrl && lib.text(page.url) && item.student.liveUrl !== lib.text(page.url)) {
      item.action = 'skip'; item.issues.push('page_match'); item.notes.push('the authenticated page URL differs from the saved page URL; inspect before updating or changing any QR'); return;
    }
    const comparisonPicture = item.posterMissing && existing && existing.photo ? { ...item.picture, url:existing.photo, from:'', note:'' } : item.picture;
    const next = updateContent(page.content, item.student, item, comparisonPicture, { settings });
    item.fields = next.fields;
    item.notes.push(...next.notes);
    const after = body.safePhase3 ? lib.readPageFields(next.content) : null;
    const notWritable = after && [
      ["picture", item.posterMissing ? !!existing.photo : intake.driveFileId(after.photo) === intake.driveFileId(item.student.posterUrl)],
      ["name", after.name === lib.text(item.student.displayName)],
      ["program", !!lib.text(item.programName) && after.program === lib.text(item.programName)],
      ["grade", after.finalGrade === lib.formatGrade(item.student.grade)],
      ["certificate number", after.membershipNo === lib.text(item.student.certNumber)],
      ["password", !item.password || after.password === item.password],
      ["since", after.since === item.since],
      ["valid until", after.validUntil === item.until],
      ["membership date", after.dateOfMembership === item.since]
    ].filter(pair => !pair[1]).map(pair => pair[0]);
    if (body.safePhase3 && notWritable.length) {
      item.action = 'skip';
      item.issues.push('missing_details');
      item.notes.push('not updated: page fields cannot be verified: ' + notWritable.join(', '));
      return;
    }
    if (body.safePhase3 && item.posterMissing && (next.changed || lib.text(page.title) !== item.title || (item.publish && !/^LIVE$/i.test(String(page.status || ''))))) {
      item.action = 'skip'; item.notes.push('page content needs an accessible poster; not updated'); return;
    }
    const current = !next.changed && lib.text(page.title) === item.title && !(item.publish && !/^LIVE$/i.test(String(page.status || '')));
    if (body.safePhase3 && current && (item.issues.includes('qr_review') || item.issues.includes('qr_mismatch'))) {
      item.action = 'skip'; item.issues.push('already_current'); item.notes.push('already up to date; no Blogger write needed'); return;
    }
    const savedQr = /^SAVED$/i.test(lib.text(item.student.qrStatus)) && lib.text(item.student.qrUrl);
    if (body.safePhase3 && !item.issues.includes('qr_review') && !item.issues.includes('qr_mismatch') &&
        (item.qrNeedsGeneration || savedQr)) {
      if (!lib.text(page.url) || !/^(LIVE|DRAFT)$/i.test(lib.text(page.status))) {
        if (item.qrNeedsGeneration) { item.issues.push('page_match'); item.action = 'skip'; item.notes.push('Blogger did not verify the page URL and status; no QR will be generated'); return; }
        item.issues.push('qr_review'); item.notes.push('the saved QR cannot be checked because Blogger did not verify the page URL and status');
      } else {
        const inventory = await inventoryFor(item.student);
        const qr = await existingQrFor(item.student, page.url, inventory, {qrFileId:item.student.qrFileId || intake.driveFileId(item.student.qrUrl)});
        item.qrCheck = qr;
        if (qr.state === 'missing' && savedQr && !item.qrNeedsGeneration) {
          item.qrNeedsGeneration = true; item.issues.push('missing_qr'); item.notes.push('the saved QR reference is absent from Drive; a new QR will be verified or generated');
        }
        if (qr.state === 'matched' && savedQr && qr.fileId !== (item.student.qrFileId || intake.driveFileId(item.student.qrUrl))) {
          item.qrNeedsGeneration = true; if (!item.issues.includes('missing_qr')) item.issues.push('missing_qr');
          item.notes.push('the saved QR reference does not identify the verified matching image; the correct reference will be recorded');
        }
        if (qr.state === 'held') {
          item.issues.push('qr_review'); item.notes.push('QR held: ' + qr.reason);
          if (current) { item.action = 'skip'; item.notes.push('QR needs review; the current page was not changed'); }
        } else if (qr.state === 'matched') item.notes.push('a matching QR in Drive scans to the exact page URL; it will be preserved and recorded');
      }
    }
    if (body.safePhase3 && current && !item.qrNeedsGeneration) {
      item.action = 'skip'; item.issues.push('already_current'); item.notes.push('already up to date; no Blogger write needed'); return;
    }
    if (body.safePhase3 && item.qrNeedsGeneration && !item.issues.includes('qr_review') && !item.issues.includes('qr_mismatch')) {
      if (current) { item.qrOnly = true; item.fields = ['QR']; item.notes.push('page is already current; only the missing QR will be verified or generated'); }
      else item.notes.push('the missing QR will be verified or generated after the page update');
    }
  });
  if (body.safePhase3) await runPages(items.filter(item => item.action === 'create'), async item => {
    const inventory = await inventoryFor(item.student);
    item.qrCheck = {state:inventory.state === 'ambiguous' || inventory.state === 'unavailable' ? 'held' : 'planned', folder:inventory.folderName, folderId:inventory.folder && inventory.folder.id || '', reason:inventory.state === 'ambiguous' || inventory.state === 'unavailable' ? inventory.error : 'QR will be verified or generated after the new page and its actual URL are verified'};
    if (item.qrCheck.state === 'held') { item.action = 'skip'; item.issues.push('qr_review'); item.notes.push('QR folder could not be verified before page creation: ' + item.qrCheck.reason); }
  });
  const counts = { create: 0, update: 0, delete: 0, skip: 0 };
  for (const item of items) counts[item.action]++;
  return { tab, wb, settings, template: template.content, publish, items, counts };
}

/* Bind each confirmed write to the page and inputs actually previewed. */
function phase3QrFingerprint(qr) {
  if (!qr) return null;
  if (qr.state === 'matched') return {state:qr.state, fileId:qr.fileId, url:qr.url, target:qr.target};
  if (qr.state === 'held') return {state:qr.state, reason:qr.reason};
  return {state:qr.state, folder:qr.folder};
}
function phase3Fingerprint(item) {
  const row = item.student || {};
  return crypto.createHash("sha256").update(JSON.stringify({
    row: item.row, pageId: item.pageId, title: item.title, pageTitle: item.page && item.page.title,
    pageUrl: item.page && item.page.url, pageContent: item.page && item.page.content, pageStatus: item.page && item.page.status,
    result: item.result, email: lib.normEmail(row.sourceEmail), program: row.program, batch: row.batch, grade: row.grade,
    certNumber: row.certNumber, password: item.password, name: row.displayName,
    poster: row.posterUrl, since: item.since, until: item.until, programName: item.programName,
    picture: item.picture && item.picture.url, publish: !!item.publish, action:item.action, qrOnly:!!item.qrOnly,
    qrNeedsGeneration:!!item.qrNeedsGeneration, qrStatus:row.qrStatus, qrUrl:row.qrUrl, qrFileId:row.qrFileId, qrPageUrl:row.qrPageUrl, qrCheck:phase3QrFingerprint(item.qrCheck), nextContent:item.nextContent || ''
  })).digest("hex");
}

const bloggerItem = (item) => {
  const row = item.student || {};
  const out = { ...item, qrUrl:item.qrUrl || row.qrUrl || (item.qrCheck && item.qrCheck.url) || '', qrPageUrl:row.qrPageUrl || '', qrStatus:row.qrStatus || '', qrFileId:row.qrFileId || '' };
  delete out.student;
  delete out.page;
  delete out.picture;
  delete out.update;
  delete out.password;
  delete out.nextContent;
  return out;
};

/* The next free row of a tab (the header is row 1). */
async function nextRowOf(title) {
  const rows = await read(title, "A:A");
  return rows.length + 1;
}

async function safePhase3Qr(row, pageId, url, settings, tab, held, expected) {
  const marker = 'REVIEW - QR save in progress';
  const known = lib.text(row.qrFileId) || intake.driveFileId(row.qrUrl);
  if (!lib.cellRange(intake.INTAKE_TAB, tab.columns, row.row, 'qrStatus')) throw new Error('QR status column is missing; no QR save was attempted');
  await writeCells({raw:intakeCells(tab.columns, row.row, {qrStatus:marker}), typed:[]});
  const marked = (await readIntakeTab()).rows.find(r => r.row === row.row);
  if (!marked || marked.qrStatus !== marker || lib.normEmail(marked.sourceEmail) !== lib.normEmail(row.sourceEmail) ||
      lib.normProgram(marked.program) !== lib.normProgram(row.program) || !lib.sameBatch(marked.batch, row.batch) ||
      lib.text(marked.qrFileId) !== lib.text(row.qrFileId) || lib.text(marked.pageId) !== lib.text(pageId) || lib.text(marked.liveUrl) !== url) throw new Error('QR review marker or page identity could not be verified; no QR save was attempted');
  const page = await getPage(pageId), fields = lib.readPageFields(page.content);
  if (String(page.id || '') !== String(pageId) || lib.text(page.url) !== url || !/^(LIVE|DRAFT)$/i.test(lib.text(page.status)) ||
      expected && expected.title && lib.text(page.title) !== expected.title || !pageTitleMatches(page.title, row, row.program) ||
      !fields.name || !pageNameMatches(fields.name, row) || expected && expected.programName && lib.normName(fields.program) !== lib.normName(expected.programName) ||
      fields.membershipNo !== lib.text(row.certNumber)) throw new Error('The authenticated Blogger page identity and URL could not be verified; no QR save was attempted');
  const inventory = await existingQrInventory(settings, row);
  const qr = await existingQrFor(row, url, inventory, {qrFileId:known});
  if (qr.state === 'held') throw new Error(qr.reason || 'QR folder or file could not be verified');
  if (qr.state === 'matched') return {qrUrl:qr.url, qrFileId:qr.fileId, qrStatus:'SAVED', qrPageUrl:url, fileName:qr.fileName, changed:false};
  await requireActiveLease(held, 'blogger_lease_lost', 'The Blogger/QR write lock was lost; inspect before retrying.');
  const made = await saveQr({...row, qrFileId:''}, url, existingQrWriteState(settings, inventory));
  const file = await via('drive', 'get', `/drive/v3/files/${encodeURIComponent(made.qrFileId)}?fields=id,name,description,trashed,mimeType&supportsAllDrives=true`);
  const bytes = await google.driveDownload(made.qrFileId, google.bloggerClient());
  if (!file || String(file.id) !== made.qrFileId || file.trashed || lib.text(file.description) !== url || scanPng(bytes) !== url) throw new Error('Drive read-back did not verify the QR file and exact target');
  return {...made, qrPageUrl:url, changed:true};
}

async function bloggerRun(body, user) {
  if (body.confirm !== true) throw lib.fail("confirm_required", "Updating Blogger is confirmed with confirm: true.", 400);
  if (process.env.VERCEL && !supa.enabled()) throw lib.fail("blogger_lock_unavailable", "Shared Blogger write lock unavailable; nothing was changed.", 503);
  let held;
  try { held = await lease.acquire("blogger_page_writes", 600000); }
  catch (_) { throw lib.fail("blogger_lock_unavailable", "The Blogger write lock is unavailable; nothing was changed.", 503); }
  if (!held.ok) throw lib.fail("blogger_write_in_progress", "Another Blogger run is in progress. Wait for it to finish and preview again.", 409);
  try { return await bloggerRunLocked(body, user, held); }
  finally { try { await held.release(); } catch (_) { /* lease expires */ } }
}

async function bloggerRunLocked(body, user, held) {
  /* Preparing never publishes: the pages wait for the results, and publishing
     is a separate, confirmed step. A batch of 300 pages made a day early is
     the point; a batch published before the exam is a mistake. */
  if (body.prepare !== true && (!lib.text(body.program) || !lib.text(body.batch))) throw lib.fail("scope_required", "Choose a program and batch before updating Blogger.", 400);
  if (body.prepare !== true) await sequentialCohort(body, 3, { exact: true });
  if (body.pilot === true) {
    const rows = Array.isArray(body.rows) ? body.rows : [];
    const valid = rows.length >= 2 && rows.length <= 3 && rows.every(n => Number.isInteger(n) && n >= 2) && new Set(rows).size === rows.length;
    if (!valid || !body.approved || rows.some(n => !lib.text(body.approved[String(n)]))) {
      throw lib.fail("pilot_scope_required", "Choose 2 or 3 distinct previewed student rows for a pilot.", 400);
    }
  }
  const plan = await bloggerPlan(body.prepare === true ? { ...body, prepare: true, publish: false } : { ...body, safePhase3: true });
  const { tab, wb, settings } = plan;
  if (body.prepare !== true) {
    if (!body.approved || typeof body.approved !== "object" || Array.isArray(body.approved)) {
      throw lib.fail("preview_required", "Preview the selected program and batch before updating.", 400);
    }
    for (const item of plan.items) {
      if (item.action !== "skip" && body.approved[String(item.row)] !== phase3Fingerprint(item)) {
        item.action = "skip";
        item.notes.push("page or data changed since preview; preview again before updating");
      }
    }
    plan.counts = { create: 0, update: 0, delete: 0, skip: 0 };
    for (const item of plan.items) plan.counts[item.action]++;
  }
  const todo = plan.items.filter(i => i.action !== "skip");
  // A single Phase 3 page per request limits the impact of a timeout.
  const limit = body.prepare === true ? RUN_LIMIT(body.limit, BLOG_RUN) : 1;
  const batch = todo.slice(0, limit);
  const remaining = todo.length - batch.length;
  const historyId = await beginRunHistory(body.prepare === true ? "draft page chunk" : "Blogger update chunk", body, {
    counts: plan.counts, selected: batch.length, remaining,
    selectedPages: batch.map(i => ({ row: i.row, name: i.student && (i.student.fullName || i.student.displayName) || "", pageId: i.pageId, title: i.title })),
    skipped: plan.items.filter(i => i.action === "skip").map(i => ({ row: i.row, name: i.student && (i.student.fullName || i.student.displayName) || "", reason: (i.notes || []).join("; ") })),
    verifiedCurrent: body.prepare === true ? [] : plan.items.filter(i => i.action === "skip" && i.issues.includes("already_current") && !i.issues.some(issue => ["missing_qr","qr_review","qr_mismatch","no_poster","page_match","missing_details","interrupted","page_read_failed"].includes(issue)) && i.page && i.student && intake.resultOf(i.student,intake.PASSING_GRADE) === "PASSED").map(i => ({row:i.row,email:i.student.sourceEmail,pageId:i.pageId,url:i.page.url,fingerprint:phase3Fingerprint(i),issues:i.issues}))
  }, user);
  const state = { qr: null, posters: new Map(), shared: new Set() };
  const next = { pages: 0, updates: 0 };
  const results = [];
  const summary = { created: 0, updated: 0, unchanged: 0, deleted: 0, errors: 0 };
  for (const item of batch) {
    const row = item.student;
    const result = { ...studentBase(row), result: item.result, grade: row.grade, gradeScale: row.gradeScale,
      /* the names a file may be given, so the list says what to upload next */
      lookedFor: lib.missingKeys({
        firstName: row.firstName, middleName: row.middleName, lastName: row.lastName,
        fullName: row.fullName || row.displayName
      }), action: item.action, status: "", pageId: item.pageId, url: item.url, title: item.title,
      pictureFrom: item.pictureFrom || "", qrUrl: row.qrUrl || "", qrFileName: row.qrFileName || "", qrOnly:!!item.qrOnly,
      fields: [], notes: [...item.notes], error: "" };
    const cells = {};
    const raw = [];
    try {
      /* the picture is checked again, and opened to anyone with the link */
      const photo = item.action === 'delete' ? null : item.qrOnly ? item.picture : await pagePicture(row, state);
      if (body.prepare !== true && !item.qrOnly && ['update','create'].includes(item.action) && (!photo || photo.from !== "poster" || photo.note)) {
        result.pictureFrom = "";
        throw new Error("Poster cannot be verified or shared for the page; no update was made. " + ((photo && photo.note) || ""));
      }
      /* Which picture the page ends up with is the question this phase is
         really asked, so it is answered per student and kept: "poster" is the
         poster itself, "2x2" is the stand-in that says the poster is missing. */
      result.pictureFrom = (photo && photo.from) || "";
      /* The picture the page now shows, small: the answer to "did the picture
         change?" is a face on the screen, not a word in a column. */
      result.pictureUrl = smallPicture(photo && photo.url);
      if (!item.qrOnly && photo && photo.facts && photo.facts.posterStatus !== row.posterStatus) {
        cells.posterFileId = photo.facts.posterFileId;
        cells.posterFileName = photo.facts.posterFileName;
        cells.posterFolderId = photo.facts.posterFolderId;
        cells.posterStatus = photo.facts.posterStatus;
      }
      if (item.action === "create") {
        /* The cell says a page is being made before it is made. A run that is
           cut off (a deploy, a timeout, a closed laptop) leaves a row that says
           "Creating" instead of one that looks like a page which was never
           asked for; nobody makes it again by hand without looking. */
        if (PAGE_DELAY_MS > 0) await pause(PAGE_DELAY_MS);
        if (body.prepare !== true) {
          const currentTitles = await livePageTitles();
          if (Array.from(currentTitles.values()).flat().some(p => p && pageTitleMatches(p.title, row, row.program))) throw new Error('A matching Blogger page appeared after preview; inspect before creating anything');
          const inventory = await existingQrInventory(settings, row);
          if (inventory.state === 'ambiguous' || inventory.state === 'unavailable') throw new Error('QR folder could not be verified before page creation: ' + inventory.error);
        }
        await writeCells({ raw: intakeCells(tab.columns, row.row, { pageStatus: CREATE_MARK }), typed: [] });
        if (body.prepare !== true) {
          const marked = (await readIntakeTab()).rows.find(r => r.row === row.row);
          if (!marked || marked.pageStatus !== CREATE_MARK || lib.normEmail(marked.sourceEmail) !== lib.normEmail(row.sourceEmail) || lib.normProgram(marked.program) !== lib.normProgram(row.program) || !lib.sameBatch(marked.batch, row.batch) || marked.pageId || marked.liveUrl) throw new Error('Could not verify the creating marker and student identity; no Blogger creation was attempted');
        }
        const made = body.prepare !== true && item.nextContent ? {content:item.nextContent, notes:[]} : lib.newPageContent({
          photo: photo.url,
          name: row.displayName,
          programName: item.programName,
          /* The number the row already carries, when a result brought one.
             Otherwise the page says plainly that it waits: a number is never
             guessed, because a wrong membership number is printed on a card. */
          membershipNo: lib.text(row.certNumber) || MEMBERSHIP_PLACEHOLDER,
          finalGrade: lib.formatGrade(row.grade),
          /* The password the check will look for on this page once it exists:
             a page born with another password is "not updated" the moment it is
             made. No number, no password: the page keeps the batch password
             until the number arrives. */
          password: pagePassword(row, null, settings),
          since: item.since,
          until: item.until
        }, { logoUrl: logoUrl(), template: plan.template });
        result.notes.push(...made.notes);
        if (photo.note) result.notes.push(photo.note);
        /* A prepared run never publishes, even when the tick of the card is
           on: the draft is the whole point of it. Every other create follows
           the tick, and a page that first waited as a draft goes live only
           once its number is in the page. */
        const wanted = body.prepare === true ? false : (item.publish !== undefined ? item.publish === true : plan.publish);
        const waitsForNumber = /FOR UPDATE/i.test(String(made.content || ""));
        const live = wanted && !waitsForNumber;
        if (wanted && waitsForNumber) {
          /* The tick says publish, and the page has no number to show. It is
             made as a draft and the row says why, instead of going out with
             "FOR UPDATE" printed where a membership number belongs. */
          result.notes.push("not published: the page waits for its certificate number; the results of this batch carry none");
        }
        let page;
        await requireActiveLease(held, "blogger_lease_lost", "The Blogger write lock was lost. No page creation was attempted after the creating marker; review it before retrying.");
        try {
          page = await createPage({ title: item.title, content: made.content, status: live ? "LIVE" : "DRAFT" });
        } catch (e) {
          /* The page may exist. A retry would make a second one, and a second
             page of the same student is worse than a page that waits for a
             look: the row says so, and the next run of this phase sees the
             remark and leaves it for a person. */
          /* A refused request (a bad title, the quota) is a page that was not
             made: that is an answer, not a mystery. Only a call whose answer
             never arrived leaves a page that may exist. */
          const uncertain = !(e && e.fatal) && ![400, 401, 403, 429].includes(e && e.status);
          try {
            /* A refusal is the end of it: the row goes back to saying nothing
               about a page, so the next run tries it again. A doubt keeps the
               word that sends a person to look. */
            await writeCells({ raw: intakeCells(tab.columns, row.row, { pageStatus: uncertain ? REVIEW_MARK : "" }), typed: [] });
          } catch (_) { /* the remark is a courtesy, not the record */ }
          if (uncertain) e.needsReview = true;
          throw e;
        }
        const pageId = String((page && page.id) || "");
        if (!pageId) throw new Error("Blogger did not answer with a page id");
        if (body.prepare !== true && !exactPageId(pageId)) throw new Error('Blogger did not return an exact page ID; inspect before retrying');
        const url = lib.text(page.url);
        const status = pageStatusLabel(page.status || (live ? "LIVE" : "DRAFT"));
        result.pageId = pageId;
        result.url = url;
        result.status = 'CREATED';
        if (body.prepare === true) summary.created++;
        cells.titleName = item.title;
        cells.pageId = pageId;
        cells.pageStatus = status;
        cells.liveUrl = url;
        // Persist the page identity before QR/Drive work, but never claim the
        // QR target changed until the QR image was saved successfully.
        await writeCells({ raw: intakeCells(tab.columns, row.row, {
          titleName: item.title, pageId, pageStatus: status, liveUrl: url
        }), typed: [] });
        if (!url) {
          if (body.prepare !== true) await writeCells({raw:intakeCells(tab.columns, row.row, {pageStatus:'REVIEW - Blogger creation URL missing'}), typed:[]});
          throw new Error('Blogger did not return a page URL; the page ID was saved, but QR requires review');
        }
        if (body.prepare !== true) {
          let verified;
          try { verified = await getPage(pageId); }
          catch (e) { if (e && e.fatal) throw e; await writeCells({raw:intakeCells(tab.columns, row.row, {pageStatus:'REVIEW - Blogger creation read-back failed'}), typed:[]}); throw new Error('Blogger page creation could not be verified; inspect before retrying'); }
          const fields = lib.readPageFields(verified.content), expected = lib.readPageFields(made.content);
          if (String(verified.id || '') !== pageId || verified.title !== item.title || verified.url !== url || verified.status !== (live ? 'LIVE' : 'DRAFT') || fields.name !== expected.name || fields.program !== expected.program || fields.membershipNo !== expected.membershipNo || fields.finalGrade !== expected.finalGrade || fields.password !== expected.password || intake.driveFileId(fields.photo) !== intake.driveFileId(row.posterUrl) || fields.since !== expected.since || fields.validUntil !== expected.validUntil || fields.dateOfMembership !== expected.dateOfMembership) {
            await writeCells({raw:intakeCells(tab.columns, row.row, {pageStatus:'REVIEW - Blogger creation read-back failed'}), typed:[]});
            throw new Error('Blogger page creation read-back did not match; inspect before retrying');
          }
          summary.created++;
          if (live) summary.published = (summary.published || 0) + 1;
          result.published = live;
          try {
            const qrMade = await safePhase3Qr({...row,pageId,liveUrl:url}, pageId, url, settings, tab, held, {title:item.title, programName:item.programName});
            cells.qrUrl = qrMade.qrUrl; cells.qrFileId = qrMade.qrFileId; cells.qrStatus = qrMade.qrStatus; cells.qrPageUrl = url;
            result.qrUrl = qrMade.qrUrl; result.qrFileName = qrMade.fileName; result.qrVerified = true; result.qrCreated = !!qrMade.changed;
            if (qrMade.changed) summary.qr = (summary.qr || 0) + 1;
            result.notes.push(qrMade.changed ? 'the QR picture was made and scanned to the exact page URL' : 'an existing QR scans to the exact page URL; it was preserved');
          } catch (e) { if (e && e.fatal) throw e; cells.qrStatus = 'REVIEW - QR requires inspection'; result.qrError = shortSaid(e); summary.qrErrors = (summary.qrErrors || 0) + 1; result.notes.push('page verified; QR needs review: ' + shortSaid(e)); }
        } else if (!row.qrUrl || row.qrPageUrl !== url) {
          state.qr = state.qr || await qrState(settings, plan.tab.rows);
          const qrMade = await saveQr(row, url, state.qr);
          cells.qrUrl = qrMade.qrUrl;
          cells.qrFileId = qrMade.qrFileId;
          cells.qrStatus = qrMade.qrStatus;
          cells.qrPageUrl = url;
          result.qrUrl = qrMade.qrUrl;
          result.qrFileName = qrMade.fileName;
          result.notes.push(row.qrUrl ? "the QR picture was made again for the address of the page" : "the QR picture was made");
          if (qrMade.tookOver) result.notes.push("the picture already in the folder was written over");
        }
        if (!next.pages) next.pages = await nextRowOf(lib.TABS.pages);
        await growGrid(lib.TABS.pages, next.pages);
        raw.push(...cellsFor(lib.TABS.pages, wb.pages.columns, next.pages, {
          title: item.title, fullName: row.displayName, pageStatus: status, pageId, url,
          email: row.sourceEmail, program: row.program, result: item.result || ''
        }));
        next.pages++;
        const known = wb.updates.rows.find(u => lib.normEmail(u.email) === lib.normEmail(row.sourceEmail) && lib.normProgram(u.program) === lib.normProgram(row.program));
        const values = { pageId, pageStatus: status, status: "NEW PAGE", updatedAt: nowText() };
        if (known) raw.push(...cellsFor(lib.TABS.updates, wb.updates.columns, known.row, values));
        else {
          if (!next.updates) next.updates = await nextRowOf(lib.TABS.updates);
          await growGrid(lib.TABS.updates, next.updates);
          raw.push(...cellsFor(lib.TABS.updates, wb.updates.columns, next.updates, {
            email: row.sourceEmail, program: row.program, fullName: row.displayName, lastName: row.lastName,
            photo: photo.url, membershipNo: "", finalGrade: lib.formatGrade(row.grade), password: "", ...values
          }));
          next.updates++;
        }
      } else if (item.action === "update") {
        const page = item.page;
        const full = !!row.pageId;
        const nextContent = item.qrOnly ? {content:page.content, fields:[], notes:[], changed:false} : updateContent(page.content, row, item, photo, { settings });
        result.fields = item.qrOnly ? ['QR'] : nextContent.fields;
        result.notes.push(...nextContent.notes);
        const title = item.qrOnly ? lib.text(page.title) : full ? item.title : lib.text(page.title);
        /* Publishing is a separate decision, and it is the last thing a page
           of a batch needs: it is asked for by the tick in the card, and the
           confirm names it. A page is published only when its number is on it;
           a draft with FOR UPDATE stays a draft. */
        const goLive = item.publish === true && !/^LIVE$/i.test(String(page.status || ""));
        const stillWaiting = /FOR UPDATE/i.test(String(nextContent.content || ""));
        if ((nextContent.changed || title !== lib.text(page.title) || goLive) && !(goLive && stillWaiting)) {
          const current = await getPage(item.pageId);
          if (String(current.id || "") !== String(item.pageId) || current.title !== page.title || current.url !== page.url ||
              current.content !== page.content || current.status !== page.status) {
            throw new Error("Blogger page changed after the preview; preview again before updating");
          }
          await savePageBackup(page, user.email, "blogger_run");
          /* The marker survives a timeout or a failed workbook write. Never
             retry an uncertain Blogger PUT automatically. */
          await writeCells({ raw: intakeCells(tab.columns, row.row, { pageId: item.pageId, liveUrl: lib.text(page.url) || item.url, pageStatus: "REVIEW - Blogger update in progress" }), typed: [] });
          const marked = (await readIntakeTab()).rows.find(r => r.row === row.row);
          if (!marked || !/^REVIEW\b/i.test(lib.text(marked.pageStatus)) || String(marked.pageId || "") !== String(item.pageId) ||
              lib.normEmail(marked.sourceEmail) !== lib.normEmail(row.sourceEmail) || lib.normProgram(marked.program) !== lib.normProgram(row.program) ||
              !lib.sameBatch(marked.batch, row.batch)) {
            throw new Error("Could not verify the pre-update review marker and student identity; no Blogger update was attempted");
          }
          const payload = { title, content: nextContent.content };
          if (goLive) payload.status = "LIVE";
          await requireActiveLease(held, "blogger_lease_lost", "The Blogger write lock was lost. No page update was attempted after the review marker; inspect the workbook and page before retrying.");
          await putPage(item.pageId, payload);
          if (body.prepare !== true) {
            const verified = await getPage(item.pageId);
            const actual = lib.readPageFields(verified.content);
            const expected = lib.readPageFields(nextContent.content);
            const fields = ["name", "program", "membershipNo", "finalGrade", "password", "since", "validUntil", "dateOfMembership"];
            if (String(verified.id || "") !== String(item.pageId) || lib.text(verified.title) !== lib.text(title) ||
                (lib.text(page.url) && lib.text(verified.url) !== lib.text(page.url)) ||
                (goLive && !/^LIVE$/i.test(String(verified.status || ""))) || intake.driveFileId(actual.photo) !== intake.driveFileId(row.posterUrl) || fields.some(key => actual[key] !== expected[key])) {
              throw new Error("Blogger was written but the poster or required fields could not be verified on read-back; review the page before retrying");
            }
          }
          if (goLive) {
            result.published = true;
            result.status = "PUBLISHED";
            result.notes.push("the page is live");
          } else {
            result.status = "UPDATED";
          }
        } else if (goLive && stillWaiting) {
          result.status = "NO CHANGE";
          summary.unchanged++;
          result.notes.push("not published: the page still waits for its certificate number");
        } else if (item.qrOnly) {
          result.status = 'QR PENDING';
        } else {
          result.status = "NO CHANGE";
          summary.unchanged++;
        }
        const url = lib.text(page.url) || item.url;
        const status = goLive && result.status === "PUBLISHED" ? "Published" : pageStatusLabel(page.status);
        result.url = url;
        result.title = title;
        cells.titleName = title;
        cells.pageId = item.pageId;
        cells.pageStatus = status;
        cells.liveUrl = url;
        if (body.prepare !== true && item.qrNeedsGeneration && !item.issues.includes('qr_review') && !item.issues.includes('qr_mismatch')) {
          try {
            const qrMade = await safePhase3Qr({...row,pageId:item.pageId,liveUrl:url}, item.pageId, url, settings, tab, held, {title, programName:item.programName});
            cells.qrUrl = qrMade.qrUrl; cells.qrFileId = qrMade.qrFileId; cells.qrStatus = qrMade.qrStatus; cells.qrPageUrl = url;
            result.qrUrl = qrMade.qrUrl; result.qrFileName = qrMade.fileName; result.qrVerified = true; result.qrCreated = !!qrMade.changed;
            if (qrMade.changed) summary.qr = (summary.qr || 0) + 1;
            if (item.qrOnly) result.status = 'UPDATED';
            result.notes.push(qrMade.changed ? 'the QR picture was made and scanned to the exact page URL' : 'an existing QR scans to the exact page URL; it was preserved');
          } catch (e) {
            if (e && e.fatal) throw e;
            cells.qrStatus = 'REVIEW - QR requires inspection'; result.qrError = shortSaid(e); summary.qrErrors = (summary.qrErrors || 0) + 1;
            if (item.qrOnly) result.status = 'QR REVIEW';
            result.notes.push('QR needs review: ' + shortSaid(e));
          }
        } else if (body.prepare === true && row.qrUrl && row.qrPageUrl !== url) {
          state.qr = state.qr || await qrState(settings, plan.tab.rows);
          const qrMade = await saveQr(row, url, state.qr);
          cells.qrUrl = qrMade.qrUrl;
          cells.qrFileId = qrMade.qrFileId;
          cells.qrStatus = qrMade.qrStatus;
          cells.qrPageUrl = url;
          result.qrUrl = qrMade.qrUrl;
          result.qrFileName = qrMade.fileName;
          result.notes.push("the QR picture was made again for the address of the page");
          if (qrMade.tookOver) result.notes.push("the picture already in the folder was written over");
        }
        const listed = wb.pages.rows.find(p => String(p.pageId) === String(item.pageId));
        if (listed) {
          if (!item.qrOnly) raw.push(...cellsFor(lib.TABS.pages, wb.pages.columns, listed.row, { title, pageStatus: status, url }));
        } else {
          if (!next.pages) next.pages = await nextRowOf(lib.TABS.pages);
          await growGrid(lib.TABS.pages, next.pages);
          raw.push(...cellsFor(lib.TABS.pages, wb.pages.columns, next.pages, {
            title, fullName: row.displayName, pageStatus: status, pageId: item.pageId, url,
            email: row.sourceEmail, program: row.program, result: item.result || ''
          }));
          next.pages++;
        }
        if (!item.qrOnly) {
          const known = wb.updates.rows.find(u => lib.normEmail(u.email) === lib.normEmail(row.sourceEmail) && lib.normProgram(u.program) === lib.normProgram(row.program));
          const picture = photo.url;
          const values = { pageId: item.pageId, pageStatus: status, status: result.status, updatedAt: nowText(), finalGrade: lib.formatGrade(row.grade) };
          if (item.password) values.password = item.password;
          /* the picture of the list is the picture of the page; a list without a picture leaves the column alone */
          if (full || picture) values.photo = picture;
          if (known) raw.push(...cellsFor(lib.TABS.updates, wb.updates.columns, known.row, values));
          else {
            if (!next.updates) next.updates = await nextRowOf(lib.TABS.updates);
            await growGrid(lib.TABS.updates, next.updates);
            raw.push(...cellsFor(lib.TABS.updates, wb.updates.columns, next.updates, {
              email: row.sourceEmail, program: row.program, fullName: row.displayName, lastName: row.lastName,
              photo: picture || lib.readPageFields(page.content).photo, membershipNo: "", password: "",
              ...values
            }));
            next.updates++;
          }
        }
      } else if (item.action === "delete") {
        throw new Error("Legacy page deletion is disabled; use verified failed-page review.");
      }
      raw.push(...intakeCells(tab.columns, row.row, cells));
      if (raw.length) await writeCells({ raw, typed: [] });
      if (item.action === "update" && result.status === "UPDATED") summary.updated++;
      if (item.action === "update" && result.status === "PUBLISHED") summary.published = (summary.published || 0) + 1;
    } catch (e) {
      if (e && e.fatal) throw e;
      result.status = "ERROR: " + shortSaid(e);
      result.error = String((e && e.message) || e);
      summary.errors++;
    }
    results.push(result);
  }
  /* Who left this run with the 2x2 picture instead of a poster: that is the
     list the staff asked for, and it is written down where the next run and
     the next week can see it — the pages were touched, the picture was not.
     The list is written before the run's own log line, so the last word of the
     LOG tab stays "Blogger", as the screen and the staff read it. */
  /* The other half of the same question: who left this run WITH the poster on
     the page. Their wait is over, whether the link was saved a moment ago or
     last week, so the line is settled by the run that put the picture there —
     not only by the save that wrote the link. Without this, a poster pasted
     into the list before the page was written left a line waiting for a
     poster that was already on the page. */
  // Only a verified Phase 3 update can settle a poster wait. A draft creation,
  // a no-change result or a failed operation is not proof of installation.
  const reached = body.prepare === true ? [] : results.filter(r => r.action === 'update' && !r.qrOnly &&
    (r.status === "UPDATED" || r.status === "PUBLISHED") && r.pictureFrom === "poster" && !r.error);
  const alreadyOnPage = [];
  if (body.prepare !== true) {
    for (const i of plan.items.filter(x => x.action === "skip" && x.pictureFrom === "poster" && x.notes.includes("already up to date; no Blogger write needed"))) {
      try {
        const photo = await pagePicture(i.student, state);
        const current = await getPage(i.pageId);
        if (photo.from === "poster" && !photo.note && i.page && String(current.id) === String(i.pageId) &&
            current.title === i.page.title && current.url === i.page.url && current.status === i.page.status &&
            current.content === i.page.content && intake.driveFileId(lib.readPageFields(current.content).photo) === intake.driveFileId(i.student.posterUrl)) {
          alreadyOnPage.push(studentBase(i.student));
        }
      } catch (_) { /* Leave the wait open when it cannot be verified. */ }
    }
  }
  const settledByPage = await settleBlanks(reached.concat(alreadyOnPage), user);
  const notUpdated = results.filter(r => r.action !== 'delete' && !r.qrOnly && r.pictureFrom !== 'poster');
  if (body.prepare !== true) {
    for (const i of plan.items.filter(x => x.posterMissing)) notUpdated.push({
      ...studentBase(i.student), result: i.result, grade: i.student.grade, gradeScale: i.student.gradeScale,
      pageId: i.pageId, posterMissing: true, status: "SKIPPED", lookedFor: lib.missingKeys(i.student)
    });
  }
  for (const r of notUpdated) r.posterMissing = true;
  const blanks = await recordBlanks(notUpdated.map(r => ({
    row: r.row,
    email: r.email,
    emailText: r.email,
    fullName: r.fullName,
    program: r.program,
    batch: r.batch,
    result: r.result,
    grade: r.grade,
    gradeScale: r.gradeScale,
    pageId: r.pageId,
    hasPage: Boolean(r.pageId),
    whatIsWritten: r.status === "SKIPPED" ? "not updated; check the existing page" : "",
    posterUrl: "",
    sourceEmail: r.email,
    lookedFor: r.lookedFor,
    note: /^ERROR/i.test(String(r.status))
      ? "the run could not touch this page, so no poster was written"
      : (r.status === "SKIPPED" ? "not updated: no accessible poster found in the provided Google Drive link" : "updated, but the picture on the page is the 2x2: no poster was found")
  })), "", user);
  if (batch.length) {
    await appendLog(user, "BLOGGER",
      `${summary.created} created, ${summary.updated} updated, ${summary.unchanged} unchanged, ${summary.deleted} deleted, ${summary.errors} error(s)` +
      (summary.qr ? `, ${summary.qr} QR generated` : '') + (summary.qrErrors ? `, ${summary.qrErrors} QR needs review` : '') +
      (blanks.added ? `; ${blanks.added} passer(s) written on ${intake.BLANK_TAB} without a poster` : ""));
  }
  await finishRunHistory(historyId, { ...summary, processed: batch.length, remaining, skipped: plan.counts.skip,
    results: results.map(r => ({ row: r.row, name: r.fullName, email: r.email, pageId: r.pageId, action: r.action,
      status: r.status, error: r.error, qrOnly:!!r.qrOnly, qrVerified:!!r.qrVerified, qrCreated:!!r.qrCreated, qrError:r.qrError || '' })) });
  return {
    dryRun: false, counts: plan.counts, summary, processed: batch.length, remaining, done: remaining === 0,
    results, skipped: plan.items.filter(i => i.action === "skip").map(bloggerItem),
    /* The tab that keeps the answer, and how many this run put on it — and how
       many waits it closed because the poster reached the page. */
    blanks: { ...blanks, tab: intake.BLANK_TAB, count: (blanks.added || 0) + (blanks.already || 0), settled: settledByPage }
  };
}

/* ---------- the passers of a batch who have no page yet ----------

   A batch can be worked on in two sittings: the list is prepared in Phase 1,
   the results land in Phase 2, and the pages are made in Phase 3. The staff
   asked for the third one to be a press of its own, and to say first who it
   will make a page for: the count of "4 to create" in a preview is not a list
   of names, and a page made for the wrong student is a page on the blog.

   The card reads the same plan the run uses, so what it lists is what the
   press does. Nothing is written until the press is confirmed. */

const noPagesOf = (plan) => plan.items.filter(i => i.action === "create");

async function bloggerNoPages(body) {
  /* The passers of the batch, the same reading the page run uses: a student
     who failed is never given a page, so listing them here would promise
     something the press does not do. */
  const tab = await readIntakeTab();
  const passers = scopeRows(tab.rows, body)
    .filter(r => intake.resultOf(r, intake.PASSING_GRADE) === "PASSED");
  const plan = passers.length
    ? await bloggerPlan({ ...body, publish: true, rows: passers.map(r => r.row) })
    : { items: [], settings: {} };
  const rows = noPagesOf(plan).map(i => {
    const row = i.student || {};
    const posterUrl = lib.text(row.posterUrl);
    const ok = Boolean(posterUrl) && Boolean(intake.driveFileId(posterUrl));
    return {
      row: i.row,
      fullName: i.fullName,
      email: i.email,
      program: i.program,
      batch: i.batch,
      title: lib.text(i.title),
      posterUrl,
      /* The picture the page will have: the poster when it can be opened,
         the 2x2 otherwise. The staff pick a poster before the page, not
         after. */
      poster: ok ? "ok" : (posterUrl ? "unreadable" : "none"),
      pictureFrom: i.pictureFrom || "",
      /* The face the page will carry, small, so the last list before a page
         is made is looked at, not trusted. */
      pictureUrl: smallPicture(i.picture && i.picture.url),
      notes: i.notes || []
    };
  });
  /* Who of the batch already has a page, so the card can say the whole
     answer and nobody wonders where the rest went. */
  const pages = plan.items.filter(i => i.action === "update" || i.action === "delete").length;
  const skipped = plan.items.filter(i => i.action === "skip").length;
  return {
    program: lib.text(body.program),
    batch: lib.text(body.batch),
    total: plan.items.length,
    noPage: rows.length,
    havePage: pages,
    skipped,
    /* A poster is a warning, never a stop: the 2x2 picture is used instead,
       and the passer is written on the NO POSTER tab by the run. */
    withoutPoster: rows.filter(r => r.poster !== "ok").length,
    qrFolder: qrFolderFor(plan.items, qrRootId(plan.settings || {})),
    rows,
    note: "a page is made for every passer of this batch who has none; nothing is written until the press is confirmed"
  };
}

/* The Drive folder the QR pictures of these rows will land in: the batch
   folder of QR UPLOADING, and the link the staff can open to look at them.
   One folder per program and batch, the same name saveQr makes. */
function qrFolderFor(items, rootId) {
  const seen = new Map();
  for (const item of items) {
    const row = item.student || {};
    if (!row.program) continue;
    const name = qrFolderName(row.program, row.batch);
    if (!seen.has(name)) seen.set(name, { program: lib.text(row.program), batch: lib.text(row.batch), name, folderId: "", url: "" });
  }
  const folders = [...seen.values()];
  for (const f of folders) f.url = `https://drive.google.com/drive/folders/${rootId}`;
  return folders;
}

/* Makes the page of every passer of the scope who has none, and the QR
   picture of its address, in one press. The page is complete and live: the
   results are in by this step, so nothing waits for FOR UPDATE. A poster
   that is missing is not a reason to stop — the page takes the 2x2 picture
   and the passer is written on NO POSTER, the same as a run of Update
   Blogger. A press is confirmed, and it is never done again to a page that
   already exists: the plan only ever creates the missing ones. */
const NEW_PAGE_RUN = 8;

async function bloggerMakePages(body, user) {
  if (body.confirm !== true) {
    throw lib.fail("confirm_required",
      "Making the Blogger pages is confirmed with confirm: true.", 400);
  }
  const cohort = await sequentialCohort(body, 3, { exact: false });
  body = {...body, program:cohort.program, batch:cohort.batch};
  const plan = await bloggerPlan({ ...body, publish: true });
  const { tab, wb, settings } = plan;
  const todo = noPagesOf(plan);
  const batch = todo.slice(0, RUN_LIMIT(body.limit, NEW_PAGE_RUN));
  const remaining = todo.length - batch.length;
  const state = { qr: null, posters: new Map(), shared: new Set() };
  const next = { pages: 0, updates: 0 };
  const results = [];
  const summary = { created: 0, published: 0, qr: 0, errors: 0 };
  for (const item of batch) {
    const row = item.student;
    const result = {
      ...studentBase(row), result: item.result, grade: row.grade, gradeScale: row.gradeScale,
      lookedFor: lib.missingKeys({
        firstName: row.firstName, middleName: row.middleName, lastName: row.lastName,
        fullName: row.fullName || row.displayName
      }),
      action: "create", status: "", pageId: "", url: "", title: item.title,
      pictureFrom: "", qrUrl: "", qrFileName: "", notes: [...item.notes], error: ""
    };
    const cells = {};
    const raw = [];
    try {
      const photo = await pagePicture(row, state);
      result.pictureFrom = (photo && photo.from) || "";
      /* The picture the page now shows, small: the answer to "did the picture
         change?" is a face on the screen, not a word in a column. */
      result.pictureUrl = smallPicture(photo && photo.url);
      if (photo && photo.facts && photo.facts.posterStatus !== row.posterStatus) {
        cells.posterFileId = photo.facts.posterFileId;
        cells.posterFileName = photo.facts.posterFileName;
        cells.posterFolderId = photo.facts.posterFolderId;
        cells.posterStatus = photo.facts.posterStatus;
      }
      if (PAGE_DELAY_MS > 0) await pause(PAGE_DELAY_MS);
      /* The same mark a run of Update Blogger writes, so a press that is cut
         off leaves a row that says so instead of one that looks untouched. */
      await writeCells({ raw: intakeCells(tab.columns, row.row, { pageStatus: CREATE_MARK }), typed: [] });
      const made = lib.newPageContent({
        photo: photo.url,
        name: row.displayName,
        programName: item.programName,
        membershipNo: lib.text(row.certNumber) || MEMBERSHIP_PLACEHOLDER,
        finalGrade: lib.formatGrade(row.grade),
        password: pagePassword(row, null, settings),
        since: item.since,
        until: item.until
      }, { logoUrl: logoUrl(), template: plan.template });
      result.notes.push(...made.notes);
      if (photo.note) result.notes.push(photo.note);
      /* A complete page goes live. The one thing that holds it back is a page
         that still says FOR UPDATE where its number or its grade belongs: a
         page published over a guess is worse than a page that waits, and the
         next press takes it once the number is there. */
      const waitsForNumber = /FOR UPDATE/i.test(String(made.content || ""));
      const page = await createPage({
        title: item.title, content: made.content, status: waitsForNumber ? "DRAFT" : "LIVE"
      });
      const pageId = String((page && page.id) || "");
      if (!pageId) throw new Error("Blogger did not answer with a page id");
      const url = lib.text(page.url) || item.url;
      const status = pageStatusLabel(page.status || (waitsForNumber ? "DRAFT" : "LIVE"));
      result.pageId = pageId;
      result.url = url;
      result.status = "CREATED";
      result.published = !waitsForNumber;
      summary.created++;
      if (!waitsForNumber) summary.published++;
      else result.notes.push("kept as a draft: the page still says FOR UPDATE, so it waits for its certificate number");
      cells.titleName = item.title;
      cells.pageId = pageId;
      cells.pageStatus = status;
      cells.liveUrl = url;
      /* The QR picture is the second half of this press: the address of the
         page that was just made is the address of the code. */
      state.qr = state.qr || await qrState(settings, plan.tab.rows);
      try {
        const qrMade = await saveQr(row, url, state.qr);
        cells.qrUrl = qrMade.qrUrl;
        cells.qrFileId = qrMade.qrFileId;
        cells.qrStatus = qrMade.qrStatus;
        cells.qrPageUrl = url;
        result.qrUrl = qrMade.qrUrl;
        result.qrFileName = qrMade.fileName;
        summary.qr++;
        result.notes.push(row.qrUrl ? "the QR picture was made again for the address of the page" : "the QR picture was made");
        if (qrMade.tookOver) result.notes.push("the picture already in the folder was written over");
      } catch (e) {
        if (e && e.fatal) throw e;
        /* The page is made: a QR that failed is said, and the next press of
           Phase 1 makes it. The page is not taken back for it. */
        result.notes.push("the QR picture could not be made: " + shortError(e));
        cells.qrStatus = "ERROR";
      }
      if (!next.pages) next.pages = await nextRowOf(lib.TABS.pages);
      await growGrid(lib.TABS.pages, next.pages);
      raw.push(...cellsFor(lib.TABS.pages, wb.pages.columns, next.pages, {
        title: item.title, fullName: row.displayName, pageStatus: status, pageId, url,
        email: row.sourceEmail, program: row.program, result: "PASSED"
      }));
      next.pages++;
      const known = wb.updates.rows.find(u => lib.normEmail(u.email) === lib.normEmail(row.sourceEmail) && lib.normProgram(u.program) === lib.normProgram(row.program));
      const values = { pageId, pageStatus: status, status: "NEW PAGE", updatedAt: nowText() };
      if (known) raw.push(...cellsFor(lib.TABS.updates, wb.updates.columns, known.row, values));
      else {
        if (!next.updates) next.updates = await nextRowOf(lib.TABS.updates);
        await growGrid(lib.TABS.updates, next.updates);
        raw.push(...cellsFor(lib.TABS.updates, wb.updates.columns, next.updates, {
          email: row.sourceEmail, program: row.program, fullName: row.displayName, lastName: row.lastName,
          photo: photo.url, membershipNo: lib.text(row.certNumber) || "", finalGrade: lib.formatGrade(row.grade),
          password: "", ...values
        }));
        next.updates++;
      }
    } catch (e) {
      if (e && e.fatal) throw e;
      result.status = "ERROR: " + shortSaid(e);
      result.error = String((e && e.message) || e);
      summary.errors++;
    }
    raw.push(...intakeCells(tab.columns, row.row, cells));
    if (raw.length) await writeCells({ raw, typed: [] });
    results.push(result);
  }
  const notUpdated = results.filter(r => /^CREATED$/.test(String(r.status)) && r.pictureFrom !== "poster");
  for (const r of notUpdated) r.posterMissing = true;
  const blanks = await recordBlanks(notUpdated.map(r => ({
    row: r.row, email: r.email, emailText: r.email, fullName: r.fullName,
    program: r.program, batch: r.batch, result: r.result, grade: r.grade, gradeScale: r.gradeScale,
    pageId: r.pageId, hasPage: Boolean(r.pageId), posterUrl: "", sourceEmail: r.email,
    lookedFor: r.lookedFor,
    note: /^ERROR/i.test(String(r.status))
      ? "the run could not make this page, so no poster was written"
      : "page made, but the picture on the page is the 2x2: no poster was found"
  })), "", user);
  if (batch.length) {
    await appendLog(user, "BLOGGER",
      `${summary.created} page(s) made, ${summary.published} live, ${summary.qr} QR picture(s), ${summary.errors} error(s)` +
      (blanks.added ? `; ${blanks.added} passer(s) written on ${intake.BLANK_TAB} without a poster` : ""));
  }
  return {
    dryRun: false, processed: batch.length, remaining, done: remaining === 0,
    summary, results,
    /* the address of the folder the pictures land in, per program and batch */
    qrFolder: qrFolderFor(batch, qrRootId(settings)),
    blanks: { ...blanks, tab: intake.BLANK_TAB, count: (blanks.added || 0) + (blanks.already || 0) }
  };
}

/* What a batch already has on the blog, and where its QR pictures are: the
   list of the pages that were made for it, program by program, and the link
   of the Drive folder the codes for them land in. Read-only — the staff asked
   for a place to look, not another press.

   The pages are read from the tab itself (PAGE ID and TITLE NAME are written
   there by the run that makes them), so this is the same answer the blog gave
   the run, kept beside the row it belongs to. */
async function bloggerPagesView(body) {
  const tab = await ensureIntakeTab(0);
  /* Read-only, so it is safe to read it for the screen without a press. */
  const readOnly = body && body.peek === true;
  const settings = lib.parseSettings(await read(lib.TABS.settings, "A:B"));
  const rootId = qrRootId(settings);
  /* Phase 1 creates draft pages before results exist, so this view covers the
     whole chosen intake batch, not only the passers used by Phase 3. */
  const inScope = scopeRows(tab.rows, body);
  const withPage = inScope.filter(r => lib.text(r.pageId));
  const without = inScope.filter(r => !lib.text(r.pageId));
  const publicHold = inScope.filter(r => phase3PrivacyHold(r)).length;
  /* The batches the tab holds, each with its own folder: a program and a batch
     are what a folder is named after, and what the staff pick a link for. */
  const batches = new Map();
  for (const row of inScope) {
    if (!row.program) continue;
    const name = qrFolderName(row.program, row.batch);
    if (!batches.has(name)) {
      batches.set(name, {
        program: lib.text(row.program), batch: lib.text(row.batch), name,
        total: 0, withPage: 0, withQr: 0,
        folderUrl: `https://drive.google.com/drive/folders/${rootId}`
      });
    }
    const b = batches.get(name);
    b.total++;
    if (lib.text(row.pageId)) b.withPage++;
    if (lib.text(row.qrUrl)) b.withQr++;
  }
  return {
    tab: intake.INTAKE_TAB,
    peek: readOnly,
    qrRoot: rootId,
    qrRootUrl: `https://drive.google.com/drive/folders/${rootId}`,
    total: inScope.length,
    withPage: withPage.length,
    withoutPage: without.length,
    publicHold,
    batches: [...batches.values()].sort((a, b) =>
      String(a.program).localeCompare(String(b.program)) || String(a.batch).localeCompare(String(b.batch))),
    pages: inScope.map(row => ({
      row: row.row,
      fullName: row.displayName || row.fullName || "",
      email: row.sourceEmail || "",
      program: lib.text(row.program),
      batch: lib.text(row.batch),
      title: lib.text(row.titleName),
      pageId: lib.text(row.pageId),
      pageStatus: lib.text(row.pageStatus),
      url: lib.text(row.liveUrl),
      qrUrl: lib.text(row.qrUrl),
      qrStatus: lib.text(row.qrStatus),
      publicHold: Boolean(phase3PrivacyHold(row)),
      pictureFrom: row.posterUrl ? "poster" : (row.photo ? "2x2" : ""),
      pictureUrl: lib.normalizePhoto(row.posterUrl || row.photo, 220).url
    }))
  };
}

/* Phase 1: discover or verify an existing Blogger reference, without changing
   Blogger. Apps Script may supply a candidate, but only authenticated Blogger
   can establish the exact ID, URL and student/program title. */
async function intakePageLookup(body) {
  const tab = await readIntakeTab();
  const cohort = phase1Cohort(tab, body, { exact: true });
  const rowNumber = Number(body.row);
  const row = cohort.rows.find(r => r.row === rowNumber);
  if (!Number.isInteger(rowNumber) || rowNumber < 2 || !row) throw lib.fail('page_link_scope', 'Choose a saved Phase 1 student in the selected program and batch.', 400);
  for (const key of ['pageId', 'titleName', 'pageStatus', 'liveUrl']) {
    if (!lib.cellRange(intake.INTAKE_TAB, tab.columns, rowNumber, key)) throw lib.fail('page_link_columns', 'The Phase 1 page-reference columns are missing; no link was saved.', 409);
  }
  if (!intake.isEmail(row.sourceEmail) || !lib.text(row.displayName) || !lib.text(row.program)) throw lib.fail('page_link_identity', 'A saved email, student name and program are required to find a page.', 409);
  const identityRows = cohort.rows.filter(r => lib.normEmail(r.sourceEmail) === lib.normEmail(row.sourceEmail));
  if (identityRows.length !== 1) throw lib.fail('page_link_ambiguous', 'The student is duplicated in this Phase 1 batch; no page reference was recorded.', 409);
  if (/^(REVIEW|CREATING)\b/i.test(lib.text(row.pageStatus))) throw lib.fail('page_link_review', 'This Phase 1 row is marked REVIEW or Creating; inspect the interrupted operation before recording a page.', 409);
  const suppliedId = body.pageId === undefined || body.pageId === null ? '' : lib.text(body.pageId);
  const suppliedUrl = lib.text(body.url);
  if (suppliedId && (typeof body.pageId !== 'string' || !exactPageId(suppliedId))) throw lib.fail('page_link_id', 'Paste the complete PAGE ID as text (digits only); rounded or scientific values are not accepted.', 400);
  if (suppliedUrl && !/^https:\/\//i.test(suppliedUrl)) throw lib.fail('page_link_url', 'Use the full HTTPS Blogger URL; a public URL is never fetched directly.', 400);
  const savedId = lib.text(row.pageId), savedUrl = lib.text(row.liveUrl);
  if (savedId && suppliedId && savedId !== suppliedId || savedUrl && suppliedUrl && savedUrl !== suppliedUrl) throw lib.fail('page_link_conflict', 'This student already has a different saved PAGE ID or LIVE URL; nothing was changed.', 409);
  let id = suppliedId || savedId;
  let page;
  if (id) {
    if (!exactPageId(id)) throw lib.fail('page_link_id', 'The saved PAGE ID is not exact; use authenticated title discovery instead of guessing.', 409);
    page = await getPage(id);
  } else {
    const titles = await livePageTitles();
    const exact = Array.from(titles.values()).flat().filter(p => p && pageTitleMatches(p.title, row, row.program));
    const candidates = suppliedUrl ? exact.filter(p => lib.text(p.url) === suppliedUrl) : exact;
    if (candidates.length !== 1 || !exactPageId(candidates[0].id)) throw lib.fail('page_link_ambiguous', suppliedUrl ? 'The supplied URL did not uniquely match this student and program in the authenticated Blogger listing.' : 'No single authenticated Blogger page matched this student and program; paste a verified ID or URL, or review duplicate titles.', 409);
    id = String(candidates[0].id);
    page = await getPage(id);
  }
  if (!page || !exactPageId(page.id) || String(page.id) !== String(id || page.id) || !lib.text(page.url) || !/^(LIVE|DRAFT)$/i.test(lib.text(page.status)) || !pageTitleMatches(page.title, row, row.program)) throw lib.fail('page_link_identity', 'Blogger did not verify the exact ID, URL, status and student/program title; nothing was recorded.', 409);
  if (suppliedUrl && suppliedUrl !== lib.text(page.url) || savedUrl && savedUrl !== lib.text(page.url)) throw lib.fail('page_link_conflict', 'The authenticated Blogger URL differs from the supplied or saved URL; nothing was changed.', 409);
  if (tab.rows.some(r => r.row !== row.row && (lib.text(r.pageId) && lib.text(r.pageId) === String(page.id) || lib.text(r.liveUrl) && lib.text(r.liveUrl) === lib.text(page.url)))) throw lib.fail('page_link_conflict', 'Another Phase 1 student already references this exact page; nothing was recorded.', 409);
  const fields = lib.readPageFields(page.content);
  if (fields.name && !pageNameMatches(fields.name, row)) throw lib.fail('page_link_identity', 'The authenticated page name conflicts with this Phase 1 student; nothing was recorded.', 409);
  const view = await emailView();
  const config = view.programs.find(p => lib.normProgram(p.program) === lib.normProgram(row.program));
  if (fields.program && (!config || !lib.text(config.programName) || lib.normName(fields.program) !== lib.normName(config.programName))) throw lib.fail('page_link_identity', 'The authenticated page program conflicts with this Phase 1 batch; nothing was recorded.', 409);
  const wb = await loadWorkbook();
  const records = [...wb.pages.rows, ...wb.updates.rows];
  if (records.some(r => (lib.text(r.pageId) === String(page.id) && (lib.text(r.email) && lib.normEmail(r.email) !== lib.normEmail(row.sourceEmail) || lib.text(r.program) && lib.normProgram(r.program) !== lib.normProgram(row.program))) || (lib.normEmail(r.email) === lib.normEmail(row.sourceEmail) && lib.normProgram(r.program) === lib.normProgram(row.program) && lib.text(r.pageId) && lib.text(r.pageId) !== String(page.id) && !/^deleted$/i.test(lib.text(r.pageStatus))))) throw lib.fail('page_link_conflict', 'A workbook page reference conflicts with this student or page; nothing was recorded.', 409);
  const reference = { pageId: String(page.id), url: lib.text(page.url), title: lib.text(page.title), status: lib.text(page.status) };
  const fingerprint = crypto.createHash('sha256').update(JSON.stringify({row:row.row,email:row.sourceEmail,program:row.program,batch:row.batch,reference})).digest('hex');
  return { dryRun: true, scope: { program: cohort.program, batch: cohort.batch }, student: studentBase(row), page: reference, fingerprint, alreadyRecorded: savedId === reference.pageId && savedUrl === reference.url, note: 'Read-only authenticated Blogger verification. Recording changes only the Phase 1 roster, not Blogger, Drive or email.' };
}
async function intakePageRecord(body, user) {
  if (body.confirm !== true || !lib.text(body.fingerprint)) throw lib.fail('confirm_required', 'Verify the exact page and confirm before recording it in Phase 1.', 400);
  const preview = await intakePageLookup(body);
  if (preview.fingerprint !== lib.text(body.fingerprint)) throw lib.fail('preview_changed', 'The student or Blogger page changed. Verify again before recording.', 409);
  const tab = await readIntakeTab();
  const row = tab.rows.find(r => r.row === Number(body.row));
  if (!row || lib.normEmail(row.sourceEmail) !== lib.normEmail(preview.student.email) || lib.normProgram(row.program) !== lib.normProgram(preview.scope.program) || !lib.sameBatch(row.batch, preview.scope.batch) || lib.text(row.pageId) && lib.text(row.pageId) !== preview.page.pageId || lib.text(row.liveUrl) && lib.text(row.liveUrl) !== preview.page.url) throw lib.fail('preview_changed', 'The Phase 1 roster changed after verification; nothing was recorded.', 409);
  const values = { pageId: preview.page.pageId, liveUrl: preview.page.url, titleName: preview.page.title, pageStatus: pageStatusLabel(preview.page.status) };
  if (!preview.alreadyRecorded) {
    await writeCells({ raw: intakeCells(tab.columns, row.row, values), typed: [] }, intake.INTAKE_TAB);
    const saved = (await readIntakeTab()).rows.find(r => r.row === row.row);
    if (!saved || lib.text(saved.pageId) !== values.pageId || lib.text(saved.liveUrl) !== values.liveUrl || lib.text(saved.titleName) !== values.titleName || lib.text(saved.pageStatus) !== values.pageStatus || lib.normEmail(saved.sourceEmail) !== lib.normEmail(row.sourceEmail)) throw lib.fail('page_record_unverified', 'The Phase 1 page reference could not be verified on workbook read-back; inspect before retrying.', 503);
    await appendLog(user, 'PHASE 1 PAGE RECORD', `${row.displayName}: ${values.pageId} ${values.liveUrl}`);
  }
  return { ...preview, dryRun: false, recorded: true, note: 'Verified PAGE ID and LIVE URL recorded in Phase 1. Blogger, Drive and email were not changed.' };
}

/* A pasted URL is resolved only from the blog's own complete page listing;
   never fetch a URL supplied by the browser. Name/title alone are insufficient
   identity evidence: require the saved certificate number on the page too. */
async function pageLinkPlan(body, options = {}) {
  if (!lib.text(body.program) || !lib.text(body.batch)) throw lib.fail("scope_required", "Choose a program and batch.", 400);
  const rowNumber = Number(body.row);
  if (!Number.isInteger(rowNumber) || rowNumber < 2 || !lib.text(body.url)) throw lib.fail("page_link_input", "Choose a student and paste an existing page URL.", 400);
  const [tab, wb, view, titles] = await Promise.all([readIntakeTab(), loadWorkbook(), emailView(), livePageTitles()]);
  for (const key of ["pageId", "titleName", "pageStatus", "liveUrl"]) {
    if (!lib.cellRange(intake.INTAKE_TAB, tab.columns, rowNumber, key)) throw lib.fail("page_link_columns", "Required roster columns are missing; no link was saved.", 409);
  }
  const row = scopeRows(tab.rows, { program: body.program, batch: body.batch, rows: [rowNumber] })[0];
  if (!row) throw lib.fail("page_link_scope", "This student is not in the selected program and batch.", 409);
  if (lib.text(row.result).toUpperCase() !== "PASSED") throw lib.fail("page_link_result", "Only a saved PASSED result can use this page-link flow.", 409);
  if (options.interrupted) {
    if (!/^REVIEW\b/i.test(lib.text(row.pageStatus))) throw lib.fail("review_status_required", "This inspection is only for a row marked REVIEW.", 409);
  } else if (lib.text(row.pageId) || /^(REVIEW|CREATING)\b/i.test(lib.text(row.pageStatus))) {
    throw lib.fail("page_link_existing", "This row already names a page or an uncertain write; review it manually.", 409);
  }
  const email = lib.normEmail(row.sourceEmail), program = lib.normProgram(row.program);
  const cert = lib.text(row.certNumber);
  if (!intake.isEmail(email) || !lib.text(row.displayName) || !cert || /^FOR UPDATE$/i.test(cert)) throw lib.fail("page_link_identity", "A unique student email, name and saved certificate number are required.", 409);
  if (tab.rows.filter(r => lib.normEmail(r.sourceEmail) === email && lib.normProgram(r.program) === program).length !== 1 ||
      tab.rows.filter(r => lib.text(r.certNumber).toUpperCase() === cert.toUpperCase()).length !== 1) throw lib.fail("page_link_ambiguous", "The student identity or certificate number is not unique.", 409);
  const title = intake.titleNameOf(row);
  const exact = titles.get(lib.normName(title)) || [];
  if (exact.length !== 1 || lib.text(exact[0].url) !== lib.text(body.url)) throw lib.fail("page_link_title", "The pasted URL must be the single exact student/program title on this blog; review conflicts manually.", 409);
  const id = String(exact[0].id);
  if (options.interrupted && lib.text(row.pageId) && String(row.pageId) !== id) throw lib.fail("page_link_conflict", "The REVIEW row references a different page; investigate before proceeding.", 409);
  if (tab.rows.some(r => r.row !== row.row && String(r.pageId || "") === id)) throw lib.fail("page_link_conflict", "Another student row already references this page.", 409);
  const records = [...wb.pages.rows, ...wb.updates.rows];
  if (records.some(r => (String(r.pageId || "") === id && ((lib.text(r.email) && lib.normEmail(r.email) !== email) || (lib.text(r.program) && lib.normProgram(r.program) !== program))) ||
      (lib.normEmail(r.email) === email && lib.normProgram(r.program) === program && lib.text(r.pageId) && String(r.pageId) !== id && !/^deleted$/i.test(lib.text(r.pageStatus))))) {
    throw lib.fail("page_link_conflict", "A workbook page link conflicts with this student or page.", 409);
  }
  const page = await getPage(id);
  const fields = lib.readPageFields(page.content);
  const config = view.programs.find(p => lib.normProgram(p.program) === program);
  if (!config || !lib.text(config.programName) || lib.normName(page.title) !== lib.normName(title) ||
      lib.normName(fields.name) !== lib.normName(row.displayName) || lib.normName(fields.program) !== lib.normName(config.programName) ||
      lib.text(fields.membershipNo).toUpperCase() !== cert.toUpperCase() || lib.text(page.url) !== lib.text(body.url)) {
    throw lib.fail("page_link_identity", "Page title, name, program, certificate number or URL could not be verified against the saved student.", 409);
  }
  const fingerprint = crypto.createHash("sha256").update(JSON.stringify({ row: row.row, email, program, batch: row.batch,
    result: row.result, cert, pageId: id, title: page.title, url: page.url, status: page.status, content: page.content })).digest("hex");
  return { tab, row, page, fingerprint };
}

/* Read-only investigation of an interrupted update. A match is evidence of
   the current page, not proof of which request wrote it; REVIEW stays set. */
async function interruptedPagePlan(body) {
  const plan = await pageLinkPlan(body, { interrupted: true });
  const [wb, view] = await Promise.all([loadWorkbook(), emailView()]);
  const row = plan.row;
  const matches = wb.updates.rows.filter(u => lib.normEmail(u.email) === lib.normEmail(row.sourceEmail) &&
    lib.normProgram(u.program) === lib.normProgram(row.program));
  if (matches.length > 1) throw lib.fail("page_link_ambiguous", "Multiple update records match this student and program; investigate manually.", 409);
  const dates = datesFor(lib.dateRowFor(row.program, row.batch, wb.dates.rows), wb.settings);
  const program = view.programs.find(p => lib.normProgram(p.program) === lib.normProgram(row.program));
  const fields = lib.readPageFields(plan.page.content);
  const password = pagePassword(row, matches[0] || null, wb.settings);
  const poster = await pagePicture(row, null);
  const check = (expected, actual) => !lib.text(expected) ? "unavailable" : (lib.text(expected) === lib.text(actual) ? "match" : "different");
  const posterId = intake.driveFileId(row.posterUrl);
  const checks = {
    name: check(row.displayName, fields.name), program: check(program && program.programName, fields.program),
    certificate: check(row.certNumber, fields.membershipNo), grade: check(lib.formatGrade(row.grade), fields.finalGrade),
    since: check(dates.since, fields.since), validUntil: check(dates.until, fields.validUntil),
    membershipDate: check(dates.since, fields.dateOfMembership), password: check(password, fields.password),
    poster: !posterId || !poster || poster.from !== "poster" || poster.note ? "unavailable" :
      (posterId === intake.driveFileId(fields.photo) ? "match" : "different")
  };
  const eligible = /^REVIEW - Blogger update in progress$/i.test(lib.text(row.pageStatus)) &&
    !phase3PrivacyHold(row) && /^(LIVE|DRAFT)$/i.test(lib.text(plan.page.status)) &&
    Object.values(checks).every(v => v === "match");
  const fingerprint = crypto.createHash("sha256").update(JSON.stringify({ link: plan.fingerprint, checks,
    marker: row.pageStatus, savedPageId: row.pageId, savedUrl: row.liveUrl, grade: row.grade,
    posterUrl: row.posterUrl, consent: row.consent, privacyHold: Boolean(phase3PrivacyHold(row)),
    since: dates.since, until: dates.until })).digest("hex");
  return { plan, preview: { scope: { program: lib.text(body.program), batch: lib.text(body.batch) }, student: studentBase(row),
    page: { id: plan.page.id, title: plan.page.title, url: plan.page.url, status: plan.page.status }, checks,
    allCheckedFieldsMatch: Object.values(checks).every(v => v === "match"), eligibleForResolution: eligible,
    fingerprint: eligible ? fingerprint : "", reviewCleared: false,
    note: "Read-only inspection of the current authenticated page. The REVIEW marker and historical outcome remain unchanged; this cannot prove which request wrote the page." } };
}

async function interruptedPageInspect(body) {
  return (await interruptedPagePlan(body)).preview;
}

async function interruptedPageResolve(body, user) {
  if (body.confirm !== true || !lib.text(body.fingerprint)) throw lib.fail("preview_required", "Inspect and confirm the current page before resolving REVIEW.", 400);
  const { plan, preview } = await interruptedPagePlan(body);
  if (!preview.eligibleForResolution || body.fingerprint !== preview.fingerprint) {
    throw lib.fail("review_not_resolvable", "The page, student or checks changed or are incomplete. Inspect again; REVIEW was not cleared.", 409);
  }
  const historyId = await beginRunHistory("interrupted page review", body, {
    student: studentBase(plan.row), pageId: String(plan.page.id), title: plan.page.title, url: plan.page.url,
    checks: preview.checks, previousMarker: plan.row.pageStatus
  }, user);
  try {
    const recorded = await store.get(RUN_HISTORY, historyId);
    if (!recorded || recorded.kind !== "interrupted page review" || !recorded.before || recorded.before.pageId !== String(plan.page.id)) {
      throw new Error("review intent could not be verified");
    }
  } catch (_) { throw lib.fail("history_unavailable", "The review intent could not be verified; REVIEW was not cleared.", 503); }
  const latest = await interruptedPagePlan(body);
  if (!latest.preview.eligibleForResolution || latest.preview.fingerprint !== body.fingerprint) {
    await finishRunHistory(historyId, { status: "skipped", reason: "Page or student changed after inspection" });
    throw lib.fail("review_not_resolvable", "The page or student changed; REVIEW was not cleared.", 409);
  }
  const p = latest.plan, status = pageStatusLabel(p.page.status);
  try {
    await writeCells({ raw: intakeCells(p.tab.columns, p.row.row, { pageId: String(p.page.id), titleName: p.page.title,
      pageStatus: status, liveUrl: p.page.url }), typed: [] });
    const saved = (await readIntakeTab()).rows.find(r => r.row === p.row.row);
    if (!saved || String(saved.pageId) !== String(p.page.id) || lib.text(saved.liveUrl) !== lib.text(p.page.url) ||
        lib.text(saved.pageStatus) !== status || lib.text(saved.titleName) !== lib.text(p.page.title) ||
        lib.normEmail(saved.sourceEmail) !== lib.normEmail(p.row.sourceEmail) || lib.normProgram(saved.program) !== lib.normProgram(p.row.program) ||
        !lib.sameBatch(saved.batch, p.row.batch)) throw new Error("Review resolution could not be verified on read-back");
    const current = await getPage(p.page.id);
    if (String(current.id || "") !== String(p.page.id) || current.title !== p.page.title || current.url !== p.page.url ||
        current.status !== p.page.status || current.content !== p.page.content) {
      throw new Error("Page changed during resolution; the REVIEW hold requires reconciliation");
    }
  } catch (e) {
    // If the roster write or Blogger read-back failed, try to re-establish the
    // hold only if the row still identifies this student and page. Never
    // assume that the compensating write succeeded.
    try {
      const saved = (await readIntakeTab()).rows.find(r => r.row === p.row.row);
      if (saved && String(saved.pageId) === String(p.page.id) && lib.normEmail(saved.sourceEmail) === lib.normEmail(p.row.sourceEmail) &&
          lib.normProgram(saved.program) === lib.normProgram(p.row.program) && lib.sameBatch(saved.batch, p.row.batch)) {
        await writeCells({ raw: intakeCells(p.tab.columns, p.row.row, { pageStatus: "REVIEW - Blogger update in progress" }), typed: [] });
      }
    } catch (_) { /* manual reconciliation required */ }
    await finishRunHistory(historyId, { status: "uncertain", reason: shortSaid(e), pageId: String(p.page.id) });
    throw lib.fail("review_resolution_uncertain", "The review resolution may have been saved. Check the workbook before retrying.", 503);
  }
  await finishRunHistory(historyId, { status: "resolved", pageId: String(p.page.id), qrChanged: false,
    priorRequestOutcome: "unknown" });
  return { resolved: true, student: studentBase(p.row), page: preview.page, qrChanged: false,
    note: "Current page was verified and the roster REVIEW marker was cleared. The interrupted request's historical outcome remains unknown." };
}

async function pageLinkPreview(body) {
  const plan = await pageLinkPlan(body);
  return { dryRun: true, scope: { program: lib.text(body.program), batch: lib.text(body.batch) }, student: studentBase(plan.row), result: plan.row.result, certificateNumber: plan.row.certNumber,
    page: { id: plan.page.id, title: plan.page.title, url: plan.page.url, status: plan.page.status }, fingerprint: plan.fingerprint };
}

async function pageLinkConfirm(body, user) {
  if (body.confirm !== true || !lib.text(body.fingerprint)) throw lib.fail("preview_required", "Preview and confirm the page link first.", 400);
  const plan = await pageLinkPlan(body);
  if (body.fingerprint !== plan.fingerprint) throw lib.fail("preview_stale", "The student or page changed since preview. Preview again.", 409);
  const historyId = await beginRunHistory("existing page link", body, { student: studentBase(plan.row), pageId: plan.page.id, title: plan.page.title, url: plan.page.url }, user);
  let verified = false;
  try {
    await writeCells({ raw: intakeCells(plan.tab.columns, plan.row.row, { pageId: String(plan.page.id), titleName: plan.page.title,
      pageStatus: pageStatusLabel(plan.page.status), liveUrl: plan.page.url }), typed: [] });
    const fresh = await readIntakeTab();
    const saved = fresh.rows.find(r => r.row === plan.row.row);
    verified = !!saved && String(saved.pageId) === String(plan.page.id) && lib.text(saved.liveUrl) === lib.text(plan.page.url) &&
      lib.normEmail(saved.sourceEmail) === lib.normEmail(plan.row.sourceEmail) && lib.normProgram(saved.program) === lib.normProgram(plan.row.program) && lib.sameBatch(saved.batch, plan.row.batch);
    if (!verified) throw new Error("Page link was written but could not be verified on read-back");
  } catch (e) {
    await finishRunHistory(historyId, { linked: false, uncertain: true, reason: shortSaid(e) });
    throw lib.fail("page_link_uncertain", "Page link outcome is uncertain. Review the roster before trying again.", 503);
  }
  await finishRunHistory(historyId, { linked: true, verified, pageId: String(plan.page.id) });
  return { linked: true, verified: true, student: studentBase(plan.row), page: { id: plan.page.id, title: plan.page.title, url: plan.page.url }, qrChanged: false };
}

/* Read-only reconciliation for failed results. A candidate is not an approval
   to delete: the eventual delete must repeat every check under the write lock,
   back up, confirm and verify the outcome. Unmatched rows stay visible. */
async function failedPagesReview(body) {
  if (!lib.text(body.program) || !lib.text(body.batch)) throw lib.fail("scope_required", "Choose a program and batch to review failed results.", 400);
  const [tab, wb, titles, view] = await Promise.all([readIntakeTab(), loadWorkbook(), livePageTitles(), emailView()]);
  // A saved FAILED value may have been inferred from absence. Require a unique,
  // independently readable source row before offering destructive action.
  let sourceRows = null, sourceLink = "";
  try {
    const links = (await readResultLinks()).filter(r => lib.normProgram(r.program) === lib.normProgram(body.program) && lib.sameBatch(r.batch, body.batch) && lib.text(r.link));
    if (links.length === 1) { sourceLink = lib.text(links[0].link); sourceRows = (await resultsFromLink({ link: sourceLink })).rows; }
  } catch (_) { /* fail closed: rows can still be reviewed, not deleted */ }
  const failed = scopeRows(tab.rows, { program: body.program, batch: body.batch })
    .filter(row => lib.text(row.result).toUpperCase() === "FAILED");
  const offset = Math.min(failed.length, Math.max(0, Math.floor(Number(body.offset) || 0)));
  const targetRow = Number(body.row);
  const selected = Number.isInteger(targetRow) && targetRow > 1 ? failed.filter(row => row.row === targetRow) : failed.slice(offset, offset + 20);
  const rows = await runPages(selected, async row => {
    const base = { ...studentBase(row), result: "FAILED", grade: lib.text(row.grade), title: intake.titleNameOf(row),
      pageId: "", url: "", status: "review", reason: "" };
    const email = lib.normEmail(row.sourceEmail), program = lib.normProgram(row.program);
    if (!intake.isEmail(email) || !lib.text(row.displayName)) return { ...base, reason: "Missing student identity; review manually" };
    const sameIdentity = tab.rows.filter(r => lib.normEmail(r.sourceEmail) === email && lib.normProgram(r.program) === program);
    if (sameIdentity.length !== 1) return { ...base, reason: "Student identity occurs in multiple roster rows; review manually" };
    const matches = titles.get(lib.normName(base.title)) || [];
    if (matches.length !== 1) return { ...base, reason: matches.length ? "Multiple matching page titles" : "No exact matching page title; search manually" };
    const pageId = String(matches[0].id);
    base.pageId = pageId;
    base.url = lib.text(matches[0].url);
    const otherRows = tab.rows.filter(r => r.row !== row.row && String(r.pageId || "") === pageId);
    const links = [...wb.pages.rows, ...wb.updates.rows].filter(r => String(r.pageId || "") === pageId);
    const conflict = otherRows.length || links.some(r => (lib.text(r.email) && lib.normEmail(r.email) !== email) ||
      (lib.text(r.program) && lib.normProgram(r.program) !== program));
    const linked = String(row.pageId || "") === pageId || links.some(r =>
      lib.normEmail(r.email) === email && lib.normProgram(r.program) === program);
    if (conflict || !linked || (row.pageId && String(row.pageId) !== pageId)) return { ...base, reason: "Student/program page linkage missing or conflicting" };
    try {
      const page = await getPage(pageId);
      if (lib.normName(page.title) !== lib.normName(base.title) ||
          lib.normName(lib.readPageFields(page.content).name) !== lib.normName(row.displayName)) {
        return { ...base, reason: "Page title or page name does not match the student and program" };
      }
      const matched = { ...base, url: lib.text(page.url), status: "matched_for_review", reason: "Saved FAILED result and page identity match; no deletion has been approved" };
      const gradeText = lib.formatGrade(row.grade, row.gradeScale);
      const gradeMatch = /^(\d+(?:\.\d+)?)%$/.exec(gradeText);
      const grade = gradeMatch ? Number(gradeMatch[1]) : NaN;
      const fields = lib.readPageFields(page.content);
      const config = view.programs.find(p => lib.normProgram(p.program) === program);
      const ownLinks = links.filter(r => lib.normEmail(r.email) === email && lib.normProgram(r.program) === program);
      const otherLinks = [...wb.pages.rows, ...wb.updates.rows].filter(r => lib.normEmail(r.email) === email &&
        lib.normProgram(r.program) === program && lib.text(r.pageId) && String(r.pageId) !== pageId && !/^deleted$/i.test(lib.text(r.pageStatus)));
      const cert = lib.text(row.certNumber);
      const certMatches = cert && !/^FOR UPDATE$/i.test(cert) && lib.text(fields.membershipNo).toUpperCase() === cert.toUpperCase() &&
        tab.rows.filter(r => lib.text(r.certNumber).toUpperCase() === cert.toUpperCase()).length === 1;
      const corroborated = wb.pages.rows.some(r => String(r.pageId || "") === pageId && lib.normEmail(r.email) === email && lib.normProgram(r.program) === program) &&
        wb.updates.rows.some(r => String(r.pageId || "") === pageId && lib.normEmail(r.email) === email && lib.normProgram(r.program) === program);
      if (!Number.isFinite(grade) || grade < 0 || grade >= intake.PASSING_GRADE) return { ...matched, reason: "Saved grade is absent or not below the default passing grade; review result manually" };
      const evidence = (sourceRows || []).filter(r => lib.normEmail(r.sourceEmail) === email);
      const source = evidence[0];
      const sourceGrade = source && /^(\d+(?:\.\d+)?)%$/.exec(lib.formatGrade(source.grade, source.gradeScale));
      if (evidence.length !== 1 || !source || intake.resultOf(source, intake.PASSING_GRADE) !== "FAILED" || !sourceGrade || Number(sourceGrade[1]) !== grade ||
          !lib.text(source.fullName) || lib.normName(source.fullName) !== lib.normName(row.fullName || row.displayName) ||
          (lib.text(source.program) && lib.normProgram(source.program) !== program) ||
          (lib.text(source.batch) && !lib.sameBatch(source.batch, row.batch))) {
        return { ...matched, reason: "A unique matching FAILED result and grade could not be verified in the saved results link; review manually" };
      }
      if (!config || !lib.text(config.programName) || lib.normName(fields.program) !== lib.normName(config.programName) ||
          !page.url || lib.text(page.url) !== lib.text(matches[0].url) || String(row.pageId || "") !== pageId ||
          /^(REVIEW|CREATING|DELETED)\b/i.test(lib.text(row.pageStatus)) || !ownLinks.length || otherLinks.length || !(certMatches || (!cert && corroborated))) {
        return { ...matched, reason: "Additional program or identity evidence is missing or conflicting; review manually" };
      }
      const fingerprint = crypto.createHash("sha256").update(JSON.stringify({ row: row.row, email, program, batch: row.batch,
        result: row.result, grade: row.grade, gradeScale: row.gradeScale, cert, sourceLink, pageId, title: page.title,
        url: page.url, status: page.status, content: page.content })).digest("hex");
      const pageVersionHash = crypto.createHash("sha256").update(JSON.stringify({ title: page.title, url: page.url, status: page.status, content: page.content })).digest("hex");
      return { ...matched, status: "verified_for_delete", reason: "Checks passed for this preview; final confirmation and recheck are required", fingerprint, pageVersionHash };
    } catch (e) {
      if (e && e.fatal) throw e;
      return { ...base, reason: "Page could not be read; review manually" };
    }
  });
  return { scope: { program: lib.text(body.program), batch: lib.text(body.batch) }, rows, total: failed.length,
    offset, remaining: Math.max(0, failed.length - offset - rows.length), nextOffset: offset + rows.length };
}

/* QR cleanup is deliberately independent of page existence: the page might
   already have been removed, while its Drive QR remains. This preflight is
   read-only and fails closed on ambiguous source or file ownership. */
async function failedQrReview(body, options) {
  const number = Number(body.row);
  if (!lib.text(body.program) || !lib.text(body.batch) || !Number.isInteger(number) || number < 2) throw lib.fail("scope_required", "Choose a program, batch and student row.", 400);
  const tab = await readIntakeTab();
  const matches = scopeRows(tab.rows, {program:body.program, batch:body.batch, rows:[number]});
  if (matches.length !== 1) throw lib.fail("qr_identity", "Exactly one matching student is required.", 409);
  const row = matches[0], address = lib.normEmail(row.sourceEmail), fileId = lib.text(row.qrFileId);
  const reasons = [];
  if (!intake.isEmail(address) || !lib.text(row.displayName) || tab.rows.filter(r => lib.normEmail(r.sourceEmail) === address && lib.normProgram(r.program) === lib.normProgram(row.program)).length !== 1) reasons.push("Student identity is missing or ambiguous");
  if (lib.text(row.result).toUpperCase() !== "FAILED") reasons.push("Saved result is not FAILED");
  const grade = /^(\d+(?:\.\d+)?)%$/.exec(lib.formatGrade(row.grade, row.gradeScale));
  if (!grade || Number(grade[1]) < 0 || Number(grade[1]) >= intake.PASSING_GRADE) reasons.push("Saved grade is missing or not below the passing grade");
  if (!fileId || intake.driveFileId(row.qrUrl) !== fileId || (!/^SAVED$/i.test(lib.text(row.qrStatus)) && !(options && options.afterMarker === true && lib.text(row.qrStatus) === 'REVIEW - QR trash in progress'))) reasons.push("Saved QR file ID, link or status is missing or inconsistent");
  if (!lib.text(row.liveUrl) || lib.text(row.qrPageUrl) !== lib.text(row.liveUrl)) reasons.push("QR target differs from the saved page URL");
  if (fileId && tab.rows.some(r => r.row !== row.row && (String(r.qrFileId || "") === fileId || intake.driveFileId(r.qrUrl) === fileId))) reasons.push("The QR file is also referenced by another student");
  let sourceLink = "";
  try {
    const links = (await readResultLinks()).filter(r => lib.normProgram(r.program) === lib.normProgram(row.program) && lib.sameBatch(r.batch, row.batch) && lib.text(r.link));
    if (links.length !== 1) throw new Error("ambiguous results link");
    sourceLink = lib.text(links[0].link);
    const sources = (await resultsFromLink({link:sourceLink})).rows.filter(r => lib.normEmail(r.sourceEmail) === address);
    const s = sources[0], sg = s && /^(\d+(?:\.\d+)?)%$/.exec(lib.formatGrade(s.grade, s.gradeScale));
    if (sources.length !== 1 || !s || intake.resultOf(s, intake.PASSING_GRADE) !== "FAILED" || !grade || !sg || Number(sg[1]) !== Number(grade[1]) ||
        !lib.text(s.fullName) || lib.normName(s.fullName) !== lib.normName(row.fullName || row.displayName) ||
        (lib.text(s.program) && lib.normProgram(s.program) !== lib.normProgram(row.program)) || (lib.text(s.batch) && !lib.sameBatch(s.batch, row.batch))) throw new Error("conflicting source");
  } catch (_) { reasons.push("A unique matching FAILED result and grade could not be verified in the saved results link"); }
  let meta = null, scanned = '', scanHash = '', folder = null;
  if (fileId) {
    try {
      meta = await via("drive", "get", `/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,parents,description,trashed,mimeType,capabilities,modifiedTime,md5Checksum&supportsAllDrives=true`);
      if (!meta || String(meta.id) !== fileId || meta.trashed || lib.text(meta.description) !== lib.text(row.qrPageUrl)) reasons.push("Drive file metadata or QR target could not be verified");
      if (meta && meta.capabilities && meta.capabilities.canTrash === false) reasons.push('The connected account cannot trash this file');
      if (meta && !/^image\/png$/i.test(lib.text(meta.mimeType))) reasons.push('QR file is not a PNG; image ownership cannot be verified');
      const parent = meta && Array.isArray(meta.parents) && meta.parents.length === 1 ? meta.parents[0] : '';
      if (!parent) reasons.push('QR file parent folder is missing or ambiguous');
      else {
        folder = await via('drive', 'get', `/drive/v3/files/${encodeURIComponent(parent)}?fields=id,name,parents,trashed,mimeType&supportsAllDrives=true`);
        const settings = lib.parseSettings(await read(lib.TABS.settings, 'A:B'));
        if (!folder || String(folder.id) !== parent || folder.trashed || lib.text(folder.name).toUpperCase() !== qrFolderName(row.program, row.batch).toUpperCase() ||
            !Array.isArray(folder.parents) || !folder.parents.includes(qrRootId(settings))) reasons.push('QR file is not in the unique configured batch folder');
      }
      if (meta && /^image\/png$/i.test(lib.text(meta.mimeType))) {
        try {
          const bytes = await google.driveDownload(fileId, google.bloggerClient());
          scanHash = crypto.createHash('sha256').update(bytes).digest('hex');
          if (meta.md5Checksum && crypto.createHash('md5').update(bytes).digest('hex') !== meta.md5Checksum) reasons.push('QR image checksum differs from Drive metadata');
          scanned = scanPng(bytes);
          if (scanned !== lib.text(row.qrPageUrl)) reasons.push('QR image does not scan to the exact saved page URL');
        } catch (_) { reasons.push('QR image could not be downloaded or scanned; no deletion is allowed'); }
      }
    } catch (_) { reasons.push("QR file or batch folder could not be read from Drive"); }
  }
  const fingerprint = reasons.length ? "" : hash({row:number, address, program:row.program, batch:row.batch, result:row.result, grade:row.grade, sourceLink, fileId, qrUrl:row.qrUrl, qrPageUrl:row.qrPageUrl, liveUrl:row.liveUrl, meta, folder, scanned, scanHash});
  return {dryRun:true, student:studentBase(row), fileId, fileName:meta && lib.text(meta.name), qrUrl:row.qrUrl, qrPageUrl:row.qrPageUrl, qrStatus:lib.text(row.qrStatus), sourceLink,
    status:reasons.length ? "held" : "candidate_only", reasons, fingerprint, imageScanned:Boolean(scanned), scannedTarget:scanned,
    note:reasons.length ? 'Read-only QR review: evidence is incomplete; no file was changed.' : 'Read-only QR review: metadata, batch folder and scanned image match. Separate per-file trash confirmation is required; no file was changed.'};
}

async function failedQrTrash(body, user) {
  if (body.confirm !== true || body.acceptPrintedRisk !== true || !lib.text(body.fingerprint) || !lib.text(body.fileId) || Number(body.confirmedCount) !== 1) throw lib.fail('confirm_required', 'Separately confirm this exact QR file and acknowledge that printed codes may be affected.', 400);
  if (!lib.text(body.program) || !lib.text(body.batch) || !Number.isInteger(Number(body.row)) || Number(body.row) < 2) throw lib.fail('scope_required', 'Choose the exact program, batch and student row.', 400);
  let held;
  try { held = await lease.acquire('blogger_page_writes', 600000); }
  catch (_) { throw lib.fail('blogger_lock_unavailable', 'The shared QR/page lock is unavailable; nothing changed.', 503); }
  if (!held.ok) throw lib.fail('blogger_write_in_progress', 'Another page or QR operation is running; preview again later.', 409);
  try {
    const preview = await failedQrReview(body);
    if (preview.status !== 'candidate_only' || preview.fingerprint !== body.fingerprint || preview.fileId !== body.fileId) throw lib.fail('preview_changed', 'The QR, target, student or source changed; preview again before trashing.', 409);
    const history = await beginRunHistory('failed QR trash', body, {student:preview.student, fileId:preview.fileId, fileName:preview.fileName, target:preview.qrPageUrl, sourceLink:preview.sourceLink, fingerprint:preview.fingerprint, scannedTarget:preview.scannedTarget}, user);
    const tab = await readIntakeTab(), row = scopeRows(tab.rows, {program:body.program,batch:body.batch,rows:[Number(body.row)]})[0];
    if (!row || lib.text(row.qrFileId) !== preview.fileId || lib.text(row.qrPageUrl) !== preview.qrPageUrl || !/^SAVED$/i.test(lib.text(row.qrStatus)) || !lib.cellRange(intake.INTAKE_TAB, tab.columns, row.row, 'qrStatus')) throw lib.fail('qr_marker', 'The saved QR status or identity changed; no file was trashed.', 409);
    await writeCells({raw:intakeCells(tab.columns, row.row, {qrStatus:'REVIEW - QR trash in progress'}), typed:[]});
    const marked = (await readIntakeTab()).rows.find(r => r.row === row.row);
    if (!marked || !/^REVIEW\b/i.test(lib.text(marked.qrStatus)) || lib.text(marked.qrFileId) !== preview.fileId || lib.text(marked.qrPageUrl) !== preview.qrPageUrl) throw lib.fail('qr_marker_uncertain', 'The pre-trash marker could not be verified; no Drive trash request was made.', 503);
    const current = await failedQrReview(body, {afterMarker:true});
    // The marker is intentionally ignored only for the second identity check;
    // the fingerprint must still match the original preflight.
    if (current.status !== 'candidate_only' || current.fingerprint !== body.fingerprint) throw lib.fail('preview_changed', 'QR evidence changed after the marker; no Drive trash request was made.', 409);
    await requireActiveLease(held, 'qr_lease_lost', 'The QR lock was lost; the marker remains REVIEW. Inspect Drive before retrying.');
    let responseError = null;
    try { await via('drive','trash',preview.fileId); }
    catch (e) { responseError = e; }
    let trashed = false, readVerified = false;
    try {
      const meta = await via('drive','get',`/drive/v3/files/${encodeURIComponent(preview.fileId)}?fields=id,trashed&supportsAllDrives=true`);
      readVerified = Boolean(meta && String(meta.id) === preview.fileId && typeof meta.trashed === 'boolean');
      trashed = readVerified && meta.trashed === true;
    } catch (_) {}
    if (!trashed) {
      await finishRunHistory(history, {status:'uncertain', fileId:preview.fileId, reason:responseError ? shortSaid(responseError) : 'Drive did not confirm trash; inspect before retrying', qrChanged:readVerified ? false : null});
      return {status:'uncertain', fileId:preview.fileId, row:row.row, reason:'Drive did not confirm trash; REVIEW remains set. Inspect before retrying.'};
    }
    await writeCells({raw:intakeCells(tab.columns, row.row, {qrStatus:'TRASHED'}), typed:[]});
    const final = (await readIntakeTab()).rows.find(r => r.row === row.row);
    if (!final || lib.text(final.qrStatus) !== 'TRASHED' || lib.text(final.qrFileId) !== preview.fileId) {
      await finishRunHistory(history, {status:'uncertain', fileId:preview.fileId, reason:'Drive trash verified but roster status read-back failed', qrChanged:true});
      return {status:'uncertain', fileId:preview.fileId, row:row.row, reason:'Drive trash was verified but the workbook status could not be verified.'};
    }
    await finishRunHistory(history, {status:'trashed', verified:true, fileId:preview.fileId, qrChanged:true, responseError:responseError ? shortSaid(responseError) : ''});
    return {status:'trashed', verified:true, fileId:preview.fileId, row:row.row, name:preview.student.fullName, note:'Drive trash was verified. The Blogger page was not changed; recovery from Drive trash is not guaranteed.'};
  } finally { try { await held.release(); } catch (_) {} }
}

async function failedQrInspect(body) {
  const number = Number(body.row);
  if (!lib.text(body.program) || !lib.text(body.batch) || !Number.isInteger(number) || number < 2) throw lib.fail('scope_required', 'Choose the exact program, batch and QR row.', 400);
  const tab = await readIntakeTab(), row = scopeRows(tab.rows, {program:body.program,batch:body.batch,rows:[number]})[0];
  if (!row || !lib.text(row.qrFileId) || !intake.isEmail(row.sourceEmail) || lib.text(row.result).toUpperCase() !== 'FAILED') throw lib.fail('qr_identity', 'Exactly one failed student and saved QR file are required.', 409);
  const history = (await store.list(RUN_HISTORY)).filter(h => h.kind === 'failed QR trash' && lib.normProgram(h.program) === lib.normProgram(row.program) && lib.sameBatch(h.batch, row.batch) && h.before && h.before.fileId === row.qrFileId && h.before.student && Number(h.before.student.row) === number).sort((a,b) => String(b.startedAt).localeCompare(String(a.startedAt)));
  const latest = history[0] || null;
  let meta = null;
  try { meta = await via('drive','get',`/drive/v3/files/${encodeURIComponent(row.qrFileId)}?fields=id,name,parents,description,trashed,mimeType&supportsAllDrives=true`); }
  catch (e) { if (e && e.fatal) throw e; }
  const exact = Boolean(meta && String(meta.id) === row.qrFileId && lib.text(meta.description) === lib.text(row.qrPageUrl) && typeof meta.trashed === 'boolean');
  let scanned = '', activeEvidence = false;
  if (exact && meta.trashed === false && lib.text(row.qrStatus) === 'REVIEW - QR trash in progress') {
    const current = await failedQrReview(body, {afterMarker:true});
    activeEvidence = current.status === 'candidate_only'; scanned = current.scannedTarget || '';
  }
  const marker = lib.text(row.qrStatus) === 'REVIEW - QR trash in progress';
  const eligible = Boolean(marker && latest && exact && (meta.trashed === true || activeEvidence));
  const fingerprint = hash({row:number, program:row.program, batch:row.batch, email:row.sourceEmail, fileId:row.qrFileId, target:row.qrPageUrl, status:row.qrStatus, meta, history:latest && latest.id, scanned});
  return {scope:{program:row.program,batch:row.batch}, student:studentBase(row), fileId:row.qrFileId, qrStatus:row.qrStatus, drive:meta ? {id:meta.id,name:meta.name,trashed:meta.trashed,description:meta.description} : null, history:latest, eligibleForResolution:eligible, fingerprint, note:'Read-only authenticated Drive inspection. It does not establish the earlier request outcome; any marker resolution is separate and explicit.'};
}
async function failedQrReconcile(body, user) {
  if (body.confirm !== true || !lib.text(body.fingerprint)) throw lib.fail('confirm_required', 'Confirm the exact QR and current Drive state before resolving a marker.', 400);
  let held;
  try { held = await lease.acquire('blogger_page_writes', 600000); }
  catch (_) { throw lib.fail('blogger_lock_unavailable', 'The shared QR/page lock is unavailable; nothing changed.', 503); }
  if (!held.ok) throw lib.fail('blogger_write_in_progress', 'Another page or QR operation is running.', 409);
  try {
    const review = await failedQrInspect(body);
    if (!review.eligibleForResolution || review.fingerprint !== body.fingerprint) throw lib.fail('review_changed', 'Drive, QR or history changed; the REVIEW marker stays set.', 409);
    const tab = await readIntakeTab(), row = scopeRows(tab.rows, {program:body.program,batch:body.batch,rows:[Number(body.row)]})[0];
    if (!row || row.qrFileId !== review.fileId || row.qrStatus !== 'REVIEW - QR trash in progress' || !lib.cellRange(intake.INTAKE_TAB, tab.columns, row.row, 'qrStatus')) throw lib.fail('qr_marker', 'The exact QR marker changed; nothing was written.', 409);
    const status = review.drive.trashed ? 'TRASHED' : 'SAVED';
    await writeCells({raw:intakeCells(tab.columns, row.row, {qrStatus:status}), typed:[]});
    const final = (await readIntakeTab()).rows.find(r => r.row === row.row);
    if (!final || final.qrFileId !== review.fileId || final.qrStatus !== status) throw lib.fail('qr_marker_uncertain', 'The marker read-back failed; inspect before retrying.', 503);
    await finishRunHistory(review.history.id, {...(review.history.outcome || {}), status:review.drive.trashed ? 'trashed' : 'active', previousStatus:review.history.outcome && review.history.outcome.status || '', verified:true, fileId:review.fileId, qrChanged:review.drive.trashed, resolution:{at:new Date().toISOString(), by:lib.text(user && user.email), note:'Staff confirmed current Drive state; earlier request outcome remains unknown'}});
    return {status, verified:true, fileId:review.fileId, note:'Current Drive state verified and marker reconciled. This does not prove the earlier request outcome; no Drive file was changed.'};
  } finally { try { await held.release(); } catch (_) {} }
}

/* One page per confirmed request. The browser may send further selected rows,
   but never retries an uncertain response. Every request re-plans under the
   shared page lock, takes a durable backup and leaves QR files untouched. */
async function failedPageDelete(body, user) {
  if (body.confirm !== true || !lib.text(body.fingerprint) || !Number.isInteger(Number(body.confirmedCount)) || Number(body.confirmedCount) < 1) {
    throw lib.fail("preview_required", "Preview and explicitly confirm the selected failed pages first.", 400);
  }
  if (!lib.text(body.program) || !lib.text(body.batch) || !Number.isInteger(Number(body.row)) || Number(body.row) < 2) {
    throw lib.fail("scope_required", "Choose a program, batch and student row.", 400);
  }
  const historyId = await beginRunHistory("failed page deletion", body, {
    student: { row: Number(body.row) }, confirmedCount: Number(body.confirmedCount)
  }, user);
  const review = await failedPagesReview({ program: body.program, batch: body.batch, row: body.row });
  const candidate = review.rows[0];
  if (!candidate || candidate.status !== "verified_for_delete" || candidate.fingerprint !== body.fingerprint) {
    const outcome = { status: "skipped", reason: "The student, result or page no longer passes the confirmed preview; nothing was deleted.", row: Number(body.row) };
    await finishRunHistory(historyId, outcome);
    return outcome;
  }
  // Save the verified identity in the durable intent before touching the page.
  try {
    const updated = await store.update(RUN_HISTORY, historyId, { before: {
      student: { row: candidate.row, name: candidate.fullName, email: candidate.email }, result: candidate.result,
      grade: candidate.grade, pageId: candidate.pageId, title: candidate.title, url: candidate.url,
      confirmedCount: Number(body.confirmedCount)
    } });
    if (!updated) throw new Error("missing history record");
    const saved = await store.get(RUN_HISTORY, historyId);
    if (!saved || !saved.before || saved.before.pageId !== candidate.pageId) throw new Error("history read-back failed");
  } catch (_) { throw lib.fail("history_unavailable", "The deletion intent could not be verified; no page was deleted.", 503); }
  const page = await getPage(candidate.pageId);
  const versionHash = crypto.createHash("sha256").update(JSON.stringify({ title: page.title, url: page.url, status: page.status, content: page.content })).digest("hex");
  if (versionHash !== candidate.pageVersionHash) {
    const outcome = { status: "skipped", reason: "Page changed since the safety check.", row: candidate.row };
    await finishRunHistory(historyId, outcome);
    return outcome;
  }
  const backup = await savePageBackup(page, user && user.email, "before-failed-page-deletion");
  const savedBackup = backup && await store.get(BACKUP_BODIES, backup.id).catch(() => null);
  const savedMetadata = backup && await store.get(BACKUPS, backup.id).catch(() => null);
  if (!backup || !savedBackup || !savedMetadata || String(savedMetadata.pageId) !== candidate.pageId ||
      String(savedBackup.pageId) !== candidate.pageId || savedBackup.content !== page.content) {
    await finishRunHistory(historyId, { status: "skipped", reason: "A verified backup could not be saved; nothing was deleted." });
    return { status: "skipped", row: candidate.row, reason: "A verified backup could not be saved; nothing was deleted." };
  }
  let attempted = false;
  try {
    const checkedAgain = (await failedPagesReview({ program: body.program, batch: body.batch, row: candidate.row })).rows[0];
    if (!checkedAgain || checkedAgain.status !== "verified_for_delete" || checkedAgain.fingerprint !== body.fingerprint) {
      await finishRunHistory(historyId, { status: "skipped", reason: "Result or page changed after backup; nothing was deleted.", backupId: backup.id });
      return { status: "skipped", row: candidate.row, reason: "Result or page changed after backup; nothing was deleted." };
    }
    const tab = await readIntakeTab();
    const row = scopeRows(tab.rows, { program: body.program, batch: body.batch, rows: [candidate.row] })[0];
    if (!row || String(row.pageId || "") !== candidate.pageId || lib.text(row.result).toUpperCase() !== "FAILED" ||
        lib.text(row.grade) !== candidate.grade || lib.normEmail(row.sourceEmail) !== lib.normEmail(candidate.email) ||
        /^(REVIEW|CREATING|DELETED)\b/i.test(lib.text(row.pageStatus)) || !lib.cellRange(intake.INTAKE_TAB, tab.columns, candidate.row, "pageStatus")) {
      await finishRunHistory(historyId, { status: "skipped", reason: "The saved result or page link changed; nothing was deleted.", backupId: backup.id });
      return { status: "skipped", row: candidate.row, reason: "The saved result or page link changed; nothing was deleted." };
    }
    await writeCells({ raw: intakeCells(tab.columns, candidate.row, { pageStatus: "REVIEW - failed page deletion in progress" }), typed: [] });
    const marked = (await readIntakeTab()).rows.find(r => r.row === candidate.row);
    if (!marked || !/^REVIEW\b/i.test(lib.text(marked.pageStatus)) || String(marked.pageId || "") !== candidate.pageId ||
        lib.text(marked.result).toUpperCase() !== "FAILED" || lib.text(marked.grade) !== candidate.grade) throw new Error("Could not verify the pre-delete review mark");
    const latest = await getPage(candidate.pageId);
    const latestHash = crypto.createHash("sha256").update(JSON.stringify({ title: latest.title, url: latest.url, status: latest.status, content: latest.content })).digest("hex");
    if (latestHash !== candidate.pageVersionHash) throw new Error("Page changed after backup; no deletion attempted");
    attempted = true;
    await deletePage(candidate.pageId);
    let absent = false;
    try { await getPage(candidate.pageId); }
    catch (e) { if (e && e.status === 404) absent = true; else throw e; }
    if (!absent) throw new Error("Deletion response was received but the page is still readable");
    await writeCells({ raw: intakeCells(tab.columns, candidate.row, { pageStatus: "Deleted" }), typed: [] });
    const recorded = (await readIntakeTab()).rows.find(r => r.row === candidate.row);
    if (!recorded || String(recorded.pageId || "") !== candidate.pageId || !/^deleted$/i.test(lib.text(recorded.pageStatus))) throw new Error("Deletion was verified but the roster status could not be verified");
    await finishRunHistory(historyId, { status: "deleted", verified: true, pageId: candidate.pageId, backupId: backup.id, qrChanged: false });
    return { status: "deleted", verified: true, row: candidate.row, name: candidate.fullName, pageId: candidate.pageId, backupId: backup.id, qrChanged: false };
  } catch (e) {
    const status = attempted ? "uncertain" : "skipped";
    await finishRunHistory(historyId, { status, attempted, reason: shortSaid(e), pageId: candidate.pageId, backupId: backup.id, qrChanged: false });
    return { status, row: candidate.row, name: candidate.fullName, pageId: candidate.pageId, reason: shortSaid(e), qrChanged: false };
  }
}

/* Makes room for one more row in a tab. */
async function growGrid(title, row) {
  try { await via("sheets", "grid", title, row, 1); }
  catch (e) { throw sheetsError(e, `Making room in the ${title} tab failed`, title); }
}

async function bloggerPreview(body) {
  if (body.prepare !== true && (!lib.text(body.program) || !lib.text(body.batch))) throw lib.fail("scope_required", "Choose a program and batch before previewing Blogger.", 400);
  if (body.prepare !== true) await sequentialCohort(body, 3, { exact: true });
  const plan = await bloggerPlan(body.prepare === true ? body : { ...body, safePhase3: true });
  /* Missing or unreadable posters are skipped and shown before any write. */
  const missing = plan.items
    .filter(i => (i.action !== "skip" || i.posterMissing) && !lib.text(i.student && i.student.posterUrl))
    .map(i => ({
      row: i.row, fullName: i.fullName, email: i.email, program: i.program,
      reason: body.prepare === true ? "no poster link in the tab" : "no poster found in the provided Google Drive link; not updated"
    }));
  const unreadable = plan.items
    .filter(i => (i.action !== "skip" || i.posterMissing) && lib.text(i.student && i.student.posterUrl) && i.pictureFrom !== "poster")
    .map(i => ({ row: i.row, fullName: i.fullName, posterUrl: i.student.posterUrl,
      reason: body.prepare === true ? "poster link cannot be opened" : "the poster link cannot be opened; not updated" }));
  /* What would be written on each page, before it is written: the number,
     the grade, the password and the picture, with the dates of the batch. A
     preview is read before 300 pages are touched, and a count of "27 to
     update" says nothing about the numbers that are about to change. */
  const fields = new Map();
  for (const item of plan.items) {
    if (item.action === "skip") continue;
    const password = pagePassword(item.student, item.update, plan.settings);
    fields.set(item.row, lib.previewFields(item.student, {
      membershipNo: lib.text(item.student && item.student.certNumber),
      finalGrade: lib.formatGrade(item.student && item.student.grade),
      password,
      pictureFrom: item.pictureFrom,
      since: item.since,
      until: item.until
    }));
  }
  /* The picture the page would show, small, so the face is checked before a
     run and not after it. The link is the same one the page gets, asked for a
     thumbnail size: nothing new is written, and nothing has to be opened. */
  const pictures = new Map(plan.items.map(item => [item.row, smallPicture(item.picture && item.picture.url)]));
  const items = plan.items.map(item => ({ ...bloggerItem(item), pictureUrl: pictures.get(item.row) || "", pictureKind: item.pictureFrom || "",
    previewFingerprint: body.prepare !== true && ['update','create'].includes(item.action) ? phase3Fingerprint(item) : "" }));
  return {
    dryRun: true, scope: { program: lib.text(body.program), batch: lib.text(body.batch) }, counts: plan.counts, items,
    missingPosters: missing, unreadablePosters: unreadable,
    fields: Array.from(fields.entries()).map(([row, list]) => ({ row, list }))
  };
}

/* ---------- what the run would change, field by field ----------

   A page that has a picture but no grade is not "done", and a page whose
   password is right but whose name changed is not "unchanged". The run touches
   nine things on a page; this is the list of all nine, per passer, read before
   anything is written, with what the page says now and what it would say after.

   Nothing here writes. The plan itself is what the run uses, so the answer of
   this card and the work of the next press cannot disagree — the password, the
   dates and the picture all come from the same place. */

/* Every place a page carries a value, in the order the page shows them. */
function pageFieldsOf(row, item, page, settings) {
  const onPage = page ? lib.readPageFields(page.content) : null;
  const heading = lib.text(item.programName);
  const grade = lib.formatGrade(row.grade, row.gradeScale) || lib.text(row.grade);
  const number = lib.text(item.student && item.student.certNumber) || lib.text(row.certNumber);
  const password = pagePassword(row, item.update, settings);
  const titleSizeReady = Boolean(page && lib.hasPageDisplayStyle(page.content));
  const pictureSizeReady = Boolean(page && lib.hasCompactStudentImage(page.content));
  const wanted = {
    name: row.displayName || "",
    program: heading,
    membershipNo: number,
    finalGrade: grade,
    password,
    picture: item.picture ? item.picture.url : "",
    pageTitleSize: "20–24 px",
    pictureDisplaySize: "max 240 px",
    since: item.since || "",
    validUntil: item.until || "",
    dateOfMembership: item.since || ""
  };
  /* What the page has now, in the same words, so the two lines can be read
     side by side instead of guessed at. */
  const now = {
    name: onPage ? onPage.name : "",
    program: onPage ? onPage.program : "",
    membershipNo: onPage ? onPage.membershipNo : "",
    finalGrade: onPage ? onPage.finalGrade : "",
    password: onPage ? onPage.password : "",
    picture: onPage ? onPage.photo : "",
    pageTitleSize: titleSizeReady ? "20–24 px" : "current theme size",
    pictureDisplaySize: pictureSizeReady ? "max 240 px" : "current display size",
    since: onPage ? onPage.since : "",
    validUntil: onPage ? onPage.validUntil : "",
    dateOfMembership: onPage ? onPage.dateOfMembership : ""
  };
  /* A picture is the same file, whatever its =w — a poster does not change
     its face because the link asks for another size. The width is a separate
     question, and it is asked the same way: a page written when the picture
     was asked for at 400 is a page whose picture is blurry on a phone, so the
     width alone is enough to send it back through the run. */
  const same = (key) => {
    if (!page) return false;
    if (key === "picture") {
      const a = lib.normalizePhoto(now.picture, photoWidth()).url;
      const b = lib.normalizePhoto(wanted.picture, photoWidth()).url;
      if (!a || a !== b) return false;
      /* The same file at the size the run writes now: nothing to do. At the
         old size: the page has to be written again, even though the face is
         the same. */
      return lib.photoWidthOf(now.picture) === photoWidth();
    }
    if (!String(wanted[key] || "").trim()) return true; /* nothing to write */
    return String(now[key] || "").trim() === String(wanted[key] || "").trim();
  };
  const list = [
    { key: "name", label: "NAME", value: wanted.name, now: now.name, changed: !same("name") },
    { key: "program", label: "CERTIFICATION PROGRAM", value: wanted.program, now: now.program, changed: !same("program") },
    { key: "membershipNo", label: "MEMBERSHIP NUMBER", value: wanted.membershipNo, now: now.membershipNo, changed: !same("membershipNo") },
    { key: "finalGrade", label: "FINAL GRADE", value: wanted.finalGrade, now: now.finalGrade, changed: !same("finalGrade") },
    { key: "password", label: "PASSWORD", value: wanted.password, now: now.password, changed: !same("password") },
    { key: "picture", label: "PICTURE", value: wanted.picture, now: now.picture, changed: !same("picture") },
    { key: "pageTitleSize", label: "PAGE TITLE SIZE", value: wanted.pageTitleSize, now: now.pageTitleSize, changed: !titleSizeReady },
    { key: "pictureDisplaySize", label: "PICTURE DISPLAY SIZE", value: wanted.pictureDisplaySize, now: now.pictureDisplaySize, changed: !pictureSizeReady },
    { key: "since", label: "SINCE", value: wanted.since, now: now.since, changed: !same("since") },
    { key: "validUntil", label: "VALID UNTIL", value: wanted.validUntil, now: now.validUntil, changed: !same("validUntil") },
    { key: "dateOfMembership", label: "DATE OF MEMBERSHIP", value: wanted.dateOfMembership, now: now.dateOfMembership, changed: !same("dateOfMembership") }
  ];
  /* What the plan itself already worked out for an existing page: the fields
     it would rewrite. Used as a second pair of eyes, never as the only one. */
  const planFields = (item.fields || []).map(x => String(x).toLowerCase());
  const planTouched = (key) => planFields.some(f =>
    f === key.toLowerCase() || (key === "picture" && f === "picture") ||
    (key === "membershipNo" && f === "membership number") ||
    (key === "finalGrade" && f === "final grade") ||
    (key === "dateOfMembership" && f === "date of membership"));
  for (const f of list) if (!page) f.changed = Boolean(f.value);
  else if (!f.changed && planTouched(f.key) && f.value) f.changed = false;
  return { list, onPage, wanted };
}

async function bloggerDetails(body) {
  const tab = await readIntakeTab();
  const scope = scopeRows(tab.rows, body);
  const passers = scope.filter(r => intake.resultOf(r, intake.PASSING_GRADE) === "PASSED");
  const plan = passers.length ? await bloggerPlan({ ...body, rows: passers.map(r => r.row) }) : { items: [], settings: {} };
  const byRow = new Map(plan.items.map(i => [i.row, i]));
  const rows = [];
  for (const row of passers) {
    const item = byRow.get(row.row) || { student: row, notes: [] };
    const page = item.page || null;
    const { list, onPage } = pageFieldsOf(row, item, page, plan.settings || {});
    const changes = list.filter(f => f.changed).map(f => f.label);
    rows.push({
      row: row.row,
      fullName: row.displayName || row.fullName || "",
      email: row.sourceEmail || "",
      program: lib.text(row.program),
      batch: lib.text(row.batch),
      action: item.action || "",
      pageId: item.pageId || lib.text(row.pageId),
      url: item.url || lib.text(row.liveUrl),
      /* every field, with the page's value beside it */
      fields: list,
      /* the ones that would be written — the whole answer to "what is left" */
      changes,
      changeCount: changes.length,
      /* what the page cannot be given, and why */
      notes: item.notes || [],
      onPage: onPage ? { picture: onPage.photo, name: onPage.name, program: onPage.program } : null
    });
  }
  const dirty = rows.filter(r => r.changeCount > 0);
  return {
    program: lib.text(body.program),
    batch: lib.text(body.batch),
    total: rows.length,
    rows,
    /* the order the work should be done in: most left to do first */
    toUpdate: dirty.length,
    ready: rows.length - dirty.length,
    fields: [
      "NAME", "CERTIFICATION PROGRAM", "MEMBERSHIP NUMBER", "FINAL GRADE",
      "PASSWORD", "PICTURE", "PAGE TITLE SIZE", "PICTURE DISPLAY SIZE", "SINCE", "VALID UNTIL", "DATE OF MEMBERSHIP"
    ],
    note: "every field the run would write, with what the page says now; nothing is written here"
  };
}

/* ---------- what is still missing on the pages of a whole program ----------

   The question the owner actually asks is not "did the batch run?", it is
   "which page still does not show the photo, the password, the grade?" — one
   student at a time, for a whole program, across every batch of it. This reads
   each page and says, per field, what the workbook wants and what the page
   says now. It writes nothing and touches no page; the repair is the same
   Preview-then-Update Blogger the staff already use.

   The fields are the ones whose absence is visible to a passer: the picture,
   the password they type, the grade, the number, the name, the dates. The two
   layout fields (title size, picture size) are left out: a page written before
   the style was added is not "not updated" in any way a passer can see, and
   counting it would bury the ones that matter. */

const SCAN_LIMIT = 40;   /* pages per press: Blogger is read one page at a time */
const SCAN_FIELDS = ["picture", "password", "finalGrade", "membershipNo", "name", "since", "validUntil"];
const SCAN_LABEL = {
  picture: "PHOTO", password: "PASSWORD", finalGrade: "FINAL GRADE",
  membershipNo: "MEMBERSHIP NUMBER", name: "NAME", since: "SINCE", validUntil: "VALID UNTIL"
};

/* A picture is the same picture when it is the same file, whatever size the
   link asks for; a page that shows another poster is not updated, and a page
   that shows the 2x2 has no poster on it at all. */
function pictureMatches(nowUrl, wantedUrl) {
  const nowId = intake.driveFileId(nowUrl);
  const wantId = intake.driveFileId(wantedUrl);
  return nowId === wantId;   /* both empty counts as the same: nothing to write */
}

/* The pages of a program (and, when given, of one batch), field by field.
   `limit` pages per request, `from` where to start: a program is a thousand
   passers, and Blogger is read one page at a time. */
async function missingFields(body) {
  const tab = await readIntakeTab();
  const wb = await loadWorkbook();
  const settings = wb.settings;
  const program = lib.normProgram(body.program);
  const batch = lib.normBatch(body.batch);
  const all = scopeRows(tab.rows, { program: body.program, batch: body.batch })
    /* A page only exists for a passer who is not held back, and a failure is
       never on a public page: those rows answer for themselves and are not
       asked of Blogger. */
    .filter(row => !phase3PrivacyHold(row))
    .filter(row => intake.resultOf(row, intake.PASSING_GRADE) === "PASSED");
  const limit = Math.max(1, Math.min(SCAN_LIMIT, Number(body.limit) > 0 ? Number(body.limit) : SCAN_LIMIT));
  const from = Math.max(0, Math.floor(Number(body.from) || 0));
  const slice = all.slice(from, from + limit);
  const remaining = Math.max(0, all.length - from - slice.length);

  /* What BLOG UPDATES claims about each page. A row that says UPDATED is
     skipped by the pending run and hidden from the previews, so a page that is
     marked done and is not right is invisible work: this is the second half of
     the answer, and it is why the staff ask "hindi naupdate, hindi malinaw". */
  const marks = new Map(wb.updates.rows
    .filter(u => lib.text(u.pageId))
    .map(u => [String(lib.text(u.pageId)), u]));
  /* The Drive files this read has already asked about: a poster checked for one
     page is not asked again for the next, and the picture the read names is the
     one the press will write. There is no `shared` here on purpose: this read
     asks who may open a file and never opens one. */
  const scanState = { posters: new Map() };
  const rows = await runPages(slice, async (row) => {
    const pageId = lib.text(row.pageId);
    const base = {
      row: row.row, fullName: row.displayName || row.fullName || "", email: row.sourceEmail || "",
      program: lib.text(row.program), batch: lib.text(row.batch), pageId,
      url: lib.text(row.liveUrl), missing: [], fields: [], status: ""
    };
    if (!pageId) return { ...base, status: "NO PAGE", missing: ["page"], note: "no page id is linked to this row; the page may already exist and needs review" };
    let page;
    try { page = await getPage(pageId); }
    catch (e) {
      if (e && e.fatal) throw e;
      return { ...base, status: "UNREADABLE", missing: ["page"],
        note: (driveError(e, "Reading the page failed").message || String(e && e.message || e)).slice(0, 200) };
    }
    const onPage = lib.readPageFields(page.content);
    /* Only an accessible poster can satisfy Phase 3. A draft's 2x2 is not
       a substitute, even if it is the picture currently shown on the page. */
    const posterWanted = intake.driveFileId(row.posterUrl);
    let pictureWanted = "";
    let pictureNote = "";
    if (posterWanted) {
      const look = await pagePicture(row, scanState);
      if (look.from === "poster" && !look.note) pictureWanted = look.url;
      else pictureNote = "poster cannot be opened; this page cannot be updated until the poster is accessible";
    } else {
      pictureNote = "no poster found in the provided Google Drive link; this page cannot be updated";
    }
    const wanted = {
      /* The password the run would write, not another one: the Del-rule
         password of this student, and the batch password only when there is no
         number to make it from. */
      picture: pictureWanted, password: pagePassword(row, null, settings),
      finalGrade: lib.formatGrade(row.grade, row.gradeScale) || lib.text(row.grade),
      membershipNo: lib.text(row.certNumber), name: row.displayName || "",
      since: "", validUntil: ""
    };
    const dates = datesFor(lib.dateRowFor(row.program, row.batch, wb.dates.rows), settings);
    wanted.since = dates.since;
    wanted.validUntil = dates.until;
    const now = {
      picture: onPage.photo, password: onPage.password, finalGrade: onPage.finalGrade,
      membershipNo: onPage.membershipNo, name: onPage.name, since: onPage.since, validUntil: onPage.validUntil
    };
    const fields = [];
    for (const key of SCAN_FIELDS) {
      const want = lib.text(wanted[key]);
      if (!want) continue;   /* nothing to compare against is not a fault */
      const same = key === "picture"
        ? pictureMatches(now.picture, wanted.picture)
        : lib.text(now[key]).trim() === want.trim();
      fields.push({ key, label: SCAN_LABEL[key], wanted: want, now: lib.text(now[key]), ok: same });
      if (!same) base.missing.push(key);
    }
    /* A page whose picture is the 2x2 while the workbook names a poster is the
       owner's "hindi naupdate ang photo": said in its own words, not as a URL
       difference nobody can read. */
    if (pictureNote) {
      base.pictureProblem = pictureNote;
      if (!base.missing.includes("picture")) base.missing.push("picture");
    } else if (base.missing.includes("picture")) base.pictureProblem = "the page does not show the poster of the workbook";
    /* The same read answers the second half of the question: a poster that is
       on the page but that nobody else may open is a broken square, and a file
       that cannot even be asked about is not something to try to open. Only a
       picture that is the right one and closed is worth pressing "Open". */
    const onPagePic = await pictureOfPage(page.content);
    base.pictureFile = onPagePic.fileId || "";
    base.pictureOpen = onPagePic.unknown ? null : Boolean(onPagePic.open);
    base.pictureWhy = onPagePic.why || "";
    base.pictureClosed = Boolean(onPagePic.fileId) && base.pictureOpen === false && !base.missing.includes("picture");
    base.fields = fields;
    base.checked = true;
    base.status = base.missing.length ? "NOT UPDATED" : "UPDATED";
    /* The record and the page are two different things. When the record says
       done and the page says otherwise, that is said here, with the row of
       BLOG UPDATES that says it, so it can be cleared. */
    const mark = marks.get(String(pageId)) || null;
    base.recorded = mark ? lib.text(mark.status) : "";
    base.recordedAt = mark ? lib.text(mark.updatedAt) : "";
    base.recordedDone = Boolean(mark) && PHASE3_DONE_STATUSES.has(base.recorded.toUpperCase());
    base.recordedWrong = base.recordedDone && base.status === "NOT UPDATED";
    return base;
  });

  const clean = rows.filter(r => r && r.checked);
  return {
    program: lib.text(body.program), batch: lib.text(body.batch),
    total: all.length, checked: clean.length, from, nextFrom: from + slice.length, remaining,
    done: remaining === 0,
    updated: clean.filter(r => r.status === "UPDATED").length,
    notUpdated: clean.filter(r => r.status === "NOT UPDATED").length,
    noPage: rows.filter(r => r && r.status === "NO PAGE").length,
    unreadable: rows.filter(r => r && r.status === "UNREADABLE").length,
    /* The pictures a reader cannot open: the right picture on the page, and a
       file only the workshop may open. One read answers both questions. */
    closed: clean.filter(r => r.pictureClosed).length,
    /* Pages the workbook calls done that are not done: the record to clear. */
    recordedWrong: clean.filter(r => r.recordedWrong).length,
    recordedPageIds: [...new Set(clean.filter(r => r.recordedWrong).map(r => r.pageId))],
    closedFiles: [...new Set(clean.filter(r => r.pictureClosed).map(r => r.pictureFile))],
    /* Which batch is behind: the owner runs Update Blogger a batch at a time,
       so the answer has to say which batch to run. */
    byBatch: [...clean.reduce((m, r) => {
      const key = `${lib.text(r.program)}|${lib.text(r.batch)}`;
      if (!m.has(key)) m.set(key, { program: r.program, batch: r.batch, pages: 0, updated: 0, notUpdated: 0, missing: {}, missingLabels: [] });
      const g = m.get(key);
      g.pages += 1;
      if (r.status === "UPDATED") g.updated += 1; else g.notUpdated += 1;
      if (r.pictureClosed) g.closed = (g.closed || 0) + 1;
      for (const field of r.missing || []) {
        g.missing[field] = (g.missing[field] || 0) + 1;
        if (!g.missingLabels.includes(SCAN_LABEL[field] || field)) g.missingLabels.push(SCAN_LABEL[field] || field);
      }
      return m;
    }, new Map()).values()].sort((a, b) =>
      String(b.notUpdated - a.notUpdated) || String(a.batch).localeCompare(String(b.batch))),
    /* how many pages are missing each thing, the way the owner counts it */
    byField: SCAN_FIELDS.reduce((out, key) => {
      out[key] = { label: SCAN_LABEL[key], count: clean.filter(r => (r.missing || []).includes(key)).length };
      return out;
    }, {}),
    rows: rows.filter(Boolean),
    note: "nothing was written and no page was touched: this is what each page still misses"
  };
}

/* Clearing a "done" mark the page itself contradicts.

   The staff's report — "may mga hindi naupdate pero hindi malinaw" — is this:
   BLOG UPDATES says UPDATED for a page that still misses the grade, the number
   or the picture. A pending run skips an UPDATED row and the previews hide it,
   so the work becomes invisible and a press of Update Blogger writes nothing.
   The repair is not a guess: the page was read, field by field, and it says
   what is missing. The mark is set back to "NOT RUN" — never "UPDATED" — so the
   next Preview names the page and the next run writes it. No page is touched.
   The mark of a page the read found right is left exactly as it is. */
async function recordsClear(body, user) {
  const pageIds = (Array.isArray(body.pageIds) ? body.pageIds : []).map(id => lib.text(id)).filter(Boolean);
  if (!pageIds.length) {
    throw lib.fail("no_pages", "No page was named: press Check first, then clear the marks it found wrong.", 400);
  }
  const wb = await loadWorkbook();
  const wanted = new Set(pageIds.map(String));
  const rows = wb.updates.rows.filter(u => wanted.has(String(lib.text(u.pageId))));
  const raw = [];
  for (const u of rows) {
    raw.push(...cellsFor(lib.TABS.updates, wb.updates.columns, u.row, { status: "NOT RUN", updatedAt: "" }));
  }
  if (raw.length) {
    await writeCells({ raw, typed: [] });
    await appendLog(user, "RECORDS", `${rows.length} page(s) were marked done by the workbook and cleared to NOT RUN`);
  }
  return {
    cleared: rows.length,
    pages: rows.map(u => ({ pageId: lib.text(u.pageId), email: lib.text(u.email), was: lib.text(u.status) })),
    note: "the rows are marked NOT RUN again, so the next Preview names them; no page was written"
  };
}

/* Opening the pictures a read already found closed: the file ids, and nothing
   else. No page is read and no page is written, so a second press on the same
   files does the work once and says so. */
async function picturesOpen(body, user) {
  const ids = (Array.isArray(body.fileIds) ? body.fileIds : [])
    .map(id => lib.text(id)).filter(id => /^[A-Za-z0-9_-]{10,}$/.test(id)).slice(0, 40);
  if (!ids.length) throw lib.fail("no_files", "No picture was named: press Check first, then open the pictures it found.", 400);
  const opened = [];
  const failed = [];
  await runPages(ids, async (id) => {
    try {
      await via("drive", "share", id);
      opened.push(id);
    } catch (e) {
      if (e && e.fatal) throw e;
      failed.push({ fileId: id, why: (driveError(e, "Opening the picture to anyone with the link failed").message || "").slice(0, 200) });
    }
  });
  await appendLog(user, "PICTURES", `${opened.length} picture(s) opened to anyone with the link` + (failed.length ? `; ${failed.length} failed` : ""));
  return {
    opened, failed,
    note: "the pictures are open; the pages were not rewritten, so open a page and press Ctrl+F5 to see it"
  };
}

/* ---------- the pictures of a batch that a reader cannot open ----------

   The owner's report: pages whose picture is a broken square. The page carries
   the poster, the workbook says READY, and a stranger's browser gets nothing,
   because the file lives in a folder only the workshop can open. READY always
   meant "the workshop can open it" — this says the second thing, per student,
   and opens the file when the staff press the repair.

   Reading writes nothing and touches no page: it asks Drive who may open the
   picture that is already on the page. The repair adds "anyone with the link"
   and leaves the page exactly as it is — no HTML is rewritten, no picture is
   swapped, so a page that already works cannot be broken by it. */

const SHARE_LIMIT = 40;   /* pictures per press: Drive asks one file at a time */

/* One line of the report, so the four places that push one cannot drift. */
function pictureLine(row, pageId, extra) {
  return {
    row: row.row, fullName: row.displayName || row.fullName, email: row.sourceEmail,
    pageId: lib.text(pageId), url: "", status: "", shared: false, why: "",
    ...extra
  };
}

/* A batch is three hundred passers, so the press walks it a page at a time:
   `from` says where this request starts, and the answer says what is left.
   Reading is done together for the whole page before anything is opened, so
   the slow part (Drive asked one file at a time) costs one round per picture. */
async function sharePictures(body, user) {
  const dryRun = body.apply !== true;
  const plan = await bloggerPlan({ ...body, prepare: true, publish: false });
  /* Who has a page, and so who has a picture that may be broken: the row of the
     tab may name it, and a page found on the blog counts too. */
  const passers = plan.items.filter(i => lib.text(i.pageId || (i.student && i.student.pageId)));
  const limit = Math.max(1, Math.min(SHARE_LIMIT, Number(body.limit) > 0 ? Number(body.limit) : SHARE_LIMIT));
  const from = Math.max(0, Math.floor(Number(body.from) || 0));
  const slice = passers.slice(from, from + limit);
  const remaining = Math.max(0, passers.length - from - slice.length);

  /* What each page of this slice shows. A page that cannot be read is reported,
     never counted as fine. */
  const read = await runPages(slice, async (item) => {
    const pageId = lib.text(item.pageId || item.student.pageId);
    /* The poster the workbook names for this student: the page is "updated"
       when this file is the one it shows. Without this, an open picture of an
       old poster or of the 2x2 stand-in looked exactly like a finished page. */
    const wanted = lib.text(item.student && item.student.posterUrl);
    const posterId = intake.driveFileId(wanted);
    if (!pageId) return { item, pageId: "", picture: null, posterId, wanted };
    try {
      const page = item.page || await getPage(pageId);
      return { item, pageId, page, picture: await pictureOfPage(page.content), posterId, wanted };
    } catch (e) {
      if (e && e.fatal) throw e;
      return { item, pageId, error: e, posterId, wanted };
    }
  });

  const items = [];
  /* Reading is finished for the whole slice before the first file is opened:
     a half-read batch must not leave a half-fixed one behind. */
  for (const entry of read) {
    const row = entry.item.student;
    const url = (entry.page && lib.text(entry.page.url)) || entry.item.url || "";
    if (entry.error) {
      items.push(pictureLine(row, entry.pageId, { url, status: "ERROR",
        why: `the page could not be read: ${String(entry.error && entry.error.message || entry.error).slice(0, 160)}` }));
      continue;
    }
    if (!entry.pageId) continue;
    const picture = entry.picture || {};
    if (!picture.fileId) {
      items.push(pictureLine(row, entry.pageId, { url, status: "NO PICTURE", why: picture.why }));
      continue;
    }
    /* A picture whose owner cannot even be read is not something to try to
       open: Drive would refuse the share for the same reason it refused the
       read, and a file that is gone cannot be made public. Said as it is. */
    if (picture.unknown) {
      items.push(pictureLine(row, entry.pageId, { url, fileId: picture.fileId, status: "ERROR",
        why: picture.why, needsUpdate: true }));
      continue;
    }
    /* Is the picture on the page the poster this student has in the workbook?
       A page that still shows the 2x2 stand-in, or an older poster, is not
       updated — and opening that file to anyone would not put the right face on
       the page. It is said plainly, and the repair for it is Delete-and-Update
       Blogger, which rewrites the page. */
    const showsPoster = Boolean(entry.posterId) && picture.fileId === entry.posterId;
    if (!showsPoster) {
      items.push(pictureLine(row, entry.pageId, { url, fileId: picture.fileId,
        pictureUrl: smallPicture(picture.url), status: "NEEDS UPDATE", shared: Boolean(picture.open),
        needsUpdate: true,
        why: entry.posterId
          ? "the page does not show the poster saved in the workbook yet: press Update Blogger (Preview first) to put it there"
          : "the workbook has no poster link for this student, so the page shows the 2x2 picture: save the poster on No poster, then Update Blogger" }));
      continue;
    }
    /* A picture anyone may already open is left alone by an apply: only the
       closed ones are opened, so a second press writes nothing. */
    items.push(pictureLine(row, entry.pageId, { url, fileId: picture.fileId,
      pictureUrl: smallPicture(picture.url),
      status: picture.open ? "OPEN" : (dryRun ? "NOT SHARED" : "PENDING"),
      shared: Boolean(picture.open), why: picture.why }));
  }

  let fixed = 0;
  if (!dryRun) {
    const closed = items.filter(i => i.status === "PENDING" && i.fileId);
    await runPages(closed, async (line) => {
      try {
        await via("drive", "share", line.fileId);
        line.status = "SHARED";
        line.shared = true;
        line.why = "";
        fixed += 1;
      } catch (e) {
        if (e && e.fatal) throw e;
        line.status = "FAILED";
        line.shared = false;
        line.why = (driveError(e, "Opening the picture to anyone with the link failed").message || "").slice(0, 200);
      }
    });
  }
  /* A picture that was already open is OPEN; one that was just opened says so. */
  for (const line of items) {
    if (line.status === "PENDING") line.status = line.shared ? "SHARED" : "FAILED";
    else if (line.status === "NOT SHARED" && line.shared) line.status = "OPEN";
  }

  const broken = items.filter(i => !i.shared && i.status !== "NO PICTURE" && !i.needsUpdate).length;
  const needsUpdate = items.filter(i => i.needsUpdate).length;
  const updated = items.filter(i => i.status === "OPEN" || i.status === "SHARED" || (i.shared && !i.needsUpdate)).length;
  if (!dryRun) {
    await appendLog(user, "PICTURES", `${fixed} picture(s) opened to anyone with the link` +
      (broken ? `; ${broken} still closed` : ""));
  }
  return {
    dryRun, program: lib.text(body.program), batch: lib.text(body.batch),
    total: passers.length, checked: items.length, from, nextFrom: from + slice.length,
    remaining, done: remaining === 0,
    fixed, broken, needsUpdate, updated,
    open: items.filter(i => i.shared).length,
    items,
    note: dryRun
      ? "nothing was written and no page was touched: this says, per student, whether the page shows the poster and who may open it"
      : "the pictures that were closed are open; the pages were not rewritten, so open a page and press Ctrl+F5 to see it"
  };
}

/* ---------- page copies (backup and restore) ---------- */

/* A copy of a page is kept in the Control Center database before the page is
   changed or deleted, and by hand from the Pages tab. Two collections keep
   the list light: blogger_page_backup holds one small row of details per
   copy, blogger_page_backup_body holds the HTML of that copy under the same
   id. The copy holds what the page shows (name, program, grade, membership
   number, password), never more, and is reachable only through the admin
   route like everything else here. */
const BACKUPS = "blogger_page_backup";
const BACKUP_BODIES = "blogger_page_backup_body";
const BACKUP_KEEP = 10;         /* copies kept per page */
const BACKUP_MAX = 20;          /* pages per request */

/* The ids of the copies of one page, newest first. On Supabase the query
   asks only for the ids, so the HTML is never pulled to count or prune. */
async function backupIdsFor(pageId, limit) {
  if (supa.enabled()) {
    try {
      const rows = await supa.request(
        `collection=eq.${supa.enc(BACKUPS)}&select=id&data->>pageId=eq.${supa.enc(pageId)}&order=seq.asc&limit=${Math.max(1, Math.floor(limit) || 1)}`
      );
      return Array.isArray(rows) ? rows.map(r => String(r.id)) : [];
    } catch (_) { /* fall through to the local list */ }
  }
  const all = await store.list(BACKUPS);
  return all.filter(b => String(b.pageId) === String(pageId))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))
    .slice(0, limit)
    .map(b => String(b.id));
}

async function pruneBackups(pageId) {
  try {
    const ids = await backupIdsFor(pageId, BACKUP_KEEP + 10);
    for (const id of ids.slice(BACKUP_KEEP)) {
      await store.remove(BACKUP_BODIES, id);
      await store.remove(BACKUPS, id);
    }
  } catch (_) { /* the copies simply pile up a little */ }
}

/* The copy is stored best-effort: a database that is unreachable must never
   stop the run that is happening. The caller is told when it got nothing. */
async function savePageBackup(page, by, reason) {
  try {
    const content = String((page && page.content) || "");
    const pageId = String((page && page.id) || "");
    if (!pageId || !content) return null;
    const id = "bk_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const record = {
      id, pageId,
      title: lib.text(page.title),
      url: lib.text(page.url),
      status: lib.text(page.status),
      size: content.length,
      reason: String(reason || ""),
      by: String(by || ""),
      at: new Date().toISOString()
    };
    await store.create(BACKUP_BODIES, { id, pageId, content });
    try { await store.create(BACKUPS, record); }
    catch (e) {
      try { await store.remove(BACKUP_BODIES, id); } catch (_) {}
      throw e;
    }
    /* pruning must never turn a saved copy into a reported failure */
    try { await pruneBackups(pageId); } catch (_) {}
    return record;
  } catch (_) { return null; }
}

async function listBackups() {
  try {
    let rows = null;
    if (supa.enabled()) {
      try {
        const raw = await supa.request(`collection=eq.${supa.enc(BACKUPS)}&select=id,data&order=seq.asc&limit=200`);
        if (Array.isArray(raw)) rows = raw.map(r => ({ ...(r.data || {}), id: String(r.id) }));
      } catch (_) { rows = null; }
    }
    if (!rows) rows = await store.list(BACKUPS);
    return rows
      .sort((a, b) => String(b.at).localeCompare(String(a.at)))
      .slice(0, 200)
      .map(b => ({
        id: b.id, pageId: b.pageId, title: b.title, url: b.url, status: b.status,
        at: b.at, by: b.by, reason: b.reason, size: b.size
      }));
  } catch (_) { return []; }
}

async function backupsView() {
  return { backups: await listBackups(), keepPerPage: BACKUP_KEEP };
}

/* The pages a backup is wanted for: the page id given, the row of FOR
   BLOGGER, or every listed page (capped). */
async function backupTargets(body) {
  if (body.pageId) return [String(body.pageId)];
  const wb = await loadWorkbook();
  if (body.row) {
    const found = wb.pages.rows.find(p => p.row === Number(body.row) && p.pageId);
    if (!found) throw lib.fail("page_not_listed", `Row ${body.row} of FOR BLOGGER has no page to copy.`, 404);
    return [String(found.pageId)];
  }
  if (body.all === true) {
    const ids = wb.pages.rows.filter(p => p.pageId).map(p => String(p.pageId));
    return ids.slice(0, BACKUP_MAX);
  }
  throw lib.fail("page_required", "Name the page to copy (pageId), the row of FOR BLOGGER, or all: true.", 400);
}

async function pageBackup(body, user) {
  const targets = await backupTargets(body);
  const backedUp = [];
  const failed = [];
  for (const pageId of targets) {
    try {
      const page = await getPage(pageId);
      const record = await savePageBackup(page, user.email, "manual");
      if (record) backedUp.push({ pageId, backupId: record.id, title: record.title, at: record.at, size: record.size });
      else failed.push({ pageId, error: "the page has no content to keep" });
    } catch (e) { failed.push({ pageId, error: shortError(e) }); }
  }
  if (backedUp.length) await appendLog(user, "BACKUP", `${backedUp.length} page(s) copied`);
  return { backedUp, failed, kept: backedUp.length, requested: targets.length };
}

/* Puts a copy back. This writes the live page, so it asks for confirm: true
   and keeps what is on the blog right now as a new copy first, so the
   restore itself can be undone. The title is only touched when restoreTitle
   is true: the address of a page follows its title, and the QR pictures
   point at that address. After the write the page is read back and compared,
   and the answer says whether the content is the one that was put in. */
async function pageRestore(body, user) {
  if (body.confirm !== true) throw lib.fail("confirm_required", "Restoring a page is confirmed with confirm: true.", 400);
  const pageId = String(body.pageId || "");
  if (!pageId) throw lib.fail("page_required", "Name the page to restore (pageId).", 400);
  const wantedId = body.backupId
    ? String(body.backupId)
    : (await backupIdsFor(pageId, 1))[0] || "";
  if (!wantedId) throw lib.fail("backup_not_found", "There is no copy of that page yet. Make one first (Back up).", 404);
  const backup = await store.get(BACKUPS, wantedId);
  if (!backup || String(backup.pageId) !== pageId) {
    throw lib.fail(body.backupId ? "backup_mismatch" : "backup_not_found",
      body.backupId ? "That copy belongs to another page." : "There is no copy of that page yet. Make one first (Back up).",
      body.backupId ? 409 : 404);
  }
  const kept = await store.get(BACKUP_BODIES, wantedId);
  if (!kept || !String(kept.content || "")) {
    throw lib.fail("backup_not_found", "The copy has no content anymore. Make a new one (Back up).", 404);
  }
  /* what is on the blog right now: kept as a copy first (so the restore can
     be undone), and its title is the title the page keeps */
  let live = null;
  try { live = await getPage(pageId); } catch (_) { live = null; }
  let undo = "";
  if (live) {
    const before = await savePageBackup(live, user.email, "before-restore");
    if (before) undo = before.id;
  }
  const payload = { content: String(kept.content) };
  const keepTitle = body.restoreTitle !== true || !backup.title;
  const title = keepTitle ? lib.text(live && live.title) || String(backup.title || "") : String(backup.title);
  if (title) payload.title = title;   /* Blogger is sent the title and the content together */
  await putPage(pageId, payload);
  let readback = false;
  try {
    const after = await getPage(pageId);
    readback = String(after.content || "") === payload.content;
  } catch (_) { readback = false; }
  await appendLog(user, "RESTORE",
    `page ${pageId} restored from the copy of ${backup.at}${readback ? " (read back the same)" : " (read-back did not match)"}`);
  return {
    pageId, restored: true, readback, backupId: backup.id, backupAt: backup.at,
    undoneBy: undo, titleRestored: body.restoreTitle === true && !!backup.title
  };
}

/* ---------- is Google connected? ---------- */

/* One read per product, nothing is written: what works and what has to be
   connected again. */
/* Gmail is checked against the scope the automation actually uses: gmail.send.
   A token that carries ONLY that scope cannot READ the mailbox, so
   /users/me/profile answers 403 even though sending works perfectly well.
   That refusal is the expected shape of a send-only token, not a fault — it
   used to be reported as "not working", which sent operators off to redo an
   OAuth consent that was already correct.
   The decision is made on the scopes Google reported at token time, NOT on the
   refusal: an all-refused 403 looks identical whether the token is send-only
   or has no Gmail scope at all. */
async function gmailState(token) {
  const granted = await google.userTokenScopes(false, google.bloggerClient()).catch(() => []);
  const hasSend = granted.length === 0 || granted.includes(google.SCOPES.gmail);
  if (!hasSend) {
    return { ok: false, code: "gmail_forbidden", error: "The token has no gmail.send scope: open /api/google/connect?key=<CRON_SECRET>, sign in as management@actinst.com, then update GOOGLE_OAUTH_REFRESH_TOKEN in Vercel." };
  }
  /* Whether the mailbox can be READ is a question about which read scope is
     present, not about how many scopes there are. A four-scope token
     (gmail.send + blogger + drive + spreadsheets — exactly what this project
     asks for) carries no read scope at all, so /users/me/profile answers 403
     insufficient permission. That is the expected shape of the token, and
     sending works.
     The earlier guard was `granted.length === 1`, true only for the OLD
     send-only token: the new four-scope token is length 4, so its refusal fell
     through and the E-mail row went red on a token that sends perfectly. */
  const unknown = granted.length === 0;   // Google did not say: conclude nothing
  const canRead = unknown || google.GMAIL_READ_SCOPES.some(s => granted.includes(s));
  const sender = String(google.senderEmail() || "").trim();
  if (!canRead) {
    return {
      ok: true,
      email: "",
      scope: "send-only",
      note: sender
        ? `The token sends as ${sender} (gmail.send) but carries no Gmail read scope, so the mailbox cannot be read — expected, and sending works.`
        : "The token carries no Gmail read scope, so the mailbox cannot be read — expected, and sending works."
    };
  }
  try {
    const profile = await rawRequest(google.apiBase, "/gmail/v1/users/me/profile", { token });
    return { ok: true, email: lib.text(profile.emailAddress), scope: "read" };
  } catch (e) {
    /* Unknown scopes and a refusal is a fault: nothing can be concluded, and a
       red row is the honest answer. A KNOWN read scope that is still refused is
       not — sending is unaffected, so say so instead of failing the row. */
    if (!unknown && e && (e.status === 401 || e.status === 403)) {
      return {
        ok: true,
        email: "",
        scope: "send-only",
        note: "Gmail refused to show the mailbox even though the token carries a read scope. Sending is unaffected."
      };
    }
    throw e;
  }
}

async function connectionCheck() {
  const out = {};
  try {
    const rows = await read(lib.TABS.settings, "A:B");
    out.sheets = { ok: true, identity: identity.sheets || "user", fallback: fellBack.sheets, rows: rows.length };
  } catch (e) { out.sheets = { ok: false, error: e.message, code: e.code || "" }; }
  try {
    const files = await driveQuery(`'${qrRootId({})}' in parents and trashed = false`, "files(id,name)", "Opening the QR folder failed");
    out.drive = { ok: true, identity: identity.drive || "user", fallback: fellBack.drive, files: files.length };
  } catch (e) { out.drive = { ok: false, error: e.message, code: e.code || "" }; }
  try {
    const blog = await bloggerCall("");
    out.blogger = { ok: true, name: lib.text(blog.name), url: lib.text(blog.url), pages: Number(blog.pages && blog.pages.totalItems) || 0 };
  } catch (e) { out.blogger = { ok: false, error: e.message, code: e.code || "" }; }
  try {
    const token = await google.getUserAccessToken(false, google.bloggerClient());
    out.gmail = await gmailState(token);
  } catch (e) {
    const code = e && e.code ? e.code : e && (e.status === 401 || e.status === 403) ? "gmail_forbidden" : "";
    const fix = code === "gmail_forbidden"
      ? " The token has no gmail.send scope: open /api/google/connect?key=<CRON_SECRET>, sign in as management@actinst.com, then update GOOGLE_OAUTH_REFRESH_TOKEN in Vercel."
      : "";
    out.gmail = { ok: false, error: ((e && e.message) || "no answer") + fix, code };
  }
  return out;
}

/* ---------- route ---------- */

/* ---------- phase 4: the certificate and the membership lists ---------- */

function phase3Completion(row, cohort, updates, linked, history) {
  if (row.publicHold || phase3PrivacyHold(row) || /^(REVIEW|CREATING|DELETED)\b/i.test(lib.text(row.pageStatus)) || phase3QrHeld(row)) return false;
  const email = lib.normEmail(row.sourceEmail), id = lib.text(row.pageId), url = lib.text(row.liveUrl);
  if (!email || (id && !exactPageId(id))) return false;
  // A Phase 3 verified record can establish a page even when Phase 1 has no
  // reference. If a roster reference exists it must not conflict with it.
  const matches = (candidateId, candidateUrl, requireUrl) => exactPageId(candidateId) && (!id || id === lib.text(candidateId)) &&
    (!url || (candidateUrl ? url === lib.text(candidateUrl) : !requireUrl)) && !phase3QrHeld(row, candidateUrl);
  const linkedStudent = linked.filter(record => record && lib.normEmail(record.email) === email &&
    lib.normProgram(record.program || record.scope && record.scope.program) === lib.normProgram(cohort.program) &&
    lib.sameBatch(record.batch || record.scope && record.scope.batch, cohort.batch));
  if (linkedStudent.some(record => (id && record.pageId && id !== lib.text(record.pageId)) || (url && record.url && url !== lib.text(record.url)) ||
      (!id || !record.pageId || id === lib.text(record.pageId)) && (!url || !record.url || url === lib.text(record.url)) &&
      (/^REVIEW\b/i.test(lib.text(record.status)) || record.qrError || phase3QrHeld(record, record.url)))) return false;
  if (phase3Done(row, updates)) return true;
  const linkedMatch = linkedStudent.some(record => {
    if (record.status !== 'VERIFIED' || record.verified !== true || !matches(record.pageId, record.url, true)) return false;
    if (['page_create', 'qr'].includes(record.operation) && (!/^SAVED$/i.test(lib.text(record.qrStatus)) || record.qrVerified !== true)) return false;
    return true;
  });
  if (linkedMatch) return true;
  return history.some(run => {
    if (!run || run.kind !== 'Blogger update chunk' || run.state !== 'finished' || lib.normProgram(run.program) !== lib.normProgram(cohort.program) || !lib.sameBatch(run.batch, cohort.batch)) return false;
    const result = (run.outcome && run.outcome.results || []).some(item => item && lib.normEmail(item.email) === email &&
      matches(item.pageId, item.url, false) && !item.error && !item.qrError && ['UPDATED','PUBLISHED','CREATED'].includes(lib.text(item.status).toUpperCase()) &&
      (item.action === 'update' || item.action === 'create') && (item.action !== 'create' || item.qrVerified !== false) && (!item.qrOnly || item.qrVerified === true));
    const current = (run.before && run.before.verifiedCurrent || []).some(item => item && lib.normEmail(item.email) === email &&
      matches(item.pageId, item.url, true) && lib.text(item.fingerprint) && !item.qrError &&
      !(item.issues || []).some(issue => ['missing_qr','qr_review','qr_mismatch'].includes(issue)));
    return result || current;
  });
}

/* Every passer of the scope, ready for the two lists. The registration sheet is
   the source of truth for a name, so the certificate and the membership ID are
   built from it. A name in the file of passers that disagrees with it is
   reported next to the row: nothing is corrected silently. */
async function certificatesPlan(body) {
  const cohort = await sequentialCohort(body, 4, { exact: false });
  const passers = cohort.rows.filter(r => intake.resultOf(r, intake.PASSING_GRADE) === 'PASSED');
  const [updates, linked, history] = await Promise.all([phase3DoneUpdates(), store.list(EXISTING_PAGES), store.list(RUN_HISTORY)]);
  const incomplete = passers.filter(row => !phase3Completion(row, cohort, updates, linked, history));
  if (incomplete.length) {
    const students = incomplete.map(row => ({row:row.row, fullName:lib.text(row.displayName || row.fullName), email:lib.text(row.sourceEmail)}));
    const names = students.map(s => (s.fullName || s.email || `roster row ${s.row}`) + (s.fullName && s.email ? ` (${s.email})` : '')).join('; ');
    const error = lib.fail('phase3_required', `Phase 3 is required first. All saved PASSED students must have recorded Phase 3 completion before checking or downloading Phase 4 lists. Still incomplete (${students.length}): ${names}. Open Phase 3, Preview and Confirm & Update for each listed student (or resolve the held item), then check again. A Phase 1 page reference alone is not completion evidence.`, 409);
    error.incomplete = students;
    throw error;
  }
  /* "Passed" is read from the result, or from the grade when the file carried
     only a grade — the same reading as the poster scan and the pages. Reading
     the RESULT column alone left a passer out of the two lists (and off the
     certificate) because her result was saved as a number. */
  const inScope = passers;
  const rows = [];
  const discrepancies = [];
  const missing = [];
  for (const row of inScope) {
    const parts = intake.nameParts(row);
    const entry = {
      row: row.row,
      /* The certificate: proper case, middle initial. */
      name: intake.certificateName(row),
      certNumber: lib.text(row.certNumber),
      /* The membership ID: four columns, in capitals, middle name whole. */
      membershipFirst: intake.membershipFirstName(row).toUpperCase(),
      membershipMiddle: lib.text(parts.middle).toUpperCase(),
      membershipLast: lib.text(parts.last).toUpperCase(),
      membershipName: intake.membershipName(row),
      program: lib.text(row.program),
      batch: lib.text(row.batch)
    };
    if (!entry.certNumber) {
      missing.push({ row: row.row, name: entry.name, reason: "no CERT. NO." });
    }
    /* The difference was already worked out when the results were saved, and
       it is kept in the tab, so the list still shows it a week later. */
    const kept = lib.text(row.nameDifference);
    if (kept) {
      entry.differs = kept.split("; ").filter(Boolean);
      discrepancies.push({ row: row.row, name: entry.name, certNumber: entry.certNumber, differs: entry.differs });
    }
    rows.push(entry);
  }
  return { rows, discrepancies, missing };
}

async function certificatesCheck(body) {
  const plan = await certificatesPlan(body);
  return {
    total: plan.rows.length,
    withNumber: plan.rows.filter(r => r.certNumber).length,
    discrepancies: plan.discrepancies,
    missing: plan.missing,
    rows: plan.rows,
    summary: `${plan.rows.length} passer(s)`
  };
}

/* The download. Both lists are .xlsx, which Excel and Google Sheets open as
   they are. The certificate list is the paper that is printed; the membership
   list is the four columns the ID is made from. */
async function certificatesExport(body, user) {
  const plan = await certificatesPlan(body);
  if (!plan.rows.length) {
    throw lib.fail("no_passers", "No passer was found in this program and batch. Save the results of the exam first.", 400);
  }
  const kind = String(body.kind || "certificate");
  let title;
  let header;
  let widths;
  let values;
  if (kind === "membership") {
    title = "Membership";
    header = ["FIRST NAME", "MIDDLE NAME", "LAST NAME", "CERT. NO."];
    widths = [26, 26, 26, 18];
    values = plan.rows.map(r => [r.membershipFirst, r.membershipMiddle, r.membershipLast, r.certNumber]);
  } else {
    title = "Certificate";
    header = ["NAME", "CERT. NO."];
    widths = [36, 18];
    values = plan.rows.map(r => [r.name, r.certNumber]);
  }
  /* A passer without a number must not quietly leave a blank cell in a list
     that is going to be printed. The download says so and refuses. */
  if (plan.missing.length) {
    throw lib.fail("missing_cert_number",
      `${plan.missing.length} passer(s) have no CERT. NO.: ${plan.missing.map(m => m.name).join(", ")}. Put the numbers in the tab, or upload the file of passers again.`, 400);
  }
  const buffer = xlsx.writeXlsx([{ title, widths, rows: [header, ...values] }]);
  const scopeValue = (requested, key) => {
    const chosen = lib.text(requested);
    if (chosen) return chosen;
    const values = [...new Set(plan.rows.map(row => lib.text(row[key])).filter(Boolean))];
    return values.length === 1 ? values[0] : "all";
  };
  const filePart = (value) => lib.text(value).normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").toUpperCase() || "ALL";
  const programPart = filePart(scopeValue(body.program, "program"));
  const batchPart = filePart(scopeValue(body.batch, "batch"));
  const fileName = kind === "membership"
    ? `memb_ID_${programPart}_${batchPart}.xlsx`
    : `cert_${programPart}_${batchPart}.xlsx`;
  const label = kind === "membership" ? "membership" : "certificate";
  await appendLog(user, "CERTIFICATES", `${plan.rows.length} ${label} row(s) exported`);
  return {
    fileName,
    mimeType: XLSX_MIME,
    base64: buffer.toString("base64"),
    rows: plan.rows.length,
    discrepancies: plan.discrepancies,
    summary: `${plan.rows.length} ${label} row(s)`
  };
}

/* The program and batch combinations that have students in the tab. The screen
   offers them as two lists, so nobody has to type "153" and wonder later
   whether it was "153 " or "0153". */
async function certificatesScopes() {
  const tab = await readIntakeTab();
  const seen = new Map();
  for (const row of tab.rows) {
    const program = lib.text(row.program);
    const batch = lib.text(row.batch);
    if (!program && !batch) continue;
    const key = `${lib.normProgram(program)}|${lib.normBatch(batch)}`;
    const found = seen.get(key);
    if (!found) seen.set(key, { program, batch, total: 0, passed: 0, withNumber: 0 });
    const entry = seen.get(key);
    entry.total += 1;
    /* "Passed" is read the same way everywhere: the RESULT, or the grade
       against the passing mark. Reading the raw column left a group with 0
       passed while its students had passed. */
    if (intake.resultOf(row, intake.PASSING_GRADE) === "PASSED") {
      entry.passed += 1;
      if (lib.text(row.certNumber)) entry.withNumber += 1;
    }
  }
  const scopes = [...seen.values()].sort((a, b) =>
    String(a.program).localeCompare(String(b.program)) || String(a.batch).localeCompare(String(b.batch)));
  /* The same list as two plain lists, for a screen that offers a dropdown. */
  let programs = [...new Set(scopes.map(s => s.program).filter(Boolean))];
  const batches = [...new Set(scopes.map(s => s.batch).filter(Boolean))];
  /* An empty tab is not an empty workbook. The list of students may not have
     been saved yet, but the workbook still knows its programs: the EMAIL
     PROGRAMS tab holds them, and the exam-list tabs are named after them
     (CBLP-EXAMLIST). A dropdown that says only "none" makes the staff think
     the screen is broken; it must offer what can be chosen. */
  if (!programs.length) programs = await knownPrograms();
  return { scopes, programs, batches, empty: scopes.length === 0 };
}

/* The programs the workbook itself names, for a dropdown that has no rows to
   read them from. Nothing is guessed: every name comes from a tab. */
async function knownPrograms() {
  const found = [];
  try {
    const pending = await readEmailTab(email.TABS.programs, lib.colLetter(email.PROGRAM_HEADERS.length - 1));
    const parsed = pending ? email.parsePrograms(pending) : null;
    for (const row of (parsed ? parsed.rows : [])) {
      const code = lib.text(row.program);
      if (code) found.push(code);
    }
  } catch (e) { /* a workbook without the e-mail tabs still has its exam lists */ }
  try {
    const tabs = await via("sheets", "metaIn", lib.sheetId());
    for (const t of (tabs || [])) {
      const title = String((t.properties || t).title || "");
      const m = /^([A-Z]{2,6})-EXAMLIST$/i.exec(title.trim());
      if (m) found.push(m[1].toUpperCase());
    }
  } catch (e) { /* no tabs to read: the list above is still the answer */ }
  return [...new Set(found)].sort();
}

/* ---------- phase 4: where the details come from ---------- */

/* The workbook a link points at. A Google Sheets link is read as a workbook,
   with the ranges the Sheets API understands. A link to any other file in
   Drive (an .xlsx, a CSV) is downloaded and read with the reader in
   api/_xlsx.js. That is what makes "paste the link" enough: the staff keep
   the file where it already is. */
async function readLinkedSheet(link) {
  const raw = lib.text(link);
  if (!raw) throw lib.fail("no_link", "Paste the Google Sheets or Drive link of the results first.", 400);
  const sheetId = intake.sheetIdFrom(raw);
  /* The id of the file behind a Drive link, and the kind of link it is. An
     "open?id=" link, or a link to a .xlsx that happens to sit in Drive, is a
     FILE, not a spreadsheet: the Sheets API answers "this operation is not
     supported for this document. The document must not be an Office file" and
     the file below is the one that would have opened. The difference is the
     link itself, so it is read before anything is asked of Google. */
  const fileLink = /\/file\/d\/([A-Za-z0-9_-]{10,})/.exec(raw) || /[?&]id=([A-Za-z0-9_-]{10,})/.exec(raw);
  /* A Sheets link that ends in xlsx, or an "open?id=" link, may point at an
     Office file: the sheet API is tried, and if it says the file is not an
     Office file, the same id is downloaded and read as a workbook. */
  if (sheetId) {
    let tabs;
    try { tabs = await via("sheets", "metaIn", sheetId); }
    catch (e) {
      /* Not a spreadsheet, but a file with an id we already have: read it as a
         workbook rather than telling the staff to change their link. */
      const officeFile = e && e.status === 400 && /Office file|not supported for this document/i.test(String(e.googleMessage || ""));
      if (!officeFile) throw sheetsError(e, "The linked workbook could not be opened");
    }
    if (tabs) {
      /* A spreadsheet has tabs, and the first one is not the answer: the first
         tab of a workbook of the institute is QUIZ 1, a column of quiz codes
         with no name and no grade in it. Reading it turned 27 passers into
         "30 in the file, 0 passed". The tabs are read the same way as a
         downloaded .xlsx: PASSED and FAILED together, then the tab that names
         a result, then the first as before. */
      const names = tabs.map(t => String((t.properties || t).title || "")).filter(Boolean);
      if (!names.length) throw lib.fail("empty_sheet", "The linked workbook has no tab.", 400);
      const wanted = names.filter(n => intake.RESULT_TAB_PAIR.includes(intake.norm(n)));
      const pair = wanted.length ? wanted : [];
      const order = pair.length ? pair
        : [names.find(n => intake.RESULT_TAB_NAMES.includes(intake.norm(n)))]
          .concat(names.filter(n => !intake.NOT_RESULT_TAB.includes(intake.norm(n))))
          .filter(Boolean);
      const readOne = async (title) => {
        const rows = await via("sheets", "readIn", sheetId, title, "A1:ZZ", "FORMATTED_STRING");
        return { sheetName: title, rows: (rows || []).map(r => (Array.isArray(r) ? r : [])) };
      };
      /* Both halves of the answer, put together by header name, so a FAILED
         row keeps its GRADE under GRADE and not under CERT. NO. */
      if (order.length > 1 && pair.length) {
        const read = [];
        for (const title of order) read.push(await readOne(title));
        const joined = intake.joinResultTabs(read);
        /* The tab the answer came from, and every tab of the workbook: the
           screen says "read from PASSED + FAILED" instead of nothing. */
        return {
          kind: "google-sheet", name: tabs.workbookTitle || pair.join(" + "), sheetId, rows: joined.rows,
          sheet: { sheetName: joined.sheetName, picked: pair.join(" + "), sheets: names }
        };
      }
      const title = order[0] || names[0];
      const one = await readOne(title);
      return { kind: "google-sheet", name: tabs.workbookTitle || title, sheetId, rows: one.rows, sheet: { sheetName: title, picked: title, sheets: names } };
    }
    return readDriveWorkbook(sheetId);
  }
  /* Not a Sheets link: a file id in Drive. */
  const id = fileLink ? fileLink[1] : "";
  if (!id) throw lib.fail("bad_link", "That does not look like a Google Sheets or Google Drive link. Open the file, press Share, copy the link, and paste it here.", 400);
  return readDriveWorkbook(id);
}

/* One file in Drive, read as a workbook: an .xlsx or a CSV, downloaded and
   parsed by the same reader as an uploaded file. The file is read as the
   connected account, because the file belongs to it: the workbook of this
   institute is owned by management@actinst.com, and the service account has no
   business in a file nobody shared with it. */
async function readDriveWorkbook(id) {
  let buffer;
  try { buffer = await google.driveDownload(id, google.bloggerClient()); }
  catch (e) {
    throw lib.fail("link_unreadable",
      `The file behind that link could not be read as management@actinst.com: ${shortSaid(e)}. ` +
      "If the file is not shared with that account, open it and press Share to give it access.", 400);
  }
  /* The name decides how the file is read: an .xlsx is a ZIP, a CSV is text,
     and a Google Doc downloaded as a file is neither. */
  let name = "";
  try {
    const info = await google.driveName(id, google.bloggerClient());
    name = info.name || "";
    if (/^application\/vnd\.google-apps\./.test(info.mimeType)) {
      throw lib.fail("office_file",
        "That link is a Google Doc, not a sheet of results. Use the Google Sheets link, or upload the .xlsx file.", 400);
    }
  } catch (e) {
    /* A file that cannot be asked about is read as a workbook anyway; the
       download below says what is really wrong with it. */
    if (e && e.code) throw e;
  }
  /* The bytes decide, not the name: a file called .xlsx may be a CSV exported
     by a phone, and a file called .csv may be a workbook. A ZIP starts with
     "PK"; everything else is read as text. */
  const isZip = buffer.length > 4 && buffer.readUInt32LE(0) === 0x04034b50;
  let parsed;
  try {
    parsed = intake.readResults({ filename: isZip ? "linked.xlsx" : "linked.csv", base64: buffer.toString("base64") });
  } catch (e) {
    throw lib.fail("bad_file", `The file behind that link could not be read: ${e.message}`, 400);
  }
  return {
    kind: parsed.kind === "xlsx" ? "drive-xlsx" : "drive-file",
    name: name || "linked file", sheetId: "",
    rows: [parsed.headers || [], ...(parsed.rows || [])],
    /* Only a workbook has tabs to report; a CSV has none. */
    sheet: parsed.kind === "xlsx" ? intake.sheetReport(parsed) : null
  };
}

/* The plan of the passers of a scope, straight from the linked workbook, so the
   screen can show what would be saved before anything is written. */
/* What is behind the link, in the same words as an uploaded file: the same
   plan, so "not in the tab" is answered here and not only after a save. */
async function resultsLinkCheck(body) {
  if (body.importMissing === true) throw lib.fail('phase1_required', 'Phase 2 cannot add students. Save missing students in Phase 1 first, then return to Phase 2.', 409);
  const source = await resultsFromLink(body);
  /* The comparison with the tab is a second answer, never a condition of the
     first. When the tab cannot be read — the workbook is not shared with the
     Control Center, or the registration sheet behind a save is not readable —
     the list of the link is still the answer the staff pressed for, and a
     check that says nothing about 30 students because of an unrelated tab is
     a check that failed for no reason. The reason travels as `tabError`. */
  let plan = null;
  let tabError = "";
  try {
    plan = await resultsPlan(body, false, source);
  } catch (e) {
    tabError = lib.text((e && (e.message || e.googleMessage)) || "");
  }
  const passing = Number(body.passing) > 0 ? Number(body.passing) : intake.PASSING_GRADE;
  /* A check is about the LINK, so the two tables are the students of the link,
     not only the ones that could be written onto the tab. On empty tab every
     student of the link is "not in the tab yet", and showing the match alone
     said PASSED (0) next to "27 with a cert number". The match travels beside
     the list, in its own words. */
  /* A guess that needs the workbook of the tab must never cost the link its
     answer: the program the staff chose and the batch in the file's name are
     still read when the workbook cannot be opened. */
  let wanted;
  try { wanted = await guessScope(source.rows, source.name, body); }
  catch (e) { wanted = { program: lib.text(body.program), batch: lib.text(body.batch), from: "" }; }
  /* A workbook whose tab names the batch ("CBLP BATCH 10") is read as well:
     the name of the tab is the scope, written in the file itself. */
  try {
    const tabScope = await guessScope([], (source.linked.sheet && source.linked.sheet.picked) || "", wanted);
    if (!wanted.program && tabScope.program) wanted.program = tabScope.program;
    if (!wanted.batch && tabScope.batch) wanted.batch = tabScope.batch;
  } catch (e) { /* the link's own scope is enough */ }
  /* The grade is the one the tab will keep: a grade out of its own scale
     ("Grade/25.00") becomes a percentage, 0.7683 becomes 76.83%, and a grade
     that is already written ("88%") is left exactly as it is. The program and
     the batch of the link are filled in from the batch it belongs to when the
     rows do not repeat them — the FAILED tab of a workbook carries neither. */
  const rowOf = (r) => ({
    line: r.line, email: r.sourceEmail, fullName: r.fullName,
    program: lib.text(r.program) || wanted.program,
    batch: lib.text(r.batch) || wanted.batch,
    grade: lib.formatGrade(r.grade, r.gradeScale) || lib.text(r.grade),
    certNumber: lib.text(r.certNumber)
  });
  const passers = source.rows.filter(r => intake.resultOf(r, passing) === "PASSED").map(rowOf);
  const failures = source.rows.filter(r => intake.resultOf(r, passing) === "FAILED").map(rowOf);
  /* No tab could be compared: the answer is the link alone, and it says so
     instead of pretending every student is missing from a tab nobody read. */
  if (!plan) {
    plan = {
      mode: body.mode === "all" ? "all" : "passers", passing,
      file: { name: source.name, kind: source.kind, students: source.rows.length },
      total: source.rows.length, passed: passers.length, failed: failures.length,
      matched: [], failedByAbsence: [], noResult: [], unmatched: [], ambiguous: [],
      tab: { rows: [], columns: {} }, inScope: [], sheet: null
    };
  }
  const doneUpdates = await phase3DoneUpdates();
  const doneRowNumbers = new Set((plan.inScope || [])
    .filter(row => phase3Done(row, doneUpdates))
    .map(row => Number(row.row)));
  const phase3DoneForLinkLine = new Map((plan.matched || []).map(row => [Number(row.line), doneRowNumbers.has(Number(row.row))]));
  const markRows = rows => (rows || []).map(row => ({ ...row, phase3Done: doneRowNumbers.has(Number(row.row)) }));
  plan.matched = (plan.matched || []).map(row => ({ ...row, phase3Done: doneRowNumbers.has(Number(row.row)) }));
  plan.failedByAbsence = markRows(plan.failedByAbsence);
  const markLinkRows = rows => rows.map(row => ({
    ...row,
    phase3Done: Boolean(phase3DoneForLinkLine.get(Number(row.line)))
  }));
  const markedPassers = markLinkRows(passers);
  const markedFailures = markLinkRows(failures);
  const markedRows = source.rows.map(row => ({ ...rowOf(row), result: intake.resultOf(row, passing), phase3Done: Boolean(phase3DoneForLinkLine.get(Number(row.line))) }));
  return {
    ...resultsAnswer(plan, true, 0),
    hiddenCompleted: doneRowNumbers.size,
    ...(tabError ? { tabError } : {}),
    /* The numbers are the link's, not the tab's: a chip that says "0 passed"
       beside "27 with a cert number" is the screen contradicting itself. */
    passed: passers.length,
    failed: failures.length,
    /* What the screen should put in its two boxes, and where it came from. */
    detected: { program: wanted.program, batch: wanted.batch, from: wanted.from },
    /* The students behind the link, split by their result as the link says. */
    passers: markedPassers, failures: markedFailures,
    ofLink: plan.tab.rows.length === 0,
    /* Which tab of a workbook was read, and every tab it has: the screen says
       "read from PASSED" instead of leaving the staff to guess. */
    source: {
      kind: source.kind, name: source.name, sheetId: source.linked.sheetId,
      sheet: (source.linked.sheet && source.linked.sheet.picked) || "",
      sheets: (source.linked.sheet && source.linked.sheet.sheets) || []
    },
    /* What the link holds, in the words the screen has always used. The
       comparison with the tab travels beside it: the same answer a check of an
       uploaded file gives, so "not in the tab" is known before any save. */
    withNumber: source.rows.filter(r => r.certNumber).length,
    rows: markedRows
  };
}

/* The link is a source as good as an uploaded file: the sheet is read once,
   parsed once, and the same plan and the same save run from there. A batch
   saved from a link and a batch saved from a file end up identical in the tab,
   and the check a moment before says exactly what the save will do. */
/* Preview linked results for the Phase 1 cohort. This first
   stage does not save results or send mail; mismatches must stay on hold. */
async function existingScopeForSource(source, chosen) {
  const names = [source.name, source.linked && source.linked.sheet && (source.linked.sheet.picked || source.linked.sheet.sheetName)].filter(Boolean);
  let known = [];
  try { known = await knownPrograms(); } catch (_) { /* built-in program names still identify known cohorts */ }
  const detected = resolveExistingScope(source.rows, names, chosen, known);
  if (detected.conflict) throw lib.fail('result_scope_mismatch', detected.note, 400);
  return detected;
}
async function existingResultsScope(body) {
  const linked = await readLinkedSheet(body.link);
  const source = {name:linked.name || 'the link', kind:linked.kind, linked, rows:intake.resultsFromRows(linked.rows).rows};
  const detected = await existingScopeForSource(source, body);
  return {dryRun:true, scope:{program:detected.program, batch:detected.batch}, detected,
    source:{name:source.name, kind:source.kind, sheet:linked.sheet && (linked.sheet.picked || linked.sheet.sheetName) || ''}, students:source.rows.length,
    note:detected.note || (source.rows.length ? 'Program and batch detected from the shared link. Review them before previewing results.' : 'No result rows were found; check the linked tab before previewing.')};
}
async function existingResultsPreview(body) {
  const source = await resultsFromLink(body);
  const detected = await existingScopeForSource(source, body);
  if (!detected.program || !detected.batch) throw lib.fail('scope_required', detected.note || 'The link does not identify one exact program and batch. Enter the missing value after checking the source.', 400);
  const scope = { program:detected.program, batch:detected.batch };
  const cohort = phase1Cohort(await readIntakeTab(), scope, { exact: true });
  const registration = await loadRegistration(registrationSheetId(body), { strict:true });
  const saved = await store.get(EXISTING_RESULTS, existingBatchId(scope.program, scope.batch));
  const emailOverrides = {...(saved && saved.emailOverrides || {}), ...(body.emailOverrides && typeof body.emailOverrides === 'object' && !Array.isArray(body.emailOverrides) ? body.emailOverrides : {})};
  const identityConfirmations = {...(saved && saved.identityConfirmations || {}), ...(body.identityConfirmations && typeof body.identityConfirmations === 'object' && !Array.isArray(body.identityConfirmations) ? body.identityConfirmations : {})};
  const plan = planExistingResults(source.rows, registration, scope, intake.PASSING_GRADE, {emailOverrides, identityConfirmations});
  for (const student of plan.students) {
    if (!cohort.rows.some(row => lib.normEmail(row.sourceEmail) === lib.normEmail(student.email))) {
      student.status = 'held'; student.reasons = [...new Set([...(student.reasons || []), 'student is not in the saved Phase 1 roster; save them in Phase 1 before Phase 2'])];
    }
  }
  plan.ready = plan.students.filter(student => student.status === 'ready').length;
  plan.held = plan.students.filter(student => student.status === 'held').length;
  if (plan.students.length > 500) throw lib.fail("batch_too_large", "This preview is limited to 500 students; split the results into smaller batches.", 400);
  const fingerprint = crypto.createHash("sha256").update(JSON.stringify({scope, students:plan.students})).digest("hex");
  return { dryRun:true, scope, detected, source:{ name:source.name, kind:source.kind, sheet:source.linked && source.linked.sheet && (source.linked.sheet.picked || source.linked.sheet.sheetName) || '', link:lib.text(body.link) }, fingerprint,
    ...plan, savedBatch:saved || null, note:"Read-only preview. Phase 2 is where a saved result email is corrected; Phase 3 uses the saved email automatically. Saved holds are a snapshot; a fresh preview can show newly ready students without saving them. No email, Blogger page or QR was created." };
}

const EXISTING_RESULTS = "blogger_existing_results";
function stableJson(value) {
  if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + stableJson(value[k])).join(',') + '}';
  return JSON.stringify(value);
}
function existingBatchId(program, batch) {
  if (!lib.normProgram(program) || !lib.normBatch(batch)) throw lib.fail("scope_required", "Choose a program and batch.", 400);
  return crypto.createHash("sha256").update(JSON.stringify([lib.normProgram(program), lib.normBatch(scopeBatch(batch))])).digest("hex");
}
async function existingResultsView(body) {
  let scope = {program:lib.text(body.program), batch:lib.text(body.batch)};
  if ((!scope.program || !scope.batch) && lib.text(body.link)) scope = (await existingResultsScope(body)).scope;
  const record = await store.get(EXISTING_RESULTS, existingBatchId(scope.program, scope.batch));
  if (!record || record.source && record.source.link) return { batch:record || null };
  // Older independent saves did not store their source URL. The main workbook
  // may already have one exact result link for this scope; never guess from a
  // different cohort or a duplicate link record.
  try {
    const links = (await readResultLinks()).filter(r => lib.normProgram(r.program) === lib.normProgram(scope.program) && lib.sameBatch(r.batch, scope.batch) && lib.text(r.link));
    if (links.length === 1) return { batch:{...record, source:{...(record.source || {}), link:links[0].link}} };
  } catch (_) { /* a saved batch can still be viewed if the main workbook is unavailable */ }
  return { batch:record };
}
async function existingResultsSave(body, user) {
  if (body.confirm !== true || !lib.text(body.fingerprint)) throw lib.fail("confirm_required", "Preview and confirm the exact results before saving.", 400);
  if (process.env.VERCEL && !supa.enabled()) throw lib.fail("storage_unavailable", "Durable shared storage is unavailable; nothing saved.", 503);
  let held;
  try { held = await lease.acquire("blogger_existing_results", 300000); }
  catch (_) { throw lib.fail("storage_lock_unavailable", "The shared results lock is unavailable; nothing saved.", 503); }
  if (!held.ok) throw lib.fail("results_in_progress", "Another results save is running; preview again later.", 409);
  try {
    const plan = await existingResultsPreview(body);
    const id = existingBatchId(plan.scope.program, plan.scope.batch);
    const cohort = phase1Cohort(await readIntakeTab(), plan.scope, { exact: true });
    const rosterEmails = new Set(cohort.rows.map(row => lib.normEmail(row.sourceEmail)));
    if (plan.students.some(student => student.status === 'ready' && !rosterEmails.has(lib.normEmail(student.email)))) throw lib.fail('phase1_required', 'Phase 2 cannot add a student missing from the Phase 1 roster. Save the student in Phase 1 first.', 409);
    if (await store.get(EXISTING_RESULTS, id)) throw lib.fail("existing_batch", "This program and batch already has saved linked results. They cannot be overwritten; review the saved batch.", 409);
    if (body.fingerprint !== plan.fingerprint || Number(body.confirmCount) !== plan.ready) throw lib.fail("preview_changed", "The source or registration changed, or the count differs. Preview and confirm again.", 409);
    if (!plan.ready) throw lib.fail("nothing_ready", "No unambiguous results are ready to save.", 409);
    const corrections = resultCorrections(plan, {}, user);
    const record = { id, scope:plan.scope, source:plan.source, fingerprint:plan.fingerprint, createdAt:new Date().toISOString(), createdBy:lib.text(user && (user.email || user.name)), students:plan.students.filter(s => s.status === "ready"), held:plan.students.filter(s => s.status === "held"),
      ...(Object.keys(corrections).length ? {corrections} : {}) };
    for (const s of plan.students.filter(s => s.status === 'ready')) {
      if (s.emailCorrected) (record.emailOverrides || (record.emailOverrides = {}))[s.rowKey] = s.email;
      if (s.registrationConfirmed) (record.identityConfirmations || (record.identityConfirmations = {}))[s.rowKey] = s.registrationReview.fingerprint;
    }
    await store.create(EXISTING_RESULTS, record);
    const verified = await store.get(EXISTING_RESULTS, id);
    if (!verified || stableJson(verified) !== stableJson(record)) throw lib.fail("save_uncertain", "The save could not be verified. Check the saved batch before trying again.", 503);
    return { batch:verified, saved:verified.students.length, held:verified.held.length, verified:true };
  } finally { try { await held.release(); } catch (_) {} }
}

/* Re-read the source and only add newly unambiguous identities. Saved results
   are immutable here: changes to an already-saved row require manual review. */
async function existingResultsAddReady(body, user) {
  if (body.confirm !== true || !lib.text(body.fingerprint)) throw lib.fail("confirm_required", "Preview and confirm before adding students.", 400);
  if (process.env.VERCEL && !supa.enabled()) throw lib.fail("storage_unavailable", "Shared storage unavailable; nothing changed.", 503);
  let held;
  try { held = await lease.acquire("blogger_existing_results", 300000); }
  catch (_) { throw lib.fail("storage_lock_unavailable", "Results lock unavailable; nothing changed.", 503); }
  if (!held.ok) throw lib.fail("results_in_progress", "Another results operation is running.", 409);
  try {
    const plan = await existingResultsPreview(body);
    const id = existingBatchId(plan.scope.program, plan.scope.batch);
    const cohort = phase1Cohort(await readIntakeTab(), plan.scope, { exact: true });
    const rosterEmails = new Set(cohort.rows.map(row => lib.normEmail(row.sourceEmail)));
    if (plan.students.some(student => student.status === 'ready' && !rosterEmails.has(lib.normEmail(student.email)))) throw lib.fail('phase1_required', 'Phase 2 cannot add a student missing from the Phase 1 roster. Save the student in Phase 1 first.', 409);
    const saved = await store.get(EXISTING_RESULTS, id);
    if (!saved) throw lib.fail("batch_not_found", "No saved Phase 2 review exists for this scope.", 404);
    if (body.fingerprint !== plan.fingerprint) throw lib.fail("preview_changed", "The source or registration changed. Preview again.", 409);
    const original = new Map(saved.students.map(s => [lib.normEmail(s.email), s]));
    for (const old of saved.students) {
      const matching = plan.students.filter(s => lib.normEmail(s.email) === lib.normEmail(old.email));
      if (matching.length !== 1 || matching[0].status !== "ready" || stableJson(savedResultStudent(matching[0])) !== stableJson(savedResultStudent(old))) {
        throw lib.fail("saved_student_changed", "A previously saved student changed or is missing from the source. No results were added; review that student first.", 409);
      }
    }
    const additions = plan.students.filter(s => s.status === "ready" && !original.has(lib.normEmail(s.email)));
    for (const s of plan.students.filter(s => s.status === 'ready' && original.has(lib.normEmail(s.email)))) {
      const old = original.get(lib.normEmail(s.email));
      if ((old.rowKey && old.rowKey !== s.rowKey) || (!old.rowKey && old.line !== s.line)) throw lib.fail('saved_email_collision', 'This email already belongs to a different saved result row; no results were added.', 409);
    }
    if (Number(body.confirmCount) !== additions.length || !additions.length) throw lib.fail("add_count_changed", "Confirm the number of newly ready students; nothing was added.", 409);
    const revision = { at:new Date().toISOString(), by:lib.text(user && (user.email || user.name)), added:additions.map(s => s.email), fingerprint:plan.fingerprint };
    const corrections = resultCorrections(plan, saved.corrections, user);
    const next = { ...saved, ...(saved.source && saved.source.link ? {} : {source:{...(saved.source || {}), ...(plan.source && plan.source.link ? {link:plan.source.link} : {})}}), students:[...saved.students, ...additions], held:plan.students.filter(s => s.status === "held"), revisions:[...(saved.revisions || []), revision],
      ...(Object.keys(corrections).length ? {corrections} : {}) };
    for (const s of plan.students.filter(s => s.status === 'ready')) {
      if (s.emailCorrected) (next.emailOverrides || (next.emailOverrides = {...(saved.emailOverrides || {})}))[s.rowKey] = s.email;
      if (s.registrationConfirmed) (next.identityConfirmations || (next.identityConfirmations = {...(saved.identityConfirmations || {})}))[s.rowKey] = s.registrationReview.fingerprint;
    }
    await store.update(EXISTING_RESULTS, id, next);
    const checked = await store.get(EXISTING_RESULTS, id);
    if (!checked || stableJson(checked) !== stableJson(next)) throw lib.fail("save_uncertain", "Addition could not be verified; view the saved batch before retrying.", 503);
    return { batch:checked, added:additions.length, held:checked.held.length, verified:true };
  } finally { try { await held.release(); } catch (_) {} }
}

/* Read-only bridge: never insert linked students into FOR POSTER or pass
   virtual row numbers to the Phase 3 writer. It identifies which existing
   roster records could be considered by the existing Phase 3 safety checks. */
async function existingPhase3Review(body) {
  const batch = (await existingResultsView(body)).batch;
  if (!batch) throw lib.fail("batch_not_found", "No saved Phase 2 review exists for this scope.", 404);
  const tab = await readIntakeTab();
  phase1Cohort(tab, body, { exact: true });
  const students = batch.students.map(s => {
    const matches = tab.rows.filter(r => lib.normEmail(r.sourceEmail) === lib.normEmail(s.email) && lib.normProgram(r.program) === lib.normProgram(s.program) && lib.sameBatch(r.batch, s.batch));
    const reasons = [];
    if (!matches.length) reasons.push("no matching Phase 1 roster row; save this student in Phase 1 before continuing to Phase 3");
    if (matches.length > 1) reasons.push("multiple matching roster rows");
    if (matches.length === 1) {
      const row = matches[0];
      if (intake.resultOf(row, intake.PASSING_GRADE) !== s.result) reasons.push("roster result differs");
      if (lib.text(lib.formatGrade(row.grade, row.gradeScale)) !== lib.text(s.grade)) reasons.push("roster grade differs");
      if (lib.text(row.certNumber) !== lib.text(s.certNumber)) reasons.push("roster certificate number differs");
      if (intake.nameDiscrepancy(row, {fullName:s.fullName}).length) reasons.push("roster student name differs");
    }
    return {line:s.line, email:s.email, fullName:s.fullName, result:s.result, rosterRow:matches.length === 1 ? matches[0].row : null, state:reasons.length ? "held" : "requires_phase3_preview", reasons};
  });
  return {scope:batch.scope, students, note:"Read-only comparison only. No page, QR or roster is created or changed. Passing this comparison does not verify poster, page identity, or readiness to update."};
}

/* Recover a rounded XLSX/Sheets PAGE ID only from exact, uniquely matching
   workbook references or the authenticated Blogger title listing. A linked
   URL is never fetched; it is compared to the URL Blogger itself returns. */
async function exactPageCandidates(row, scope, preferLive) {
  const found = new Map(), liveFound = new Map();
  const add = (raw, source, url) => {
    const id = exactPageId(raw);
    if (!id) return;
    if (url && lib.text(url) !== row.url) return;
    if (!found.has(id)) found.set(id, {id, sources:[]});
    if (!found.get(id).sources.includes(source)) found.get(id).sources.push(source);
  };
  try {
    const roster = await read(intake.INTAKE_TAB, `A1:${lib.colLetter(intake.INTAKE_HEADERS.length - 1)}`);
    const cols = intake.parseIntake(roster).columns;
    for (let i = 1; i < roster.length; i++) {
      const r = roster[i] || [];
      if (lib.normEmail(r[cols.sourceEmail]) === row.email && lib.normProgram(r[cols.program]) === lib.normProgram(scope.program) && lib.sameBatch(r[cols.batch], scope.batch)) add(r[cols.pageId], 'FOR POSTER exact row', r[cols.liveUrl]);
    }
  } catch (e) { if (!e || e.code !== 'missing_tab') throw e; }
  const [pages, updates] = await Promise.all([read(lib.TABS.pages), read(lib.TABS.updates)]);
  const pc = lib.parsePages(pages).columns, uc = lib.parseUpdates(updates).columns;
  for (const r of pages.slice(1)) if (r && lib.normEmail(r[pc.email]) === row.email && lib.normProgram(r[pc.program]) === lib.normProgram(row.program)) add(r[pc.pageId], 'FOR BLOGGER exact email/program/URL', r[pc.url]);
  for (const r of updates.slice(1)) if (r && lib.normEmail(r[uc.email]) === row.email && lib.normProgram(r[uc.program]) === lib.normProgram(row.program)) add(r[uc.pageId], 'BLOG UPDATES exact email/program');
  if (preferLive || found.size !== 1) {
    const titles = await livePageTitles();
    const exact = titles.get(lib.normName(row.title)) || [];
    const variants = row.student ? Array.from(titles.values()).flat().filter(p => p && pageTitleMatches(p.title, row.student, row.program)) : [];
    const live = [...new Map([...exact, ...variants].filter(p => lib.text(p.url) === row.url).map(p => [p.id,p])).values()];
    for (const p of live) {
      const id = exactPageId(p.id);
      if (!id || liveFound.has(id)) continue;
      liveFound.set(id, {id, sources:[...(found.get(id) ? found.get(id).sources : []), 'authenticated Blogger title and URL']});
    }
    if (liveFound.size) return Array.from(liveFound.values());
  }
  return Array.from(found.values());
}

function pageListLinkId(value) {
  const raw = lib.text(value);
  if (/^[A-Za-z0-9_-]{10,}$/.test(raw)) return raw;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return '';
    if (url.hostname === 'docs.google.com') return (url.pathname.match(/^\/spreadsheets\/d\/([A-Za-z0-9_-]{10,})/) || [])[1] || '';
    if (url.hostname === 'drive.google.com') return (url.pathname.match(/^\/file\/d\/([A-Za-z0-9_-]{10,})/) || [])[1] || (url.pathname === '/open' && /^[A-Za-z0-9_-]{10,}$/.test(url.searchParams.get('id') || '') ? url.searchParams.get('id') : '');
  } catch (_) {}
  return '';
}

function markPageIdDuplicates(rows) {
  const ids = new Map();
  for (const row of rows) if (row.exactId) ids.set(row.exactId, (ids.get(row.exactId) || 0) + 1);
  for (const row of rows) if (row.exactId && ids.get(row.exactId) > 1 && !row.reasons.includes('duplicate page ID in linked list')) {
    row.reasons.push('duplicate page ID in linked list'); row.state = 'held';
  }
}

/* Phase 2 results are required for the shared-link input. The official
   result source may verify conflicts for the same roster; a page-list RESULT
   column by itself is never an official result. Nothing is saved here. */
async function existingPageOfficial(body, batch, scope) {
  const explicit = lib.text(body.resultsLink), legacy = lib.text(body.link), pageList = lib.text(body.pageListLink);
  const legacyId = pageListLinkId(legacy), pageListId = pageListLinkId(pageList);
  const fallback = legacy && legacy !== pageList && !(legacyId && legacyId === pageListId) ? legacy : '';
  let link = explicit || lib.text(batch && batch.source && batch.source.link);
  let sourceFrom = explicit ? 'Phase 3 official results link' : link ? 'saved Phase 2 source' : '';
  if (!link) {
    try {
      const matching = (await readResultLinks()).filter(r => lib.normProgram(r.program) === lib.normProgram(scope.program) && lib.sameBatch(r.batch,scope.batch) && lib.text(r.link));
      const unique = [...new Set(matching.map(r => lib.text(r.link)))];
      if (unique.length === 1) { link = unique[0]; sourceFrom = 'exact RESULT LINKS record'; }
      else if (unique.length > 1) return {evidence:[], source:{state:'ambiguous', reason:'Multiple official result links exist for this exact program and batch; choose the official results link.'}};
    } catch (e) { if (e && e.fatal) throw e; if (!fallback) return {evidence:[], source:{state:'unavailable', reason:'The exact official result link could not be read: ' + shortSaid(e)}}; }
  }
  if (!link && fallback) { link = fallback; sourceFrom = 'provided results link'; }
  if (!link) return {evidence:[], source:{state:'not_found', reason:'No official results link was found for this exact program and batch. Saved Phase 2 roster results are still required; held or absent student results need verification from the official source.'}};
  try {
    const linked = await readLinkedSheet(link), parsed = intake.resultsFromRows(linked.rows);
    const heads = (parsed.headers || []).map(lib.normHeader);
    if (EXISTING_PAGE_HEADERS.every(h => heads.includes(h)) || parsed.fields.grade === undefined && parsed.fields.certNumber === undefined) throw lib.fail('not_results', 'The official link must contain result rows with GRADE or CERT. NO.; a Page ID list is not an official result source.', 400);
    if (!parsed.rows.length) throw lib.fail('no_students', 'No result rows were found in the official workbook.', 400);
    const source = {name:linked.name || 'the link', kind:linked.kind, linked, rows:parsed.rows};
    const detected = await existingScopeForSource(source,scope);
    if (!detected.program || !detected.batch || lib.normProgram(detected.program) !== lib.normProgram(scope.program) || !lib.sameBatch(detected.batch,scope.batch)) throw lib.fail('result_scope_mismatch', 'The official results link does not match this exact program and batch.', 400);
    const selected = parsed.rows.filter(r => (!lib.text(r.program) || lib.normProgram(r.program) === lib.normProgram(scope.program)) && (!lib.text(r.batch) || lib.sameBatch(r.batch,scope.batch)));
    if (!selected.length) throw lib.fail('no_students', 'No official result rows match this exact program and batch.', 400);
    let registration = null, registrationError = '';
    try { registration = await loadRegistration(registrationSheetId(body),{strict:true}); }
    catch (e) { if (e && e.fatal) throw e; registrationError = shortSaid(e); }
    const planned = registration ? planExistingResults(selected,registration,scope,intake.PASSING_GRADE,{emailOverrides:batch && batch.emailOverrides || {},identityConfirmations:batch && batch.identityConfirmations || {}}).students : [];
    const evidence = selected.map(raw => {
      const p = planned.find(s => s.line === raw.line) || {};
      const rawResult = lib.text(raw.result), explicit = intake.normalizeResult(rawResult);
      const gradeResult = intake.resultFromGrade(raw.grade,intake.PASSING_GRADE,raw.gradeScale);
      const result = explicit || (!rawResult ? gradeResult : '');
      const conflict = Boolean(explicit && gradeResult && explicit !== gradeResult);
      const reasons = [...(p.reasons || [])];
      if (rawResult && !explicit && !reasons.includes('unrecognized result status')) reasons.push('unrecognized result status');
      if (conflict && !reasons.includes('result conflicts with grade')) reasons.push('result conflicts with grade');
      if (!result && !rawResult && !reasons.includes('no valid result or grade')) reasons.push('no valid result or grade');
      const email = lib.normEmail(p.email || raw.sourceEmail);
      return {...p, line:raw.line, rowKey:p.rowKey || '', email, sourceEmail:lib.normEmail(raw.sourceEmail), fullName:lib.text(p.fullName || resultName(raw)), sourceName:resultName(raw),
        program:scope.program,batch:scope.batch,result:result || rawResult,resultRaw:rawResult,resultStatus:result,resultConflict:conflict,
        grade:lib.text(p.grade || raw.grade),gradeScale:raw.gradeScale || 0,certNumber:lib.text(raw.certNumber),examDate:lib.text(raw.examDate),
        reasons,registrationChecked:Boolean(registration),registrationMatched:Boolean(registration && !reasons.includes('registration match not found')),evidence:'official results'};
    });
    return {evidence, source:{state:'verified',link,from:sourceFrom,name:source.name,kind:source.kind,sheet:linked.sheet && (linked.sheet.picked || linked.sheet.sheetName) || '',students:evidence.length,registrationChecked:Boolean(registration),...(registrationError ? {registrationError} : {})}};
  } catch (e) {
    if (e && e.fatal) throw e;
    return {evidence:[], source:{state:'unavailable',link,from:sourceFrom,reason:shortSaid(e)}};
  }
}

/* Shared-list Phase 3 generation is separate from editing the linked list.
   It only considers verified PASSED results, checks Blogger's complete title
   listing, and never treats an incomplete Drive listing as an absent QR. */
function existingGenerationKey(batchId, email) { return 'generation_' + hash([batchId, lib.normEmail(email)]); }
function existingStudentRow(student, poster) {
  const parts = pageNameParts(student.fullName);
  return {sourceEmail:lib.normEmail(student.email), fullName:student.fullName, displayName:student.fullName,
    firstName:parts.first.join(' '), middleName:parts.middle.join(' '), lastName:parts.last.join(' ') || surnameOf(student),
    program:student.program, batch:student.batch, grade:student.grade, certNumber:student.certNumber, posterUrl:poster && poster.url || ''};
}
function pageCertificatePlaceholder(content, value) {
  const number = lib.text(value);
  if (/^(pending|for update|updating|n\/a|none|—|-)$/i.test(number)) return true;
  // Only a truly blank editable field counts; a missing field or a wrapped
  // value is not evidence that the certificate was deliberately left blank.
  return /<td[^>]*>\s*(?:<[^>]+>\s*)*MEMBERSHIP\s*NUMBER:\s*<\/td>\s*<td[^>]*>(?:\s|&nbsp;|&#(?:160|x0*a0);)*<\/td>/i.test(String(content || ''));
}
function generationPageIssues(page, student, programName, allowPending, allowDraft) {
  const fields = lib.readPageFields(page && page.content);
  const issues = [];
  if (!page || !exactPageId(page.id) || !lib.text(page.url)) issues.push('Blogger page ID or URL could not be verified');
  if (!page || !(allowDraft ? /^(LIVE|DRAFT)$/i : /^LIVE$/i).test(lib.text(page.status))) issues.push(allowDraft ? 'Blogger page is neither live nor draft' : 'Blogger page is not live');
  if (!page || !pageTitleMatches(page.title, student, student.program)) issues.push('Blogger page title differs from the saved student and program');
  if (!fields.name || !pageNameMatches(fields.name, student)) issues.push('Blogger page name differs or is missing');
  if (!programName || !fields.program || lib.normName(fields.program) !== lib.normName(programName)) issues.push('Blogger page program differs or is missing');
  const number = lib.text(fields.membershipNo), pending = pageCertificatePlaceholder(page && page.content, number);
  if (number !== lib.text(student.certNumber) && !(allowPending && pending)) issues.push('Blogger page certificate number differs or is missing');
  return issues;
}
async function existingQrInventory(settings, scope) {
  const rootId = qrRootId(settings), folderName = qrFolderName(scope.program, scope.batch);
  const list = async (query) => {
    const all = [], seen = new Set(); let token = '';
    do {
      if (seen.has(token) || seen.size >= 100) throw new Error('Drive listing could not be fully checked');
      seen.add(token);
      const path = '/drive/v3/files?q=' + encodeURIComponent(query) + '&fields=' + encodeURIComponent('nextPageToken,incompleteSearch,files(id,name,description,mimeType,trashed)') +
        '&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true' + (token ? '&pageToken=' + encodeURIComponent(token) : '');
      const data = await via('drive', 'get', path);
      if (!data || !Array.isArray(data.files) || data.incompleteSearch === true) throw new Error('Drive returned an incomplete listing');
      all.push(...data.files.filter(f => f && f.id && !f.trashed)); token = data.nextPageToken || '';
    } while (token);
    return all;
  };
  try {
    const root = await list(`'${rootId.replace(/'/g, "\\'")}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`);
    const folders = root.filter(f => lib.text(f.name).toUpperCase() === folderName.toUpperCase());
    if (folders.length > 1) return {rootId, root, folderName, state:'ambiguous', files:[], error:'multiple QR folders have this program and batch name'};
    const folder = folders[0] || null;
    const files = folder ? await list(`'${String(folder.id).replace(/'/g, "\\'")}' in parents and trashed = false`) : [];
    return {rootId, root, folderName, folder, state:folder ? 'available' : 'missing_folder', files};
  } catch (e) { if (e && e.fatal) throw e; return {rootId, root:[], folderName, state:'unavailable', files:[], error:shortSaid(e)}; }
}
async function existingQrFor(row, url, inventory, saved) {
  const info = {state:'missing', folder:inventory.folderName, folderId:inventory.folder && inventory.folder.id || '', target:url};
  if (inventory.state === 'unavailable' || inventory.state === 'ambiguous') return {...info, state:'held', reason:inventory.error || 'QR folder could not be checked completely'};
  if (!url) return {...info, state:'planned', reason:'QR will be generated after the new live page is verified'};
  const target = lib.text(url), known = saved && lib.text(saved.qrFileId);
  const letters = value => lib.text(value).normalize('NFC').toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');
  const surname = letters(row.lastName), first = letters(row.firstName).charAt(0);
  const filename = file => {
    const name = lib.text(file.name).toUpperCase();
    return surname && (name === `${surname}.PNG` || first && name === `${surname}_${first}.PNG` || new RegExp('^' + surname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '_[0-9]+\\.PNG$').test(name));
  };
  const files = inventory.files || [];
  const targetFiles = files.filter(f => lib.text(f.description) === target);
  const candidates = files.filter(f => filename(f) || String(f.id) === known || lib.text(f.description) === target);
  const matched = [], uncertain = [];
  if (candidates.length > 25) return {...info, state:'held', reason:'more than 25 QR candidates match this name or reference; review the folder before generating'};
  if (targetFiles.length > 1) return {...info, state:'held', reason:'multiple QR files claim this exact page URL; review before generating'};
  if (known && !files.some(f => String(f.id) === known)) {
    try {
      const file = await via('drive', 'get', `/drive/v3/files/${encodeURIComponent(known)}?fields=id,name,description,trashed,mimeType&supportsAllDrives=true`);
      if (file && String(file.id) === known && !file.trashed) candidates.push(file);
    } catch (e) { if (e && e.status !== 404) { if (e.fatal) throw e; return {...info, state:'held', reason:'the previously saved QR could not be checked'}; } }
  }
  for (const f of candidates.slice(0, 25)) {
    if (String(f.id) === known || lib.text(f.description) === target || /^image\/png$/i.test(lib.text(f.mimeType)) || !f.mimeType) {
      try {
        const bytes = await google.driveDownload(String(f.id), google.bloggerClient());
        if (scanPng(bytes) === target) matched.push(f);
        else if (String(f.id) === known || lib.text(f.description) === target) uncertain.push(f);
      } catch (_) { if (String(f.id) === known || lib.text(f.description) === target) uncertain.push(f); }
    }
  }
  if (uncertain.length) return {...info, state:'held', reason:'a QR file linked to this page could not be scanned to its exact URL; inspect before generating'};
  if (matched.length > 1) return {...info, state:'held', reason:'multiple QR images scan to this page; review before generating'};
  if (matched.length === 1) return {...info, state:'matched', fileId:String(matched[0].id), fileName:lib.text(matched[0].name), url:`https://drive.google.com/file/d/${matched[0].id}/view`, verified:true, reason:'an existing QR scans to this exact page URL; it will not be overwritten'};
  return {...info, reason:inventory.state === 'missing_folder' ? 'the QR batch folder is absent' : 'no matching QR found in the complete batch folder listing'};
}
function existingQrWriteState(settings, inventory) {
  return {rootId:inventory.rootId, root:inventory.root, folders:new Map(inventory.folder ? [[inventory.folderName, inventory.folder.id]] : []),
    files:new Map(inventory.folder ? [[inventory.folder.id, inventory.files]] : []), used:new Map(), claimed:new Map(), size:qrSize(settings), replace:false};
}
async function existingGenerationPlan(batch, rows, savedPages, wb, programs, posterByEmail, options) {
  const target = options && options.generationTarget ? lib.normEmail(options.generationTarget) : '';
  const cohort = options && options.cohort || pageListCohort(batch,options);
  const passers = cohort.students.filter(s => s.phase3Eligible && s.result === 'PASSED' && lib.normProgram(s.program) === lib.normProgram(batch.scope.program) && (!target || lib.normEmail(s.email) === target));
  const generation = [], program = programs.find(p => lib.normProgram(p.program) === lib.normProgram(batch.scope.program));
  const programName = program && program.programName || '';
  let titles = null, titlesError = '', inventory = null;
  const getTitles = async () => {
    if (!titles && !titlesError) try { titles = await livePageTitles(); }
    catch (e) { if (e && e.fatal) throw e; titlesError = shortSaid(e); }
    return titles;
  };
  const getInventory = async () => { if (!inventory) inventory = await existingQrInventory(wb.settings, batch.scope); return inventory; };
  const titleOf = student => intake.titleNameOf(existingStudentRow(student));
  const pageKey = page => JSON.stringify([String(page && page.id || ''), lib.text(page && page.url)]);
  for (const student of passers) {
    const email = lib.normEmail(student.email), key = existingGenerationKey(batch.id, email), prior = savedPages.find(p => p.id === existingPageRecordId(batch.id, email));
    const linked = rows.filter(r => lib.normProgram(r.program) === lib.normProgram(student.program) && (lib.normEmail(r.email) === email || !r.student && pageNameMatches(r.fullName, student)));
    const verifiedLinked = linked.filter(r => r.page && ['ready','already_current','page_verified_poster_not_checked'].includes(r.state));
    const reference = linked.find(r => r.generationCandidate && r.student && r.state === 'needs_generation');
    const explicit = linked.filter(r => !r.generationCandidate && (r.exactId || r.url || r.suppliedId));
    const poster = posterByEmail.get(email) || null;
    const base = {rowKey:key, email, sourceEmail:reference && reference.sourceEmail || '', fullName:student.fullName, program:student.program, batch:student.batch, result:student.result,
      title:titleOf(student), student, generation:true, poster, state:'held', reasons:[]};
    const sameNames = cohort.byName(student.fullName,student.program);
    if (sameNames.length > 1) { generation.push({...base, action:'page', reasons:['multiple saved students share this name and program; resolve the identities before generating']}); continue; }
    const qrItem = (page, linkedRow) => ({...base, rowKey:key + '_qr', action:'qr', pageId:String(page.id), url:page.url, title:page.title,
      linkedRowKey:linkedRow && linkedRow.rowKey || '', page, state:'held', reasons:[]});
    if (verifiedLinked.length) {
      if (verifiedLinked.length !== 1) { generation.push({...base, action:'page', reasons:['multiple linked rows are verified for this saved student; review duplicates']}); continue; }
      const row = verifiedLinked[0], page = row.page;
      if (prior && prior.status === 'REVIEW') { generation.push({...base, action:'page', pageId:prior.pageId || '', url:prior.url || '', state:'interrupted', reasons:['previous independent page operation is uncertain; inspect and reconcile before retrying']}); continue; }
      // A linked page update must first replace its certificate placeholder.
      // The QR-only shortcut is for an exact current certificate, not a page
      // that still needs a verified poster/content update.
      if (row.certificatePlaceholder) continue;
      const qr = await existingQrFor(existingStudentRow(student), page.url, await getInventory(), prior);
      if (qr.state === 'matched') continue;
      const item = qrItem(page, row); item.qr = qr;
      if (prior && prior.qrStatus === 'REVIEW') { item.state = 'interrupted'; item.reasons.push('previous QR operation is uncertain; inspect and reconcile before retrying'); }
      else if (qr.state === 'held') item.reasons.push(qr.reason);
      else { item.state = 'ready'; item.reasons = []; }
      if (item.state === 'ready') item.fingerprint = hash({kind:'independent_qr', scope:batch.scope, batchFingerprint:batch.fingerprint, email, page:pageKey(page), title:page.title, status:page.status, qr, saved:prior && prior.qrStatus || ''});
      generation.push(item);
      continue;
    }
    if (explicit.length) {
      // An existing linked reference with conflicting or unreadable evidence
      // must never be bypassed by making another page or QR.
      generation.push({...base, action:'page', linkedRowKey:explicit[0].rowKey, reasons:['linked page row is held; resolve its Page ID, URL or identity conflict before generating']});
      continue;
    }
    if (linked.length && !reference) { generation.push({...base, action:'page', linkedRowKey:linked[0].rowKey, reasons:['linked row is held; resolve its page reference or linked identity before generating']}); continue; }
    if (prior && prior.status === 'REVIEW') { generation.push({...base, action:'page', pageId:prior.pageId || '', url:prior.url || '', state:'interrupted', reasons:['previous independent page operation is uncertain; inspect and reconcile before retrying']}); continue; }
    const item = {...base, action:'page', linkedRowKey:reference && reference.rowKey || '', pageExists:false};
    const known = new Map();
    const add = (id, source) => { const exact = exactPageId(id); if (exact && !known.has(exact)) known.set(exact, source); };
    if (prior && prior.pageId) add(prior.pageId, 'saved page history');
    if (student.pageId) add(student.pageId, 'Phase 1 roster');
    for (const p of wb.pages.rows) if (lib.normEmail(p.email) === email && lib.normProgram(p.program) === lib.normProgram(student.program)) add(p.pageId, 'FOR BLOGGER exact email/program');
    for (const u of wb.updates.rows) if (lib.normEmail(u.email) === email && lib.normProgram(u.program) === lib.normProgram(student.program)) add(u.pageId, 'BLOG UPDATES exact email/program');
    const found = await getTitles();
    if (!found) { item.reasons.push('Blogger title listing could not be fully checked; no page will be created: ' + titlesError); generation.push(item); continue; }
    const actual = Array.from(found.values()).flat().filter(p => p && pageTitleMatches(p.title, student, student.program));
    const uniqueActual = [...new Map(actual.map(p => [String(p.id), p])).values()];
    if (uniqueActual.length > 1) { item.reasons.push('multiple Blogger pages match this saved student and program; review duplicates before generating'); generation.push(item); continue; }
    if (uniqueActual.length === 1) add(uniqueActual[0].id, 'authenticated Blogger title');
    if (known.size > 1) { item.reasons.push('multiple exact page references match this student and program; no page was guessed'); generation.push(item); continue; }
    const id = known.size === 1 ? [...known.keys()][0] : '';
    if (student.liveUrl && uniqueActual.length === 1 && lib.text(uniqueActual[0].url) && lib.text(uniqueActual[0].url) !== lib.text(student.liveUrl)) { item.reasons.push('authenticated Blogger URL differs from the saved Phase 1 reference; inspect before generating'); generation.push(item); continue; }
    let page = null;
    if (id) {
      try { page = await getPage(id); }
      catch (e) { if (e && e.fatal) throw e; item.reasons.push('a known Blogger page reference could not be read; inspect before generating another page'); generation.push(item); continue; }
      if (student.liveUrl && lib.text(page.url) && lib.text(page.url) !== lib.text(student.liveUrl)) { item.reasons.push('authenticated Blogger URL differs from the saved Phase 1 reference; inspect before generating'); generation.push(item); continue; }
      const issues = generationPageIssues(page, student, programName, true);
      if (issues.length) { item.reasons.push(...issues); item.pageId = id; item.url = lib.text(page.url); generation.push(item); continue; }
      const other = savedPages.find(p => p.id !== (prior && prior.id) && (p.pageId === id || p.url === page.url));
      if (other) { item.reasons.push('this exact page is already linked to another independent student or batch'); generation.push(item); continue; }
      item.pageExists = true; item.page = page; item.pageId = id; item.url = page.url; item.title = page.title; item.idSource = [...known.values()][0];
      const qr = await existingQrFor(existingStudentRow(student), page.url, await getInventory(), prior);
      if (qr.state !== 'matched') {
        const qrRow = qrItem(page, reference); qrRow.qr = qr;
        if (prior && prior.qrStatus === 'REVIEW') { qrRow.state = 'interrupted'; qrRow.reasons.push('previous QR operation is uncertain; inspect and reconcile before retrying'); }
        else if (qr.state === 'held') qrRow.reasons.push(qr.reason);
        else qrRow.state = 'ready';
        if (qrRow.state === 'ready') qrRow.fingerprint = hash({kind:'independent_qr', scope:batch.scope, batchFingerprint:batch.fingerprint, email, page:pageKey(page), title:page.title, status:page.status, qr, saved:prior && prior.qrStatus || ''});
        generation.push(qrRow);
      }
    } else {
      if (prior && prior.pageId) { item.reasons.push('the saved page reference is not an exact Page ID'); generation.push(item); continue; }
      const inventory = await getInventory();
      item.qr = {state:'planned', folder:qrFolderName(student.program, student.batch), reason:'QR will be generated for the new live page after Blogger verifies it'};
      if (inventory.state === 'ambiguous' || inventory.state === 'unavailable') item.reasons.push('QR folder could not be verified before page creation: ' + (inventory.error || 'incomplete Drive listing'));
    }
    if (!lib.formatGrade(student.grade) || !lib.text(student.certNumber) || /^FOR UPDATE$/i.test(lib.text(student.certNumber))) item.reasons.push('saved grade or certificate number missing');
    if (!programName) item.reasons.push('program name is not configured; no page will be created');
    const updates = wb.updates.rows.filter(u => lib.normEmail(u.email) === email && lib.normProgram(u.program) === lib.normProgram(student.program));
    if (updates.length > 1) item.reasons.push('multiple BLOG UPDATES password records match; review before generating');
    const dates = datesFor(lib.dateRowFor(student.program, student.batch, wb.dates.rows), wb.settings);
    if (!dates.since || !dates.until) item.reasons.push('membership dates are missing');
    const synthetic = existingStudentRow(student, poster);
    const update = updates[0] || null, password = pagePassword(synthetic, update, wb.settings);
    if (!password) item.reasons.push('page password could not be determined');
    if (!poster) item.reasons.push('poster Drive folder not supplied; no page will be created or updated');
    else if (poster.state !== 'matched') item.reasons.push(poster.state === 'ambiguous' ? 'more than one poster matches; review before creating or updating a page' : poster.state === 'scan_incomplete' ? 'poster listing is incomplete; absence or uniqueness cannot be verified' : 'no matching poster found; no page will be created or updated');
    else {
      const facts = await posterFacts(poster.url);
      if (facts.posterStatus !== 'READY' || facts.posterFileId !== poster.fileId) item.reasons.push('matched poster could not be read from Drive');
      else {
        poster.accessible = true;
        const picture = await pagePicture(synthetic, null);
        if (!picture.url || picture.from !== 'poster' || picture.note) item.reasons.push('poster could not be verified for the public page');
        else {
          const width = page && intake.driveFileId(lib.readPageFields(page.content).photo) === poster.fileId ? Math.max(photoWidth(), lib.photoWidthOf(lib.readPageFields(page.content).photo)) : photoWidth();
          picture.url = lib.normalizePhoto(poster.url, width).url; poster.width = width;
          const data = {photo:picture.url, name:student.fullName, programName, membershipNo:student.certNumber, finalGrade:lib.formatGrade(student.grade), password, since:dates.since, until:dates.until};
          const expected = {name:student.fullName, program:programName, grade:lib.formatGrade(student.grade), certificateNumber:student.certNumber, since:dates.since, validUntil:dates.until, posterFileId:poster.fileId, photoWidth:width};
          item.expected = expected; item.password = password;
          if (page) {
            const next = updateContent(page.content, synthetic, {programName, since:dates.since, until:dates.until, password, update}, picture, {settings:wb.settings});
            item.nextContent = next.content; item.changes = next.fields; item.needsUpdate = next.changed || lib.normName(page.title) !== lib.normName(item.title);
          } else {
            const template = await templateContent();
            const made = lib.newPageContent(data, {logoUrl:logoUrl(), template:template.content});
            item.nextContent = made.content; item.changes = ['new page', 'QR']; item.needsUpdate = true;
            const fields = lib.readPageFields(made.content);
            if (fields.name !== expected.name || fields.program !== expected.program || fields.membershipNo !== expected.certificateNumber || fields.finalGrade !== expected.grade || fields.password !== password || fields.since !== expected.since || fields.validUntil !== expected.validUntil || fields.dateOfMembership !== expected.since || intake.driveFileId(fields.photo) !== poster.fileId) item.reasons.push('the page template could not supply all required fields; no page will be created');
          }
        }
      }
    }
    if (item.reasons.length) { generation.push(item); continue; }
    if (page && !item.needsUpdate && prior && prior.status === 'VERIFIED' && prior.pageId === id && prior.url === page.url) item.state = 'already_current';
    else item.state = 'ready';
    item.fingerprint = hash({kind:'independent_page', scope:batch.scope, batchFingerprint:batch.fingerprint, email, linkedRowKey:item.linkedRowKey, title:item.title, id:id, page:pageKey(page), content:page && page.content || '', next:item.nextContent, poster:poster.fileId, dates, saved:prior && prior.status || ''});
    generation.push(item);
  }
  return generation;
}

/* Optional linked inputs may only enrich the exact saved roster. An official
   result or historical snapshot never adds a student to this cohort. */
function phase1RosterMatch(rows, student) {
  const email = lib.normEmail(student && student.email), name = lib.text(student && (student.fullName || student.sourceName));
  const rosterName = row => ({firstName:row.firstName, lastName:row.lastName, middleName:row.middleName, fullName:row.displayName || row.fullName});
  const byEmail = email ? rows.filter(row => lib.normEmail(row.sourceEmail) === email) : [];
  if (byEmail.length) return byEmail.length === 1 && (!name || pageNameMatches(name, rosterName(byEmail[0]))) ? byEmail[0] : null;
  const byName = name ? rows.filter(row => pageNameMatches(name, rosterName(row))) : [];
  return byName.length === 1 ? byName[0] : null;
}
function cohortStudent(row, student) {
  const roster = phase1RosterMatch(row, student);
  if (!roster) return null;
  const canonicalEmail = lib.normEmail(roster.sourceEmail);
  if (!intake.isEmail(canonicalEmail) || student.registrationChecked === false && lib.normEmail(student.email) && lib.normEmail(student.email) !== canonicalEmail) return null;
  return {...student, email:canonicalEmail, fullName:roster.displayName || student.fullName, program:roster.program, batch:roster.batch};
}

/* Check the optional shared FOR BLOGGER list against the saved Phase 1 cohort.
   This is read-only; URL identity is confirmed through the authenticated
   Blogger API rather than requesting arbitrary URLs from the linked file. */
async function existingPageListPreview(body, options) {
  const sourceLink = lib.text(body.pageListLink);
  if (body.file) throw lib.fail('page_link_required', 'File upload is no longer supported here. Paste the shared Google Sheets or Drive workbook link instead.', 400);
  if (!sourceLink) throw lib.fail('page_link_required', 'Paste the shared Google Sheets or Drive workbook link of the existing Blogger page list.', 400);
  const id = pageListLinkId(sourceLink);
  if (!id) throw lib.fail('bad_link', 'Enter a shared Google Sheets or Drive workbook link, not an individual Blogger page URL.', 400);
  let scope = {program:lib.text(body.program),batch:lib.text(body.batch)};
  if (!scope.program || !scope.batch) {
    const officialLink = lib.text(body.resultsLink || body.link);
    if (officialLink) scope = (await existingResultsScope({...body,link:officialLink})).scope;
    if (!scope.program || !scope.batch) throw lib.fail('scope_required','Choose the exact program and batch for the shared page list.',400);
  }
  const phase1 = phase1Cohort(await readIntakeTab(), scope, { exact: true });
  requirePhase2(phase1);
  scope = {program:phase1.program,batch:phase1.batch};
  const saved = (await existingResultsView({...body,...scope})).batch;
  let batch = saved ? {...saved,id:saved.id || existingBatchId(scope.program,scope.batch),scope:scope} : {id:existingBatchId(scope.program,scope.batch),scope,students:[],held:[],fingerprint:''};
  const rosterStudents = phase1.rows.filter(row => intake.resultOf(row, intake.PASSING_GRADE) && intake.isEmail(row.sourceEmail)).map(row => ({...studentBase(row), result:intake.resultOf(row,intake.PASSING_GRADE), grade:row.grade, certNumber:row.certNumber, pageId:row.pageId, liveUrl:row.liveUrl, source:'phase1 roster'}));
  const known = new Set(rosterStudents.map(student => lib.normEmail(student.email)));
  const legacy = (saved && Array.isArray(saved.students) ? saved.students : []).map(student => cohortStudent(phase1.rows, student)).filter(student => student && !known.has(lib.normEmail(student.email)) && !phase1.rows.some(row => lib.normEmail(row.sourceEmail) === lib.normEmail(student.email) && intake.resultOf(row,intake.PASSING_GRADE)));
  batch.students = [...rosterStudents, ...legacy];
  batch.held = (saved && Array.isArray(saved.held) ? saved.held : []).map(student => cohortStudent(phase1.rows, student)).filter(Boolean);
  let file;
  let tabs;
  try { tabs = await via('sheets', 'metaIn', id); }
  catch (e) {
    const office = e && e.status === 400 && /Office file|not supported for this document/i.test(String(e.googleMessage || ''));
    if (!office) throw sheetsError(e, 'The shared page-list workbook could not be opened');
    let bytes, name = 'linked workbook';
    try { bytes = await google.driveDownload(id, google.bloggerClient()); }
    catch (err) { throw lib.fail('link_unreadable', `The linked workbook could not be downloaded: ${shortSaid(err)}. Share it with the connected account.`, 400); }
    try { name = (await google.driveName(id, google.bloggerClient())).name || name; } catch (_) {}
    file = {kind:'drive-xlsx', name, bytes};
  }
  if (tabs) {
    const names = tabs.map(t => lib.text((t.properties || t).title)).filter(Boolean);
    if (names.length > 100) throw lib.fail('page_sheet_limit', 'This workbook has more than 100 tabs; use a smaller shared workbook.', 400);
    const matching = [];
    for (const name of names) {
      const header = await via('sheets', 'readIn', id, name, 'A1:ZZ1', 'FORMATTED_STRING');
      const heads = ((header || [])[0] || []).map(lib.normHeader);
      if (EXISTING_PAGE_HEADERS.every(h => heads.filter(x => x === h).length === 1)) matching.push(name);
    }
    if (matching.length !== 1) throw lib.fail('page_sheet_ambiguous', 'The linked workbook must contain exactly one sheet with all eight page-list headers.', 400);
    const rows = await via('sheets', 'readIn', id, matching[0], 'A1:ZZ', 'FORMATTED_STRING');
    const unformatted = await via('sheets', 'readIn', id, matching[0], 'A1:ZZ', 'UNFORMATTED_VALUE');
    const types = (unformatted || []).map(r => (r || []).map(v => typeof v === 'number' ? 'n' : typeof v === 'string' ? 's' : ''));
    file = {kind:'google-sheet', name:tabs.workbookTitle || matching[0], sheetName:matching[0], rows:rows || [], types};
  }
  if (file.kind === 'drive-xlsx') {
    if (file.bytes.length > 4 && file.bytes.readUInt32LE(0) === 0x04034b50) {
      let sheets;
      try { sheets = xlsx.readSheets(file.bytes, {cellTypes:true}); }
      catch (e) { throw lib.fail('bad_file', e.message || 'The workbook could not be read.', 400); }
      const matching = sheets.filter(sheet => {
        const heads = ((sheet.rows || [])[0] || []).map(lib.normHeader);
        return EXISTING_PAGE_HEADERS.every(header => heads.filter(h => h === header).length === 1);
      });
      if (matching.length !== 1) throw lib.fail('page_sheet_ambiguous', 'The workbook must contain exactly one sheet with all eight page-list headers; choose the correct sheet in the shared workbook.', 400);
      file.rows = matching[0].rows; file.sheetName = matching[0].sheetName; file.types = matching[0].types;
    } else {
      file.kind = 'drive-csv';
      file.rows = intake.parseCsv(file.bytes.toString('utf8'));
    }
  }
  const official = await existingPageOfficial(body,batch,scope);
  official.evidence = (official.evidence || []).map(student => cohortStudent(phase1.rows, student)).filter(Boolean);
  const evidenceFingerprint = hash({scope,source:official.source && {state:official.source.state,link:official.source.link || '',registrationChecked:official.source.registrationChecked},evidence:official.evidence});
  batch = {...batch,fingerprint:hash([batch.fingerprint || '',evidenceFingerprint])};
  const cohort = pageListCohort(batch,{program:scope.program,batch:scope.batch,evidence:official.evidence});
  const savedPages = await store.list(EXISTING_PAGES);
  const rows = pageListPlan(file.rows, batch, {program:scope.program,batch:scope.batch,evidence:official.evidence,types:file.types, overrides:body.pageIdOverrides,
    savedCorrections:savedPages.filter(r => r.batchId === batch.id)});
  for (const row of rows) {
    if (lib.normProgram(row.program) !== lib.normProgram(scope.program)) continue;
    const roster = phase1RosterMatch(phase1.rows, {email:row.email, fullName:row.fullName});
    if (!roster) continue;
    const savedId = exactPageId(roster.pageId), savedUrl = lib.text(roster.liveUrl);
    if (savedId && row.exactId && savedId !== row.exactId || savedUrl && row.url && savedUrl !== row.url) {
      row.state = 'held'; row.reasons.push('linked Page ID or URL differs from the saved Phase 1 reference; inspect before updating');
    } else if (savedId && savedUrl && row.generationCandidate && !row.suppliedId && !row.url) {
      row.pageId = savedId; row.exactId = savedId; row.url = savedUrl; row.idSource = 'Phase 1 roster'; row.generationCandidate = false;
      if (/^(LIVE|PUBLISHED)$/i.test(lib.text(roster.pageStatus))) { row.status = 'LIVE'; if (!row.reasons.length) row.state = 'needs_page_verification'; }
      else { row.state = 'held'; row.reasons.push('the Phase 1 page is not marked live; verify its status before updating'); }
    } else if (savedId && !row.exactId && !row.suppliedId && savedUrl && row.url === savedUrl) {
      row.pageId = savedId; row.exactId = savedId; row.idSource = 'Phase 1 roster'; row.reasons = row.reasons.filter(reason => !reason.startsWith('missing or invalid exact page ID'));
      if (!row.reasons.length) row.state = 'needs_page_verification';
    } else if (savedUrl && row.exactId && (!savedId || savedId === row.exactId) && !row.url) {
      row.url = savedUrl; row.reasons = row.reasons.filter(reason => reason !== 'invalid HTTPS page URL');
      if (!row.reasons.length) row.state = 'needs_page_verification';
    }
  }
  if (!rows.length && !cohort.students.some(s => s.phase3Eligible && s.result === 'PASSED')) throw lib.fail("empty_page_list", "No page entries were found in the list.", 400);
  const [view, wb] = await Promise.all([emailView(), loadWorkbook()]);
  const programs = view.programs;
  const targets = options && options.targetKeys instanceof Set ? new Set(options.targetKeys) : null;
  const generationTarget = options && options.generationTarget ? lib.normEmail(options.generationTarget) : '';
  if (targets && generationTarget) for (const row of rows) if (lib.normEmail(row.email) === generationTarget && lib.normProgram(row.program) === lib.normProgram(batch.scope.program)) targets.add(row.rowKey);
  for (const row of rows) {
    if ((targets && !targets.has(row.rowKey)) || row.exactId || row.invalidOverride || !row.student || !row.title || !row.url) continue;
    const candidates = await exactPageCandidates(row, batch.scope);
    if (candidates.length === 1) {
      row.pageId = candidates[0].id; row.exactId = candidates[0].id; row.idSource = candidates[0].sources.join(', ');
      row.reasons = row.reasons.filter(r => !r.startsWith('missing or invalid exact page ID'));
      if (!row.reasons.length) row.state = 'needs_page_verification';
    } else row.reasons.push(candidates.length ? 'multiple exact page IDs match; no ID was guessed' : 'exact page ID could not be recovered uniquely; no ID was guessed');
  }
  markPageIdDuplicates(rows);
  const check = rows.filter(row => row.state === "needs_page_verification" && (!targets || targets.has(row.rowKey)));
  if (targets) for (const row of rows) if (row.state === 'needs_page_verification' && !targets.has(row.rowKey)) {
    row.state = 'not_checked'; row.reasons.push('not selected for this update chunk');
  }
  await runPages(check, async row => {
    try {
      let page;
      try { page = await getPage(row.pageId); }
      catch (e) {
        if (e && e.fatal) throw e;
        if (!e || e.status !== 404 || row.idSource === 'staff exact ID' || row.idSource.includes('authenticated Blogger') || !row.student || !row.title || !row.url) throw e;
        const candidates = await exactPageCandidates(row, batch.scope, true);
        if (candidates.length !== 1 || candidates[0].id === row.pageId) {
          if (candidates.length > 1) row.reasons.push('multiple exact page IDs match; no ID was guessed');
          throw e;
        }
        const candidate = candidates[0];
        row.pageId = candidate.id; row.exactId = candidate.id; row.idSource = candidate.sources.join(', ');
        page = await getPage(candidate.id);
      }
      const fields = lib.readPageFields(page.content);
      const program = programs.find(p => lib.normProgram(p.program) === lib.normProgram(row.program));
      const reasons = [];
      if (String(page.id || "") !== row.pageId) reasons.push("Blogger page ID differs");
      if (lib.text(page.url) !== row.url) reasons.push("Blogger URL differs from linked URL");
      if (!/^LIVE$/i.test(lib.text(page.status))) reasons.push("Blogger page is not live");
      if (lib.normName(page.title) !== lib.normName(row.title) && !(pageTitleMatches(page.title, row.student, row.program) && pageTitleMatches(row.title, row.student, row.program))) reasons.push("Blogger page title differs from linked title");
      if (!lib.text(fields.name) || !pageNameMatches(fields.name, row.student)) reasons.push("Blogger page name differs or is missing");
      if (!program || !lib.text(fields.program) || lib.normName(fields.program) !== lib.normName(program.programName)) reasons.push("Blogger page program differs or is missing");
      const number = lib.text(fields.membershipNo), expected = lib.text(row.student.certNumber);
      const placeholder = !!expected && !pageCertificatePlaceholder('', expected) && number !== expected && pageCertificatePlaceholder(page.content, number);
      if (placeholder) row.certificatePlaceholder = true;
      if (!expected || pageCertificatePlaceholder('', expected) || (number !== expected && !placeholder)) reasons.push("Blogger page certificate number differs or is missing");
      const recordId = existingPageRecordId(batch.id, row.email);
      const saved = savedPages.find(r => r.id === recordId);
      const other = savedPages.find(r => r.id !== recordId && (r.pageId === row.pageId || r.url === row.url));
      if (saved && (saved.pageId !== row.pageId || saved.url !== row.url)) reasons.push('a different exact page is already linked to this student');
      if (other) reasons.push('this exact page is already linked to a different student or batch');
      if (saved && saved.status === 'REVIEW') reasons.push('previous Blogger update is uncertain; inspect and reconcile before retrying');
      row.savedLink = saved ? {status:saved.status, pageId:saved.pageId, url:saved.url, backupId:saved.backupId || '', error:saved.error || ''} : null;
      row.page = page; row.programName = program && program.programName || '';
      row.reasons.push(...reasons);
      row.state = reasons.length ? 'held' : 'page_verified_poster_not_checked';
      if (saved && saved.status === 'REVIEW') row.state = 'interrupted';
    } catch (e) {
      if (e && e.fatal) throw e;
      row.state = "held";
      row.reasons.push("Blogger page could not be authenticated and read");
    }
  });
  markPageIdDuplicates(rows);
  // Poster discovery is read-only and independent of FOR POSTER. A partial
  // Drive listing cannot prove either uniqueness or absence, so it is held.
  let posterScan = null;
  const posterByEmail = new Map();
  const folderInput = lib.text(body.posterFolder);
  if (folderInput) {
    const folder = intake.driveFolderId(folderInput) || (/^[A-Za-z0-9_-]{10,}$/.test(folderInput) ? folderInput : "");
    if (!folder) throw lib.fail("bad_folder", "Enter a Google Drive poster folder link or folder ID.", 400);
    const listing = await listImages(folder);
    const passers = cohort.students.filter(s => s.phase3Eligible && s.result === 'PASSED');
    const candidates = passers.map((s, i) => ({row:i + 1, fullName:s.fullName, lastName:surnameOf(s), program:s.program, batch:s.batch}));
    const matched = lib.matchPhotos(candidates, listing.files);
    for (const match of matched.matches) {
      const student = passers[match.row.row - 1];
      if (student) posterByEmail.set(lib.normEmail(student.email), {state:listing.truncated ? "scan_incomplete" : "matched", fileId:match.file.id, fileName:match.file.name, thumb:match.file.thumb || thumbOf(match.file), previewUrl:match.file.previewUrl || thumbOf(match.file, 1600) || lib.normalizePhoto(`https://drive.google.com/file/d/${match.file.id}/view`, 1600).url, width:photoWidth(), public:Boolean(match.file.public), url:`https://drive.google.com/file/d/${match.file.id}/view`});
    }
    for (const match of matched.ambiguous) {
      const student = passers[match.row.row - 1];
      if (student) posterByEmail.set(lib.normEmail(student.email), {state:"ambiguous", files:match.files.map(f => ({fileId:f.id, fileName:f.name, thumb:f.thumb || thumbOf(f), previewUrl:f.previewUrl || thumbOf(f, 1600) || lib.normalizePhoto(`https://drive.google.com/file/d/${f.id}/view`, 1600).url, url:`https://drive.google.com/file/d/${f.id}/view`}))});
    }
    for (const student of passers) {
      if (!posterByEmail.has(lib.normEmail(student.email))) posterByEmail.set(lib.normEmail(student.email), {state:listing.truncated ? "scan_incomplete" : "missing"});
    }
    for (const row of rows) {
      if (!row.student || row.student.result !== "PASSED") continue;
      row.poster = posterByEmail.get(lib.normEmail(row.student.email));
    }
    posterScan = {folderId:folder, files:listing.files.length, truncated:listing.truncated};
  }
  for (const row of rows) {
    if ((targets && !targets.has(row.rowKey)) || row.state !== 'page_verified_poster_not_checked' || !row.page || !row.poster || row.poster.state !== 'matched') continue;
    const facts = await posterFacts(row.poster.url);
    if (facts.posterStatus !== 'READY' || facts.posterFileId !== row.poster.fileId) { row.state = 'held'; row.reasons.push('matched poster could not be read from Drive'); continue; }
    row.poster.accessible = true;
    const synthetic = {sourceEmail:row.email, fullName:row.student.fullName, displayName:row.student.fullName, lastName:surnameOf({fullName:row.student.fullName}), program:row.student.program, batch:row.student.batch, grade:row.student.grade, certNumber:row.student.certNumber, posterUrl:row.poster.url};
    const updates = wb.updates.rows.filter(u => lib.normEmail(u.email) === row.email && lib.normProgram(u.program) === lib.normProgram(row.program));
    if (updates.length > 1) { row.state = 'held'; row.reasons.push('multiple BLOG UPDATES password records match; review before updating'); continue; }
    const update = updates[0] || null;
    const dates = datesFor(lib.dateRowFor(row.program, row.student.batch, wb.dates.rows), wb.settings);
    const item = {programName:row.programName, since:dates.since, until:dates.until, password:pagePassword(synthetic, update, wb.settings), update};
    const picture = await pagePicture(synthetic, null);
    if (!picture.url || picture.from !== 'poster' || picture.note) { row.state = 'held'; row.reasons.push('poster could not be verified for the public page'); continue; }
    const currentPhoto = lib.readPageFields(row.page.content).photo;
    const width = intake.driveFileId(currentPhoto) === row.poster.fileId ? Math.max(photoWidth(), lib.photoWidthOf(currentPhoto)) : photoWidth();
    picture.url = lib.normalizePhoto(row.poster.url, width).url; row.poster.width = width;
    const next = updateContent(row.page.content, synthetic, item, picture, {settings:wb.settings});
    const after = lib.readPageFields(next.content);
    const invalid = [
      ['name', after.name === synthetic.displayName], ['program', !!item.programName && after.program === item.programName],
      ['certificate number', !!synthetic.certNumber && after.membershipNo === synthetic.certNumber], ['grade', !!lib.formatGrade(synthetic.grade) && after.finalGrade === lib.formatGrade(synthetic.grade)],
      ['password', !!item.password && after.password === item.password], ['since', !!item.since && after.since === item.since],
      ['valid until', !!item.until && after.validUntil === item.until], ['membership date', !!item.since && after.dateOfMembership === item.since],
      ['poster', intake.driveFileId(after.photo) === row.poster.fileId && lib.photoWidthOf(after.photo) >= width]
    ].filter(x => !x[1]).map(x => x[0]);
    if (invalid.length) { row.state = 'held'; row.reasons.push('page fields cannot be verified: ' + invalid.join(', ')); continue; }
    row.expected = {name:synthetic.displayName, program:item.programName, grade:lib.formatGrade(synthetic.grade), certificateNumber:synthetic.certNumber, since:item.since, validUntil:item.until, posterFileId:row.poster.fileId, photoWidth:width};
    row.changes = next.fields;
    row.nextContent = next.content;
    row.password = item.password;
    row.state = next.changed ? 'ready' : 'already_current';
    row.fingerprint = hash({scope:batch.scope, batchFingerprint:batch.fingerprint, rowKey:row.rowKey, sourceEmail:row.sourceEmail, email:row.email, emailCorrected:!!row.emailCorrected, emailCorrectionSource:row.emailCorrectionSource || '', pageId:row.pageId, title:row.page.title, url:row.url, status:row.page.status, content:row.page.content, next:next.content, poster:row.poster.fileId, idSource:row.idSource, saved:row.savedLink && row.savedLink.status || ''});
  }
  const inFile = new Set(rows.map(row => JSON.stringify([lib.normEmail(row.email), lib.normProgram(row.program)])));
  const missingCandidates = [...(batch.students || []).filter(s => s && s.status !== 'held'), ...cohort.official];
  const missing = [...new Map(missingCandidates.filter(s => s && intake.isEmail(s.email) && lib.normProgram(s.program) === lib.normProgram(scope.program) && !inFile.has(JSON.stringify([lib.normEmail(s.email),lib.normProgram(s.program)]))).map(s => [lib.normEmail(s.email),s])).values()]
    .map(s => ({email:s.email, fullName:s.fullName, result:s.result, reason:'student and program not in linked page list', poster:posterByEmail.get(lib.normEmail(s.email)) || null}));
  const generation = options && options.internal === true && !generationTarget ? [] : await existingGenerationPlan(batch, rows, savedPages, wb, programs, posterByEmail, {...options,cohort});
  const heldPassers = cohort.held.filter(s => s && s.result === 'PASSED' && lib.normProgram(s.program) === lib.normProgram(scope.program))
    .map(s => {
      const linked = rows.find(r => lib.normEmail(r.email) === lib.normEmail(s.email) && lib.normProgram(r.program) === lib.normProgram(s.program));
      const generated = generation.find(r => lib.normEmail(r.email) === lib.normEmail(s.email));
      const resolved = cohort.resolve(s.email,s.program,s.fullName);
      return {email:s.email,fullName:s.fullName,result:resolved.student && resolved.student.result || s.result,reasons:s.reasons || [],phase3State:linked && linked.state || generated && generated.state || (resolved.eligible ? 'not_in_page_list' : 'held'),phase3Reasons:resolved.reasons,reason:'Phase 2 held status is informational; only verified PASSED identities can proceed'};
    });
  const publicRows = options && options.internal === true ? rows : rows.map(({page, nextContent, password, ...row}) => row);
  const publicGeneration = options && options.internal === true ? generation : generation.map(({page, nextContent, password, ...row}) => row);
  return {dryRun:true, scope:batch.scope, file:{name:file.name, kind:file.kind, sheet:file.sheetName || ''}, rows:publicRows, generation:publicGeneration, missing, heldPassers, posterScan, officialResults:official.source, savedBatch:Boolean(saved),
    note:'Read-only check for the saved Phase 1 cohort. Phase 2 results are required; the official results source may verify conflicts for the same roster, and a Page ID list RESULT label alone does not prove a pass. Phase 3 does not accept email corrections or send email. A matched poster and complete fields are required. Missing pages and QR codes need explicit confirmation; this check changes nothing.'};
}

function existingPageRecordId(batchId, email) { return 'page_' + hash([batchId, lib.normEmail(email)]); }
function existingPageViewRecord(record) {
  if (!record) return null;
  const {password, passwordHash, nextContent, ...safe} = record;
  return safe;
}
async function existingPageSaveRecord(record, previous) {
  if (previous) await store.update(EXISTING_PAGES, record.id, record); else await store.create(EXISTING_PAGES, record);
  const checked = await store.get(EXISTING_PAGES, record.id);
  if (!checked || stableJson(checked) !== stableJson(record)) throw lib.fail('page_record_uncertain', 'The page identity/outcome could not be verified; inspect history before retrying.', 503);
  return checked;
}
function existingPageChecks(page, record) {
  const fields = lib.readPageFields(page && page.content), expected = record.expected || {};
  return {
    id:String(page && page.id || '') === record.pageId ? 'match' : 'different',
    title:lib.text(page && page.title) === record.title ? 'match' : 'different',
    url:lib.text(page && page.url) === record.url ? 'match' : 'different',
    status:/^LIVE$/i.test(lib.text(page && page.status)) ? 'match' : 'different',
    name:fields.name === expected.name ? 'match' : 'different', program:fields.program === expected.program ? 'match' : 'different',
    certificate:fields.membershipNo === expected.certificateNumber ? 'match' : 'different', grade:fields.finalGrade === expected.grade ? 'match' : 'different',
    poster:intake.driveFileId(fields.photo) === expected.posterFileId && (!expected.photoWidth || lib.photoWidthOf(fields.photo) >= expected.photoWidth) ? 'match' : 'different', since:fields.since === expected.since ? 'match' : 'different',
    validUntil:fields.validUntil === expected.validUntil ? 'match' : 'different', membershipDate:fields.dateOfMembership === expected.since ? 'match' : 'different',
    password:record.passwordHash && hash(fields.password) === record.passwordHash ? 'match' : 'different'
  };
}
async function existingPageListUpdate(body, user) {
  if (body.confirm !== true || !lib.text(body.fingerprint) || !intake.isEmail(body.email)) throw lib.fail('confirm_required', 'Preview and explicitly confirm this exact student and page before updating.', 400);
  if (process.env.VERCEL && !supa.enabled()) throw lib.fail('storage_unavailable', 'Durable shared page history is unavailable; nothing changed.', 503);
  let held;
  try { held = await lease.acquire('blogger_page_writes', 600000); }
  catch (_) { throw lib.fail('blogger_lock_unavailable', 'The Blogger write lock is unavailable; nothing changed.', 503); }
  if (!held.ok) throw lib.fail('blogger_write_in_progress', 'Another Blogger operation is running; preview again later.', 409);
  try {
    const target = lib.text(body.rowKey);
    const preview = await existingPageListPreview(body, {internal:true, ...(target ? {targetKeys:new Set([target])} : {})});
    const matches = preview.rows.filter(r => lib.normEmail(r.email) === lib.normEmail(body.email) && (!target || r.rowKey === target));
    const row = matches.length === 1 ? matches[0] : null;
    if (!row || !['ready','already_current'].includes(row.state) || row.fingerprint !== body.fingerprint || (body.pageId && (!exactPageId(body.pageId) || body.pageId !== row.pageId))) throw lib.fail('preview_changed', 'The exact page, poster, student or preview changed; refresh and confirm again.', 409);
    const batchId = existingBatchId(preview.scope.program, preview.scope.batch), id = existingPageRecordId(batchId, row.email);
    const prior = await store.get(EXISTING_PAGES, id);
    if (prior && prior.status === 'REVIEW') throw lib.fail('page_review_required', 'A previous attempt is uncertain; inspect and reconcile it before retrying.', 409);
    if (prior && (prior.pageId !== row.pageId || prior.url !== row.url)) throw lib.fail('page_identity', 'A different page is already linked; no update was attempted.', 409);
    const other = (await store.list(EXISTING_PAGES)).find(r => r.id !== id && (r.pageId === row.pageId || r.url === row.url));
    if (other) throw lib.fail('page_identity', 'This exact page is already linked to a different student or batch; no update was attempted.', 409);
    const current = await getPage(row.pageId);
    if (String(current.id || '') !== row.pageId || current.title !== row.page.title || current.url !== row.url || current.status !== row.page.status || current.content !== row.page.content) throw lib.fail('page_changed', 'The Blogger page changed after preview; nothing was updated.', 409);
    let backup = null;
    if (row.state === 'ready') {
      backup = await savePageBackup(current, user && user.email, 'independent page-list update');
      const meta = backup && await store.get(BACKUPS, backup.id), content = backup && await store.get(BACKUP_BODIES, backup.id);
      if (!backup || !meta || !content || meta.pageId !== row.pageId || content.pageId !== row.pageId || content.content !== current.content) throw lib.fail('backup_unverified', 'A verified page backup could not be saved; no Blogger update was attempted.', 503);
    }
    const at = new Date().toISOString();
    const attempts = prior ? [...(prior.attempts || []), Object.fromEntries(Object.entries(prior).filter(([k]) => k !== 'attempts'))].slice(-20) : [];
    const record = {id, batchId, scope:preview.scope, program:preview.scope.program, batch:preview.scope.batch, email:row.email, sourceEmail:row.sourceEmail, emailCorrected:!!row.emailCorrected, emailCorrectionSource:prior && prior.emailCorrectionSource || row.emailCorrectionSource || '', rowKey:row.rowKey, fullName:row.student.fullName, result:row.student.result, grade:row.student.grade, certNumber:row.student.certNumber, pageId:row.pageId, linkedPageId:row.suppliedId, idSource:row.idSource, url:row.url, title:row.page.title, status:'REVIEW', startedAt:at, finishedAt:'', actor:lib.text(user && user.email), fingerprint:row.fingerprint, backupId:backup ? backup.id : prior && prior.backupId || '', expected:row.expected, passwordHash:hash(row.password), posterFileId:row.poster.fileId, changes:row.changes, attempts, error:'',
      qrStatus:prior && prior.qrStatus || '', qrError:prior && prior.qrError || '', qrVerified:!!(prior && prior.qrVerified), qrFileId:prior && prior.qrFileId || '', qrUrl:prior && prior.qrUrl || '', qrPageUrl:prior && prior.qrPageUrl || ''};
    await existingPageSaveRecord(record, prior);
    const history = await beginRunHistory('independent Blogger update', preview.scope, {student:row.email, pageId:row.pageId, title:row.page.title, backupId:record.backupId, changes:row.changes}, user);
    try {
      const shared = new Set();
      try {
        const permissions = await via('drive','permissions',row.poster.fileId);
        if (permissions && (permissions.permissions || []).some(p => p.type === 'anyone' && /reader|writer|commenter/.test(String(p.role || '')))) shared.add(row.poster.fileId);
      } catch (_) { /* the existing sharing operation below is still attempted */ }
      const photo = await pagePicture({posterUrl:row.poster.url}, {posters:new Map(), shared});
      if (!photo.url || photo.from !== 'poster' || photo.note) throw lib.fail('poster_unavailable', 'The poster could not be opened to everyone with the link; no Blogger update was attempted.', 409);
      const latest = await getPage(row.pageId);
      if (String(latest.id || '') !== row.pageId || latest.title !== row.page.title || latest.url !== row.url || latest.status !== row.page.status || latest.content !== row.page.content) throw lib.fail('page_changed', 'The page changed after the review marker; inspect before retrying.', 409);
      await requireActiveLease(held, 'blogger_lease_lost', 'The Blogger write lock was lost. The page record remains REVIEW; inspect before retrying.');
      if (row.state === 'ready') await putPage(row.pageId, lib.pagePayload(latest, row.nextContent));
      const verified = await getPage(row.pageId);
      const checks = existingPageChecks(verified, record);
      if (Object.values(checks).some(v => v !== 'match')) throw lib.fail('page_readback', 'Blogger read-back did not match the preview; inspect before retrying.', 503);
      const finished = {...record, status:'VERIFIED', finishedAt:new Date().toISOString(), verified:true, checks, changed:row.state === 'ready'};
      await existingPageSaveRecord(finished, record);
      await finishRunHistory(history, {status:'verified', pageId:row.pageId, changed:finished.changed, backupId:record.backupId});
      return {status:finished.status, changed:finished.changed, page:existingPageViewRecord(finished), note:finished.changed ? 'Blogger update and independent page link verified by live read-back. No QR or roster was changed.' : 'Page was already current; the independent link was verified and recorded. No Blogger PUT was needed.'};
    } catch (e) {
      const uncertain = {...record, error:shortSaid(e), finishedAt:new Date().toISOString(), status:'REVIEW'};
      try { await existingPageSaveRecord(uncertain, record); } catch (_) {}
      try { await finishRunHistory(history, {status:'uncertain', pageId:row.pageId, reason:shortSaid(e)}); } catch (_) {}
      throw e;
    }
  } finally { try { await held.release(); } catch (_) {} }
}
async function existingPageListGenerate(body, user) {
  if (body.confirm !== true || !lib.text(body.fingerprint) || !intake.isEmail(body.email) || !lib.text(body.rowKey)) throw lib.fail('confirm_required', 'Preview and explicitly confirm this exact saved passer and missing item.', 400);
  if (process.env.VERCEL && !supa.enabled()) throw lib.fail('storage_unavailable', 'Durable shared page history is unavailable; nothing changed.', 503);
  let held;
  try { held = await lease.acquire('blogger_page_writes', 600000); }
  catch (_) { throw lib.fail('blogger_lock_unavailable', 'The Blogger write lock is unavailable; nothing changed.', 503); }
  if (!held.ok) throw lib.fail('blogger_write_in_progress', 'Another Blogger operation is running; preview again later.', 409);
  try {
    const email = lib.normEmail(body.email), target = lib.text(body.rowKey);
    const preview = await existingPageListPreview(body, {internal:true, generationTarget:email, targetKeys:new Set([target])});
    const row = preview.generation.find(r => r.rowKey === target && lib.normEmail(r.email) === email);
    if (!row || row.state !== 'ready' || row.fingerprint !== body.fingerprint || (body.pageId && (!exactPageId(body.pageId) || body.pageId !== row.pageId))) throw lib.fail('preview_changed', 'The exact student, page, poster or QR preview changed; refresh and confirm again.', 409);
    const batchId = existingBatchId(preview.scope.program, preview.scope.batch), id = existingPageRecordId(batchId, email);
    const prior = await store.get(EXISTING_PAGES, id);
    if (prior && (prior.status === 'REVIEW' || row.action === 'qr' && prior.qrStatus === 'REVIEW')) throw lib.fail('page_review_required', 'A previous independent page or QR operation is uncertain; inspect and reconcile it before retrying.', 409);
    const other = (await store.list(EXISTING_PAGES)).find(r => r.id !== id && row.pageId && (r.pageId === row.pageId || row.url && r.url === row.url));
    if (other) throw lib.fail('page_identity', 'This exact page is already linked to a different student or batch; nothing changed.', 409);
    const wb = await loadWorkbook(), synthetic = existingStudentRow(row.student, row.poster), at = new Date().toISOString();
    let latest = null, backup = null, photo = null;
    if (row.pageId) {
      latest = await getPage(row.pageId);
      if (String(latest.id || '') !== row.pageId || latest.title !== row.title || latest.url !== row.url || latest.status !== row.page.status || (row.action === 'page' && latest.content !== row.page.content)) throw lib.fail('page_changed', 'The Blogger page changed after preview; nothing was changed.', 409);
      const program = (await emailView()).programs.find(p => lib.normProgram(p.program) === lib.normProgram(row.program));
      const issues = generationPageIssues(latest, row.student, program && program.programName, row.action === 'page' || !row.linkedRowKey);
      if (issues.length) throw lib.fail('page_identity', issues.join('; '), 409);
    } else {
      const titles = await livePageTitles();
      if (Array.from(titles.values()).flat().some(p => p && pageTitleMatches(p.title, row.student, row.program))) throw lib.fail('preview_changed', 'A matching Blogger page now exists; check again before creating anything.', 409);
      const inventory = await existingQrInventory(wb.settings, preview.scope);
      if (inventory.state === 'ambiguous' || inventory.state === 'unavailable') throw lib.fail('qr_unavailable', 'The QR folder could not be verified before page creation; nothing changed.', 409);
    }
    if (row.action === 'page') {
      if (!row.poster || row.poster.state !== 'matched') throw lib.fail('poster_unavailable', 'A unique poster is required to create or update this page.', 409);
      const shared = new Set();
      try { const permissions = await via('drive','permissions',row.poster.fileId); if ((permissions.permissions || []).some(p => p.type === 'anyone' && /reader|writer|commenter/.test(String(p.role || '')))) shared.add(row.poster.fileId); } catch (_) {}
      photo = await pagePicture(synthetic, {posters:new Map(), shared});
      if (!photo.url || photo.from !== 'poster' || photo.note) throw lib.fail('poster_unavailable', 'The poster could not be opened to everyone with the link; no page was changed.', 409);
      if (latest && row.needsUpdate) {
        backup = await savePageBackup(latest, user && user.email, 'independent missing-page link update');
        const meta = backup && await store.get(BACKUPS, backup.id), content = backup && await store.get(BACKUP_BODIES, backup.id);
        if (!backup || !meta || !content || meta.pageId !== row.pageId || content.pageId !== row.pageId || content.content !== latest.content) throw lib.fail('backup_unverified', 'A verified page backup could not be saved; no Blogger update was attempted.', 503);
      }
    }
    const history = await beginRunHistory('independent Blogger update', preview.scope, {student:email, pageId:row.pageId || '', title:row.title, operation:row.action === 'qr' ? 'QR generation' : row.pageExists ? 'page update/link' : 'page and QR creation', backupId:backup && backup.id || '', qr:row.qr && row.qr.state || ''}, user);
    const attempts = prior ? [...(prior.attempts || []), Object.fromEntries(Object.entries(prior).filter(([k]) => k !== 'attempts'))].slice(-20) : [];
    let record = {...(prior || {}), id, batchId, scope:preview.scope, program:preview.scope.program, batch:preview.scope.batch, email, sourceEmail:row.sourceEmail || prior && prior.sourceEmail || '', rowKey:row.rowKey, linkedRowKey:row.linkedRowKey || '', fullName:row.student.fullName, result:row.student.result, grade:row.student.grade, certNumber:row.student.certNumber,
      pageId:row.pageId || '', url:row.url || '', title:row.title, status:row.action === 'qr' ? 'VERIFIED' : 'REVIEW', operation:row.action === 'qr' ? 'qr' : row.pageExists ? 'page_update' : 'page_create', startedAt:at, finishedAt:'', actor:lib.text(user && user.email), fingerprint:row.fingerprint,
      ...(row.action === 'qr' && (row.linkedRowKey || prior && prior.rowKey) ? {rowKey:row.linkedRowKey || prior.rowKey} : {}),
      backupId:backup && backup.id || prior && prior.backupId || '', expected:row.expected || prior && prior.expected || {}, passwordHash:row.password ? hash(row.password) : prior && prior.passwordHash || '', posterFileId:row.poster && row.poster.fileId || prior && prior.posterFileId || '', attempts, error:'',
      ...(row.action === 'qr' ? {qrStatus:'REVIEW', qrPageUrl:row.url} : {})};
    await existingPageSaveRecord(record, prior);
    let pageCreated = false, changed = false, qrCreated = false, qrError = '', qrFile = null;
    try {
      if (row.action === 'page') {
        await requireActiveLease(held, 'blogger_lease_lost', 'The Blogger write lock was lost. The page record remains REVIEW; inspect before retrying.');
        if (!latest) {
          if (PAGE_DELAY_MS > 0) await pause(PAGE_DELAY_MS);
          const made = await createPage({title:row.title, content:row.nextContent, status:'LIVE'});
          if (made && exactPageId(made.id)) {
            record = {...record, pageId:String(made.id), url:lib.text(made.url), title:lib.text(made.title) || row.title};
            await existingPageSaveRecord(record, record);
          }
          if (!made || !exactPageId(made.id) || !lib.text(made.url)) throw lib.fail('page_readback', 'Blogger did not return a complete page ID and URL; inspect before retrying.', 503);
          latest = await getPage(record.pageId); pageCreated = true; changed = true;
          if (String(latest.id || '') !== record.pageId || latest.url !== record.url || latest.title !== record.title || !/^LIVE$/i.test(lib.text(latest.status))) throw lib.fail('page_readback', 'Blogger page creation could not be verified by read-back; inspect before retrying.', 503);
        } else if (row.needsUpdate) {
          await putPage(latest.id, lib.pagePayload(latest, row.nextContent)); changed = true;
          latest = await getPage(row.pageId);
        }
        const checks = existingPageChecks(latest, record);
        if (Object.values(checks).some(v => v !== 'match')) throw lib.fail('page_readback', 'Blogger read-back did not match the preview; inspect before retrying.', 503);
        record = {...record, status:'VERIFIED', verified:true, checks, pageId:String(latest.id), url:latest.url, title:latest.title, finishedAt:new Date().toISOString(), pageCreated:pageCreated || Boolean(prior && prior.pageCreated), error:''};
        await existingPageSaveRecord(record, record);
      }
      const shouldQr = row.action === 'qr' || pageCreated;
      if (shouldQr) {
        const inventory = await existingQrInventory(wb.settings, preview.scope);
        const qr = await existingQrFor(synthetic, record.url, inventory, prior);
        if (qr.state === 'held') { qrError = qr.reason; record = {...record, qrStatus:'ERROR', qrError}; }
        else if (qr.state === 'matched') {
          qrFile = qr; record = {...record, qrStatus:'SAVED', qrFileId:qr.fileId, qrUrl:qr.url, qrPageUrl:record.url, qrVerified:true, qrError:''};
        } else {
          await requireActiveLease(held, 'blogger_lease_lost', 'The Blogger/QR write lock was lost. The QR operation remains REVIEW; inspect before retrying.');
          try {
            const made = await saveQr(synthetic, record.url, existingQrWriteState(wb.settings, inventory));
            const file = await via('drive', 'get', `/drive/v3/files/${encodeURIComponent(made.qrFileId)}?fields=id,name,description,trashed,mimeType&supportsAllDrives=true`);
            const bytes = await google.driveDownload(made.qrFileId, google.bloggerClient());
            if (!file || String(file.id) !== made.qrFileId || file.trashed || lib.text(file.description) !== record.url || scanPng(bytes) !== record.url) throw new Error('Drive read-back did not verify the QR file and exact target');
            qrCreated = true; qrFile = {...made, fileId:made.qrFileId, url:made.qrUrl};
            record = {...record, qrStatus:'SAVED', qrFileId:made.qrFileId, qrUrl:made.qrUrl, qrPageUrl:record.url, qrVerified:true, qrError:''};
          } catch (e) { qrError = shortSaid(e); record = {...record, qrStatus:'REVIEW', qrError, ...(qrFile && qrFile.fileId ? {qrFileId:qrFile.fileId} : {})}; }
        }
        if (row.action === 'qr') changed = qrCreated;
        record = {...record, status:'VERIFIED', verified:true, finishedAt:new Date().toISOString(), ...(row.action === 'qr' && latest ? {pageId:String(latest.id), url:latest.url, title:latest.title} : {})};
        await existingPageSaveRecord(record, record);
      }
      await finishRunHistory(history, {status:qrError ? 'partial' : 'verified', operation:record.operation, pageId:record.pageId, changed, pageCreated, qrCreated, qrFileId:record.qrFileId || '', qrError, backupId:record.backupId || ''});
      return {status:'VERIFIED', changed, pageCreated, qrCreated, qrError, partial:Boolean(qrError), page:existingPageViewRecord(record), note:qrError ? 'The page is verified, but the QR could not be verified: ' + qrError : pageCreated ? 'Live Blogger page and QR verified; no email or roster was changed.' : row.action === 'qr' ? (qrCreated ? 'QR generated and verified for the exact live page URL.' : 'An existing QR was verified; no Drive write was needed.') : changed ? 'Blogger page update verified; existing URL preserved.' : 'The existing page link was verified and recorded; no Blogger PUT was needed.'};
    } catch (e) {
      if (e && e.fatal) throw e;
      const uncertain = {...record, status:row.action === 'qr' && latest ? 'VERIFIED' : 'REVIEW', error:shortSaid(e), finishedAt:new Date().toISOString(), ...(row.action === 'qr' ? {qrStatus:'REVIEW', qrError:shortSaid(e)} : {})};
      try { await existingPageSaveRecord(uncertain, record); } catch (_) {}
      try { await finishRunHistory(history, {status:'uncertain', operation:record.operation, pageId:record.pageId, reason:shortSaid(e), pageCreated, qrCreated}); } catch (_) {}
      throw e;
    }
  } finally { try { await held.release(); } catch (_) {} }
}
async function existingPageListView(body) {
  const scope = resetScope(body), batchId = existingBatchId(scope.program, scope.batch);
  await sequentialCohort(scope, 3, { exact: true });
  const [records, history] = await Promise.all([store.list(EXISTING_PAGES), store.list(RUN_HISTORY)]);
  return {scope, records:records.filter(r => r.batchId === batchId).map(existingPageViewRecord), history:history.filter(r => r.kind === 'independent Blogger update' && lib.normProgram(r.program) === lib.normProgram(scope.program) && lib.sameBatch(r.batch, scope.batch))};
}
async function existingPageInspect(body) {
  const scope = resetScope(body);
  await sequentialCohort(scope, 3, { exact: true });
  if (!intake.isEmail(body.email)) throw lib.fail('page_identity', 'Choose the exact saved student email.', 400);
  const id = existingPageRecordId(existingBatchId(scope.program, scope.batch), body.email), record = await store.get(EXISTING_PAGES, id);
  if (!record) throw lib.fail('page_record_missing', 'No shared page link is recorded for this student.', 404);
  let page = null, discovered = false, checks = {}, qr = null;
  if (record.pageId) {
    try { page = await getPage(record.pageId); } catch (e) { if (e && e.fatal) throw e; if (!e || e.status !== 404) throw e; }
  } else if (record.operation === 'page_create' && record.status === 'REVIEW') {
    const titles = await livePageTitles(), student = {fullName:record.fullName, program:record.program};
    const matches = Array.from(titles.values()).flat().filter(p => p && pageTitleMatches(p.title, student, record.program));
    if (matches.length === 1 && exactPageId(matches[0].id)) { page = await getPage(matches[0].id); discovered = true; }
  }
  if (page && record.operation === 'page_create' && discovered) {
    const expectedRecord = {...record, pageId:String(page.id), url:page.url, title:page.title};
    checks = existingPageChecks(page, expectedRecord);
  } else if (page && record.operation === 'qr') {
    const fields = lib.readPageFields(page.content), program = (await emailView()).programs.find(p => lib.normProgram(p.program) === lib.normProgram(record.program));
    checks = {id:String(page.id) === record.pageId ? 'match' : 'different', title:page.title === record.title ? 'match' : 'different', url:page.url === record.url ? 'match' : 'different', status:/^LIVE$/i.test(lib.text(page.status)) ? 'match' : 'different', name:pageNameMatches(fields.name, record.fullName) ? 'match' : 'different', program:program && lib.normName(fields.program) === lib.normName(program.programName) ? 'match' : 'different', certificate:fields.membershipNo === record.certNumber ? 'match' : 'different'};
  } else if (page) checks = existingPageChecks(page, record);
  let eligible = Boolean(page && record.status === 'REVIEW' && Object.values(checks).every(v => v === 'match'));
  if (record.qrStatus === 'REVIEW' && page) {
    const settings = lib.parseSettings(await read(lib.TABS.settings, 'A:B'));
    const inventory = await existingQrInventory(settings, scope);
    qr = await existingQrFor(existingStudentRow({fullName:record.fullName, email:record.email, program:record.program, batch:record.batch}), page.url, inventory, record);
    checks.qr = qr.state === 'matched' ? 'match' : qr.state === 'missing' ? 'not found in complete folder' : 'not verified';
    eligible = Boolean(record.status === 'VERIFIED' && Object.entries(checks).filter(([k]) => k !== 'qr').every(([,v]) => v === 'match') && ['matched','missing'].includes(qr.state));
  }
  const safePage = page ? {id:page.id, title:page.title, url:page.url, status:page.status} : null;
  return {scope, record:existingPageViewRecord(record), page:safePage, checks, qr, discovered, eligibleForResolution:eligible,
    fingerprint:hash({record, checks, page:safePage, qr, discovered}), note:record.qrStatus === 'REVIEW' ? 'Authenticated QR inspection only. A match or a complete absence does not prove the earlier request outcome; REVIEW stays set until explicitly reconciled.' : 'Authenticated read-back only. A match does not prove which earlier request changed the page; REVIEW stays set until explicitly reconciled.'};
}
async function existingPageReconcile(body, user) {
  if (body.confirm !== true || !lib.text(body.fingerprint)) throw lib.fail('confirm_required', 'Confirm clearing REVIEW only after inspecting the exact page.', 400);
  let held;
  try { held = await lease.acquire('blogger_page_writes', 600000); }
  catch (_) { throw lib.fail('blogger_lock_unavailable', 'The Blogger lock is unavailable; nothing changed.', 503); }
  if (!held.ok) throw lib.fail('blogger_write_in_progress', 'Another Blogger operation is running.', 409);
  try {
    const result = await existingPageInspect(body);
    if (!result.eligibleForResolution || result.fingerprint !== body.fingerprint) throw lib.fail('review_changed', 'The page or record changed or does not match; REVIEW stays set.', 409);
    const record = await store.get(EXISTING_PAGES, result.record.id);
    const resolved = {...record, status:'VERIFIED', finishedAt:new Date().toISOString(), verified:true,
      ...(result.discovered && result.page ? {pageId:result.page.id, url:result.page.url, title:result.page.title} : {}),
      ...(record.qrStatus === 'REVIEW' ? {qrStatus:result.qr && result.qr.state === 'matched' ? 'SAVED' : 'ERROR', qrFileId:result.qr && result.qr.fileId || record.qrFileId || '', qrUrl:result.qr && result.qr.url || '', qrPageUrl:result.page && result.page.url || record.qrPageUrl || '', qrVerified:!!(result.qr && result.qr.state === 'matched'), qrError:result.qr && result.qr.state === 'missing' ? 'no matching QR was found in the complete configured folder; earlier outcome remains unknown' : ''} : {}),
      resolution:{at:new Date().toISOString(), by:lib.text(user && user.email), note:'Staff confirmed current read-back; earlier request outcome remains unknown'}};
    await existingPageSaveRecord(resolved, record);
    return {resolved:true, record:existingPageViewRecord(resolved), note:record.qrStatus === 'REVIEW' ? 'Current QR state verified and REVIEW cleared; no claim is made about the earlier request.' : 'Current page verified and REVIEW cleared; no claim is made about the earlier request.'};
  } finally { try { await held.release(); } catch (_) {} }
}

/* Email preview for the independent batch. Individual sends use a verified
   durable claim; uncertain attempts remain held for later reconciliation. */
async function existingEmailPreview(body) {
  const batch = (await existingResultsView(body)).batch;
  if (!batch) throw lib.fail("batch_not_found", "No saved Phase 2 review exists for this scope.", 404);
  const [view, wb, logRows, ledger, legacyTab, corrections] = await Promise.all([emailView(), loadWorkbook(), readMailLog(), store.list("blogger_existing_mail"), readIntakeTab(), store.list("blogger_existing_email_corrections")]);
  const cohort = phase1Cohort(legacyTab, batch.scope || body, {exact:true});
  const rosterEmails = new Set(cohort.rows.map(row => lib.normEmail(row.sourceEmail)));
  const from = mailFrom(wb.settings);
  const append = /^(1|true|yes|on)$/i.test(lib.text(wb.settings.EMAIL_APPEND_PASSWORD));
  const sent = new Set(logRows.filter(r => /^SENT$/i.test(r.status)).map(r => mailLogKey(r.email, r.program, r.result)));
  const students = batch.students.map(s => {
    const reasons = [];
    if (!rosterEmails.has(lib.normEmail(s.email))) reasons.push("student is not in the saved Phase 1 roster; save them in Phase 1 before sending");
    const program = view.programs.find(p => lib.normProgram(p.program) === lib.normProgram(s.program));
    const template = view.template[s.result.toLowerCase()] || {};
    const correction = corrections.find(c => c.id === existingMailId(batch.id, s.email));
    const recipient = correction ? correction.email : s.email;
    if (!intake.isEmail(recipient)) reasons.push("invalid email");
    if (!program) reasons.push("program email settings not found");
    if (!lib.text(template.subject) || !lib.text(template.body)) reasons.push("result template missing");
    if (!from.email) reasons.push("sender email not configured");
    if (append) reasons.push("page password setting is enabled; an independent student has no verified page password");
    const addresses = [...new Set([lib.normEmail(s.email), lib.normEmail(recipient)])];
    const logged = addresses.some(address => sent.has(mailLogKey(address, s.program, s.result)));
    let rendered = {subject:"", body:"", missing:[]};
    if (program && template.subject && template.body) {
      const institute = view.institutes.find(i => i.institute === program.institute) || {};
      rendered = email.render(template, { result:s.result, student:{ name:s.fullName, firstName:intake.firstNameOf({fullName:s.fullName}), grade:s.grade, examDate:s.examDate }, program, institute });
      if (rendered.missing.length) reasons.push("missing: " + rendered.missing.join(", "));
    }
    const deliveryId = existingMailId(batch.id, s.email);
    const matchingDelivery = item => [item, ...(item.attempts || [])].some(attempt => addresses.some(address => mailLogKey(attempt.email, item.program, item.result) === mailLogKey(address, s.program, s.result) || mailLogKey(attempt.originalEmail, item.program, item.result) === mailLogKey(address, s.program, s.result)));
    const otherDelivery = ledger.find(item => item.id !== deliveryId && matchingDelivery(item));
    const delivery = ledger.find(item => item.id === deliveryId) || otherDelivery;
    const legacyAttempt = logRows.some(item => addresses.some(address => mailLogKey(item.email, item.program, item.result) === mailLogKey(address, s.program, s.result)) && /^ERROR/i.test(item.status)) || legacyTab.rows.some(item => addresses.some(address => mailLogKey(item.sourceEmail, item.program, item.result) === mailLogKey(address, s.program, s.result)) && /^(SENDING|ERROR|SENT)/i.test(item.emailStatus));
    const state = delivery ? (delivery.status === 'SENT_REVIEWED' ? 'sent_staff_attested' : delivery.status === 'SENT' ? 'sent' : delivery.status === 'NONDELIVERY_REVIEWED' && delivery.id === deliveryId && !logged && !legacyAttempt && !otherDelivery ? (reasons.length ? 'retry_blocked' : 'retry_ready') : 'uncertain') : logged ? 'sent_in_legacy_log' : legacyAttempt ? 'legacy_attempt_review' : reasons.length ? 'blocked' : 'ready';
    const message = { line:s.line, fullName:s.fullName, originalEmail:s.email, email:recipient, result:s.result, grade:s.grade, state, reasons, subject:rendered.subject, body:rendered.body };
    return { ...message, fingerprint:crypto.createHash('sha256').update(stableJson({scope:batch.scope, from, message})).digest('hex'), delivery:delivery || null, correctionHistory:correction ? correction.history : [] };
  });
  return { scope:batch.scope, from, students, note:"Preview the exact message before confirming a single-student send. Interrupted or uncertain attempts are held." };
}
function existingMailId(batchId, address) {
  return crypto.createHash('sha256').update(stableJson([batchId, lib.normEmail(address)])).digest('hex');
}
/* Record a human's evidence of delivery. This is an attestation, not Gmail
   verification. No "not sent" conclusion or retry is inferred from absence. */
async function existingEmailAttestSent(body, user) {
  const evidence = lib.text(body.evidence);
  if (body.confirm !== true || body.checkedSender !== true || !lib.text(body.fingerprint) || evidence.length < 20) throw lib.fail("confirmation_required", "Confirm that the sender was checked and describe evidence of this student's sent message (at least 20 characters).", 400);
  if (process.env.VERCEL && !supa.enabled()) throw lib.fail("storage_unavailable", "Shared storage unavailable; nothing changed.", 503);
  let held;
  try { held = await lease.acquire("blogger_result_emails", 300000); }
  catch (_) { throw lib.fail("send_lock_unavailable", "The email lock is unavailable.", 503); }
  if (!held.ok) throw lib.fail("send_in_progress", "Another email operation is in progress.", 409);
  try {
    const preview = await existingEmailPreview(body);
    const matches = preview.students.filter(s => lib.normEmail(s.originalEmail) === lib.normEmail(body.originalEmail));
    const student = matches.length === 1 ? matches[0] : null;
    const id = existingMailId(existingBatchId(body.program, body.batch), body.originalEmail);
    if (!student || student.fingerprint !== body.fingerprint || student.state !== "uncertain" || !student.delivery || student.delivery.id !== id) throw lib.fail("review_changed", "The student's delivery state changed; preview again.", 409);
    const prior = await store.get("blogger_existing_mail", id);
    if (!prior || !["SENDING", "UNCERTAIN"].includes(prior.status) || stableJson(prior) !== stableJson(student.delivery)) throw lib.fail("review_changed", "Delivery history changed; preview again.", 409);
    const reviewed = { ...prior, status:"SENT_REVIEWED", review:{at:new Date().toISOString(), by:lib.text(user && (user.email || user.name)), evidence:evidence.slice(0, 500), verification:"staff attestation; Gmail not verified by Control Center"} };
    await store.update("blogger_existing_mail", id, reviewed);
    const checked = await store.get("blogger_existing_mail", id);
    if (!checked || stableJson(checked) !== stableJson(reviewed)) throw lib.fail("review_uncertain", "Review could not be verified; refresh the history before any action.", 503);
    return { delivery:checked, attested:true, note:"Recorded staff attestation only; no independent Gmail verification or email send was performed." };
  } finally { try { await held.release(); } catch (_) {} }
}

/* Retry is never inferred from a missing Sent message. The administrator must
   attest to positive, recipient-specific non-delivery evidence (e.g. a hard
   bounce) and accept duplicate risk. This is not verification by Gmail. */
async function existingEmailAttestNonDelivery(body, user) {
  const evidence = lib.text(body.evidence);
  if (body.confirm !== true || body.checkedBounce !== true || body.acceptDuplicateRisk !== true || !lib.text(body.fingerprint) || evidence.length < 30) throw lib.fail("confirmation_required", "Confirm positive non-delivery evidence for this exact attempt, describe it, and acknowledge duplicate risk.", 400);
  if (process.env.VERCEL && !supa.enabled()) throw lib.fail("storage_unavailable", "Shared storage unavailable; nothing changed.", 503);
  let held;
  try { held = await lease.acquire("blogger_result_emails", 300000); }
  catch (_) { throw lib.fail("send_lock_unavailable", "The email lock is unavailable.", 503); }
  if (!held.ok) throw lib.fail("send_in_progress", "Another email operation is in progress.", 409);
  try {
    const preview = await existingEmailPreview(body);
    const matches = preview.students.filter(s => lib.normEmail(s.originalEmail) === lib.normEmail(body.originalEmail));
    const student = matches.length === 1 ? matches[0] : null;
    const id = existingMailId(existingBatchId(body.program, body.batch), body.originalEmail);
    if (!student || student.fingerprint !== body.fingerprint || student.state !== "uncertain" || !student.delivery || student.delivery.id !== id) throw lib.fail("review_changed", "The student's delivery state changed; preview again.", 409);
    const prior = await store.get("blogger_existing_mail", id);
    if (!prior || !["SENDING", "UNCERTAIN"].includes(prior.status) || stableJson(prior) !== stableJson(student.delivery)) throw lib.fail("review_changed", "Delivery history changed; preview again.", 409);
    const reviewed = { ...prior, status:"NONDELIVERY_REVIEWED", review:{at:new Date().toISOString(), by:lib.text(user && (user.email || user.name)), evidence:evidence.slice(0, 500), verification:"staff attestation of positive non-delivery evidence; not independently verified", duplicateRiskAcknowledged:true} };
    await store.update("blogger_existing_mail", id, reviewed);
    const checked = await store.get("blogger_existing_mail", id);
    if (!checked || stableJson(checked) !== stableJson(reviewed)) throw lib.fail("review_uncertain", "Review could not be verified; refresh history.", 503);
    return { delivery:checked, attested:true, note:"Staff attestation only; Control Center did not verify Gmail. No retry or email was sent." };
  } finally { try { await held.release(); } catch (_) {} }
}

/* Changing a recipient never changes the student's saved result identity.
   After any delivery attempt, correction stays blocked pending reconciliation. */
async function existingEmailCorrect(body, user) {
  const target = lib.normEmail(body.correctedEmail);
  const reason = lib.text(body.reason);
  if (body.confirm !== true || !lib.text(body.fingerprint) || !intake.isEmail(target) || reason.length < 10) throw lib.fail("confirmation_required", "Confirm the student, valid corrected email, and a reason of at least 10 characters.", 400);
  if (process.env.VERCEL && !supa.enabled()) throw lib.fail("storage_unavailable", "Shared storage unavailable; nothing changed.", 503);
  let held;
  try { held = await lease.acquire("blogger_result_emails", 300000); }
  catch (_) { throw lib.fail("send_lock_unavailable", "The email lock is unavailable.", 503); }
  if (!held.ok) throw lib.fail("send_in_progress", "Another email operation is in progress.", 409);
  try {
    const preview = await existingEmailPreview(body);
    const selected = preview.students.filter(s => lib.normEmail(s.originalEmail) === lib.normEmail(body.originalEmail));
    const student = selected.length === 1 ? selected[0] : null;
    if (!student || student.fingerprint !== body.fingerprint || !["ready", "blocked", "retry_ready", "retry_blocked"].includes(student.state)) throw lib.fail("review_required", "The student changed or a prior delivery needs review; preview again.", 409);
    if (target === lib.normEmail(student.email)) throw lib.fail("same_address", "The corrected email is unchanged.", 400);
    if (preview.students.some(s => s !== student && (lib.normEmail(s.email) === target || lib.normEmail(s.originalEmail) === target))) throw lib.fail("address_conflict", "The corrected email belongs to another student in this batch.", 409);
    const [logs, ledger, tab, registration] = await Promise.all([readMailLog(), store.list("blogger_existing_mail"), readIntakeTab(), loadRegistration(registrationSheetId(body), { strict:true })]);
    const registered = registration.byEmail.get(target);
    if (registration.duplicates.includes(target) || (registered && intake.nameDiscrepancy(registered, {fullName:student.fullName}).length)) throw lib.fail("address_identity_conflict", "The corrected address matches another or ambiguous registration identity.", 409);
    if (logs.some(r => mailLogKey(r.email, r.program, r.result) === mailLogKey(target, body.program, student.result)) ||
        ledger.some(r => [r, ...(r.attempts || [])].some(a => mailLogKey(a.email, r.program, r.result) === mailLogKey(target, body.program, student.result) || mailLogKey(a.originalEmail, r.program, r.result) === mailLogKey(target, body.program, student.result))) ||
        tab.rows.some(r => mailLogKey(r.sourceEmail, r.program, r.result) === mailLogKey(target, body.program, student.result) && lib.text(r.emailStatus))) {
      throw lib.fail("address_attempt_exists", "A delivery attempt for this address and result already exists; review it first.", 409);
    }
    const id = existingMailId(existingBatchId(body.program, body.batch), student.originalEmail);
    const prior = await store.get("blogger_existing_email_corrections", id);
    const history = [...(prior && prior.history || []), {at:new Date().toISOString(), by:lib.text(user && (user.email || user.name)), from:student.email, to:target, reason:reason.slice(0, 300)}];
    const record = {id, batchId:existingBatchId(body.program, body.batch), originalEmail:student.originalEmail, email:target, history};
    if (prior) await store.update("blogger_existing_email_corrections", id, record); else await store.create("blogger_existing_email_corrections", record);
    const checked = await store.get("blogger_existing_email_corrections", id);
    if (!checked || stableJson(checked) !== stableJson(record)) throw lib.fail("correction_uncertain", "Correction could not be verified. Refresh and review before sending.", 503);
    return { correction:checked, corrected:true };
  } finally { try { await held.release(); } catch (_) {} }
}

async function existingEmailSend(body, user) {
  if (body.confirm !== true || !lib.text(body.fingerprint) || !intake.isEmail(body.email)) throw lib.fail('confirm_required', 'Preview and confirm the exact student email.', 400);
  if (process.env.VERCEL && !supa.enabled()) throw lib.fail('send_lock_unavailable', 'Durable shared delivery storage is unavailable; nothing sent.', 503);
  let held;
  try { held = await lease.acquire('blogger_result_emails', 300000); }
  catch (_) { throw lib.fail('send_lock_unavailable', 'The delivery lock is unavailable; nothing sent.', 503); }
  if (!held.ok) throw lib.fail('send_in_progress', 'Another email operation is running; preview again later.', 409);
  try {
    const preview = await existingEmailPreview(body);
    const matches = preview.students.filter(s => lib.normEmail(s.email) === lib.normEmail(body.email));
    const student = matches.length === 1 ? matches[0] : null;
    if (!student || !['ready','retry_ready'].includes(student.state) || student.fingerprint !== body.fingerprint || (student.state === 'retry_ready' && body.confirmRetry !== true)) throw lib.fail('preview_changed', 'Student, message or delivery status changed; review and preview again.', 409);
    const id = existingMailId(existingBatchId(body.program, body.batch), student.originalEmail);
    const prior = await store.get('blogger_existing_mail', id);
    if (prior && (student.state !== 'retry_ready' || prior.status !== 'NONDELIVERY_REVIEWED' || !student.delivery || stableJson(prior) !== stableJson(student.delivery))) throw lib.fail('delivery_exists', 'An attempt already exists; review it before any retry.', 409);
    if (!prior && student.state === 'retry_ready') throw lib.fail('review_changed', 'The prior attempt is missing; do not retry.', 409);
    const oldAttempts = prior ? [...(prior.attempts || []), Object.fromEntries(Object.entries(prior).filter(([key]) => key !== 'attempts'))] : [];
    const record = { ...(prior || {}), id, batchId:existingBatchId(body.program, body.batch), program:preview.scope.program, batch:preview.scope.batch, originalEmail:student.originalEmail, email:student.email, fullName:student.fullName, result:student.result, status:'SENDING', startedAt:new Date().toISOString(), finishedAt:'', error:'', review:null, actor:lib.text(user && (user.email || user.name)), fingerprint:student.fingerprint, attempts:oldAttempts };
    if (prior) await store.update('blogger_existing_mail', id, record); else await store.create('blogger_existing_mail', record);
    const claim = await store.get('blogger_existing_mail', id);
    if (!claim || stableJson(claim) !== stableJson(record)) throw lib.fail('delivery_claim_uncertain', 'Delivery claim could not be verified; nothing sent. Check history.', 503);
    await requireActiveLease(held, 'delivery_lease_lost', 'The delivery lock was lost. No Gmail request was made for this attempt; the SENDING claim requires review.');
    let status = 'SENT', error = '';
    try {
      await google.gmailSend(base64url(resultMime({from:preview.from.email, fromName:preview.from.name, to:student.email, subject:student.subject, text:student.body, replyTo:preview.from.replyTo})), google.bloggerClient());
    } catch (e) { status = 'UNCERTAIN'; error = mailErrorText(e).slice(0, 300); }
    const finished = { ...record, status, finishedAt:new Date().toISOString(), error };
    try {
      await store.update('blogger_existing_mail', id, finished);
      const checked = await store.get('blogger_existing_mail', id);
      if (!checked || stableJson(checked) !== stableJson(finished)) throw new Error('read-back failed');
    } catch (_) { throw lib.fail('delivery_outcome_uncertain', 'The send outcome could not be verified. Do not retry; inspect sender and delivery history.', 503); }
    return { delivery:finished, sent:status === 'SENT', uncertain:status !== 'SENT' };
  } finally { try { await held.release(); } catch (_) {} }
}

async function resultsLinkSave(body, user) {
  if (body.importMissing === true) throw lib.fail('phase1_required', 'Phase 2 cannot add students. Save missing students in Phase 1 first, then return to Phase 2.', 409);
  const source = await resultsFromLink(body);
  /* The batch is worked out from the link and the name of the file; what was
     chosen on the screen is only the tie-break. A scope nobody had to type is
     a scope nobody can type wrong. */
  const wanted = await guessScope(source.rows, source.name, body);
  body = {
    ...body,
    program: lib.text(body.program) || wanted.program,
    batch: lib.text(body.batch) || wanted.batch
  };
  if (!lib.text(body.program) || !lib.text(body.batch)) {
    throw lib.fail("scope_required", "Choose the program and batch before saving linked results.", 400);
  }
  const mismatch = source.rows.some(r =>
    (lib.text(r.program) && lib.normProgram(r.program) !== lib.normProgram(body.program)) ||
    (lib.text(r.batch) && !lib.sameBatch(r.batch, body.batch)));
  if (mismatch) throw lib.fail("result_scope_mismatch", "The result link contains a different program or batch from the selection; nothing was saved.", 400);
  /* Phase 2 only writes results onto the exact cohort saved by Phase 1.
     A results link must never create that cohort or import missing students. */
  phase1Cohort(await readIntakeTab(), body, { exact: true });
  const { scope, ...answer } = await resultsSave(body, user, source);
  const record = await recordResultLink({
    program: scope.program, batch: scope.batch, link: body.link,
    students: (scope && scope.total) || 0, passed: (scope && scope.passed) || 0, failed: (scope && scope.failed) || 0
  }, user);
  return { ...answer, seeded: null, linkSaved: Boolean(record), scope, detected: wanted };
}

/* ---------- the record of a saved link, and the view of the results ---------- */

/* A sheet of results is saved once and read many times: by the e-mails of
   Phase 2, by the pages of Phase 3, and by the certificates of Phase 4. The
   link the staff pasted is kept here, one row per program and batch, so the
   later phases do not ask for the same link again. The tab lives in the
   workbook management@actinst.com owns: nothing is shared with a link, and no
   second file is made. */
const RESULT_LINKS = "RESULT LINKS";
const RESULT_LINKS_HEADERS = ["PROGRAM", "BATCH", "LINK", "SAVED AT", "SAVED BY", "STUDENTS", "PASSED", "FAILED"];

async function ensureResultLinksTab() {
  const last = lib.colLetter(RESULT_LINKS_HEADERS.length - 1);
  const sheets = await via("sheets", "meta");
  const found = sheets.map(s => s.properties || s).find(p => String(p.title) === RESULT_LINKS);
  if (!found) {
    try { await via("sheets", "add", RESULT_LINKS, 200, RESULT_LINKS_HEADERS.length); }
    catch (e) {
      if (!/already exists/i.test(String(e.googleMessage || ""))) throw sheetsError(e, `Creating the ${RESULT_LINKS} tab failed`);
    }
    await writeCells({ raw: [{ range: emailRange(RESULT_LINKS, `A1:${last}1`), values: [RESULT_LINKS_HEADERS] }], typed: [] }, RESULT_LINKS);
    return { created: true };
  }
  return { created: false };
}

/* The records, newest last. A workbook without the tab has none. */
async function readResultLinks() {
  let rows;
  try { rows = await via("sheets", "read", RESULT_LINKS, `A2:${lib.colLetter(RESULT_LINKS_HEADERS.length - 1)}`); }
  catch (e) {
    /* A workbook that has no record yet is a workbook of the first batch: the
       tab is made by the first save, so there is nothing to read. */
    if (e && (e.code === "missing_tab" || e.status === 400 && /Unable to parse range/i.test(String(e.googleMessage || "")))) return [];
    throw sheetsError(e, `Reading the ${RESULT_LINKS} tab failed`, RESULT_LINKS);
  }
  return (rows || []).map((r, i) => ({
    sheetRow: i + 2,
    program: lib.text(r && r[0]), batch: lib.text(r && r[1]), link: lib.text(r && r[2]),
    savedAt: lib.text(r && r[3]), savedBy: lib.text(r && r[4]),
    students: Number(r && r[5]) || 0, passed: Number(r && r[6]) || 0, failed: Number(r && r[7]) || 0
  })).filter(r => [r.program,r.batch,r.link,r.savedAt,r.savedBy,r.students,r.passed,r.failed].some(Boolean));
}

const linkKey = (program, batch) => `${lib.normProgram(program)}|${lib.normBatch(batch)}`;

/* One row per program and batch: a batch whose results are saved again keeps
   one record, the newest, not a stack of links nobody can tell apart. */
async function recordResultLink(info, user) {
  const program = lib.text(info.program);
  const batch = lib.text(info.batch);
  if (!program && !batch) return null;
  try {
    await ensureResultLinksTab();
    const rows = await readResultLinks();
    const at = nowText();
    const values = [[program, batch, lib.text(info.link), at, lib.text(user && user.email),
      String(Number(info.students) || 0), String(Number(info.passed) || 0), String(Number(info.failed) || 0)]];
    const last = lib.colLetter(RESULT_LINKS_HEADERS.length - 1);
    const found = rows.find(r => linkKey(r.program, r.batch) === linkKey(program, batch));
    if (found) {
      await writeCells({ raw: [{ range: emailRange(RESULT_LINKS, `A${found.sheetRow}:${last}${found.sheetRow}`), values }], typed: [] }, RESULT_LINKS);
    } else {
      const row = await nextRowOf(RESULT_LINKS);
      await growGrid(RESULT_LINKS, row);
      await writeCells({ raw: [{ range: emailRange(RESULT_LINKS, `A${row}:${last}${row}`), values }], typed: [] }, RESULT_LINKS);
    }
    return { program, batch, link: lib.text(info.link), savedAt: at };
  } catch (_) {
    /* The results themselves are what matter: a record that could not be
       written is reported, never thrown in front of a save that worked. */
    return null;
  }
}

/* Determine the cohort without throwing away one half of the scope when the
   other half came from a different source. Program and batch columns, the
   workbook's known program codes, the file name, and the person's choice all
   contribute; ambiguous values are left for the person to choose. */
async function guessScope(rows, name, chosen) {
  const uniqueValues = (key) => {
    const values = new Map();
    for (const row of rows || []) {
      const value = lib.text(row[key]);
      if (value) values.set(key === "program" ? lib.normProgram(value) : lib.normBatch(value), value);
    }
    return [...values.values()];
  };
  const rowPrograms = uniqueValues("program");
  const rowBatches = uniqueValues("batch");
  const chosenProgram = lib.text(chosen && chosen.program);
  const chosenBatch = lib.text(chosen && chosen.batch);
  const words = lib.text(name)
    .replace(/\.(xlsx|xls|csv)$/i, " ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/\bcopy\b/gi, " ")
    .replace(/\b(19|20)\d{2}\b/g, " ")
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
  let known = [];
  try { known = await knownPrograms(); } catch (_) { known = []; }
  if (chosenProgram) known.push(chosenProgram);
  const hits = [...new Map(known.map(code => [lib.normProgram(code), lib.text(code)]).filter(([key]) => key))]
    .map(([, code]) => code)
    .filter(code => words.includes(code.toUpperCase().replace(/[^A-Z0-9]+/g, "")))
    .sort((a, b) => String(b).length - String(a).length);
  const filenameProgram = hits[0] || "";
  const filenameBatch = words.find(word => /^\d{1,4}$/.test(word)) || "";
  const program = rowPrograms.length === 1
    ? rowPrograms[0]
    : rowPrograms.length > 1
      ? (rowPrograms.find(value => lib.normProgram(value) === lib.normProgram(chosenProgram)) || "")
      : (filenameProgram || chosenProgram);
  const batch = rowBatches.length === 1
    ? rowBatches[0]
    : rowBatches.length > 1
      ? (rowBatches.find(value => lib.normBatch(value) === lib.normBatch(chosenBatch)) || "")
      : (filenameBatch || chosenBatch);
  const from = rowPrograms.length === 1 || rowBatches.length === 1
    ? "the link"
    : (filenameProgram || filenameBatch ? "the name of the file" : "");
  return { program, batch, from };
}

/* The program and the batch the saved results really landed in. The screen
   may know them, but a link that names its own batch is the truth. */
function linkScope(rows, body) {
  const programs = [...new Set((rows || []).map(r => lib.text(r.program)).filter(Boolean))];
  const batches = [...new Set((rows || []).map(r => lib.text(r.batch)).filter(Boolean))];
  return {
    program: programs.length === 1 ? programs[0] : lib.text(body && body.program),
    batch: batches.length === 1 ? batches[0] : lib.text(body && body.batch)
  };
}

/* The result list of a batch, read-only: the same two answers as the screen
   of Phase 2, for the pages of Phase 3 and the lists of Phase 4. Nothing is
   written here, and the link that made them is shown with them. */
async function resultsView(body) {
  const tab = await readIntakeTab();
  const doneUpdates = await phase3DoneUpdates();
  const links = await readResultLinks();
  const linkOf = (program, batch) => {
    const hit = links.find(l => linkKey(l.program, l.batch) === linkKey(program, batch));
    return hit ? { link: hit.link, savedAt: hit.savedAt, savedBy: hit.savedBy } : null;
  };
  const rowsOf = (list) => list.map(row => ({
    row: row.row,
    fullName: row.displayName || row.fullName || "",
    email: row.sourceEmail || "",
    program: lib.text(row.program), batch: lib.text(row.batch),
    result: intake.resultOf(row, intake.PASSING_GRADE),
    grade: lib.formatGrade(row.grade, row.gradeScale) || lib.text(row.grade),
    certNumber: lib.text(row.certNumber),
    phase3Done: phase3Done(row, doneUpdates)
  }));
  /* The batches the tab can answer for: every program and batch that has a
     result, the recorded link beside it when there is one. */
  const seen = new Map();
  for (const row of tab.rows) {
    const program = lib.text(row.program);
    const batch = lib.text(row.batch);
    if (!program && !batch) continue;
    const key = linkKey(program, batch);
    if (!seen.has(key)) seen.set(key, { program, batch, total: 0, passed: 0, failed: 0, unresulted: 0 });
    const entry = seen.get(key);
    entry.total += 1;
    const result = intake.resultOf(row, intake.PASSING_GRADE);
    if (result === "PASSED") entry.passed += 1;
    else if (result === "FAILED") entry.failed += 1;
    else entry.unresulted += 1;
  }
  const scopes = [...seen.values()].map(s => ({ ...s, ...(linkOf(s.program, s.batch) || {}) }))
    .sort((a, b) => String(a.program).localeCompare(String(b.program)) || String(a.batch).localeCompare(String(b.batch)));
  const inScope = scopeRows(tab.rows, body);
  const passers = rowsOf(inScope.filter(r => intake.resultOf(r, intake.PASSING_GRADE) === "PASSED"));
  const failures = rowsOf(inScope.filter(r => intake.resultOf(r, intake.PASSING_GRADE) === "FAILED"));
  const wanted = linkScope(inScope, body);
  const record = linkOf(wanted.program, wanted.batch);
  return {
    program: wanted.program, batch: wanted.batch,
    total: inScope.length, passed: passers.length, failed: failures.length,
    hiddenCompleted: inScope.filter(row => phase3Done(row, doneUpdates)).length,
    passers, failures, scopes,
    link: record ? record.link : "", savedAt: record ? record.savedAt : "", savedBy: record ? record.savedBy : ""
  };
}

/* Legacy tools that write Blogger pages must serialize with the batch update.
   External writers do not participate; this lease is not a Blogger-side CAS. */
// Serialize Phase 1 roster appends and Phase 2 linked result writes. Vercel's
// Blogger function is bounded to 60 seconds; the ten-minute lease exceeds it.
const ROSTER_APPEND_ACTIONS = new Set(["intake_save", "results_link_save"]);
async function runRosterWriter(run, body, user) {
  if (process.env.VERCEL && !supa.enabled()) throw lib.fail("roster_lock_unavailable", "Shared roster lock unavailable; no rows were added.", 503);
  let held;
  try { held = await lease.acquire("blogger_roster_writes", 600000); }
  catch (_) { throw lib.fail("roster_lock_unavailable", "Shared roster lock unavailable; no rows were added.", 503); }
  if (!held.ok) throw lib.fail("roster_write_in_progress", "Another roster or linked-results save is running; wait and check again.", 409);
  try { return await run(body, user); }
  finally { try { await held.release(); } catch (_) { /* lease expires */ } }
}

// Serialize app-managed changes to the inputs and identity links used by page
// updates/deletions as well as direct Blogger writes. Manual Sheets/Blogger
// edits and other external clients cannot participate in this lease.
const PAGE_WRITE_ACTIONS = new Set([
  "update_details", "set_password", "update_dates", "apply_photos", "blogger_make_pages", "page_restore", "page_link_confirm", "interrupted_page_resolve", "failed_page_delete",
  "intake_save", "intake_page_record", "intake_update", "intake_delete", "intake_clear", "batch_reset_backup", "batch_reset_confirm", "batch_reset_restore", "results_save", "results_clear", "results_link_save",
  "batch_generate", "batch_posters", "posters_save", "posters_link", "posters_done", "poster_decide",
  "save_dates", "generate_passwords", "sync_pages", "records_clear", "pictures_share", "pictures_open", "email_setup", "email_program_save"
]);
async function runPageWriter(run, body, user) {
  if (process.env.VERCEL && !supa.enabled()) throw lib.fail("blogger_lock_unavailable", "Shared Blogger write lock unavailable; nothing was changed.", 503);
  let held;
  try { held = await lease.acquire("blogger_page_writes", 600000); }
  catch (_) { throw lib.fail("blogger_lock_unavailable", "The Blogger write lock is unavailable; nothing was changed.", 503); }
  if (!held.ok) throw lib.fail("blogger_write_in_progress", "Another Blogger write is in progress. Wait and preview again.", 409);
  try { return await run(body, user); }
  finally { try { await held.release(); } catch (_) { /* lease expires */ } }
}

const ACTIONS = {
  update_details: updateDetails,
  inspect_row: inspectRow,
  set_password: setPassword,
  generate_passwords: generatePasswords,
  preview_dates: previewDates,
  update_dates: updateDates,
  save_dates: saveDates,
  sync_pages: syncPages,
  scan_photos: scanPhotos,
  apply_photos: applyPhotos,
  make_photo_public: makePhotoPublic,
  make_photos_public: makePhotosPublic,
  intake_check: intakeCheck,
  intake_export: intakeExport,
  intake_page_lookup: intakePageLookup,
  intake_page_record: intakePageRecord,
  intake_save: intakeSave,
  intake_update: intakeUpdate,
  intake_delete: intakeDelete,
  batch_reset_preview: batchResetPreview,
  batch_reset_backup: batchResetBackup,
  batch_reset_verify: batchResetVerify,
  batch_reset_confirm: batchResetConfirm,
  batch_reset_restore: batchResetRestore,
  intake_clear: intakeClearSaved,
  batch_generate: batchGenerate,
  batch_posters: batchPosters,
  posters_scan: postersScan,
  posters_blanks: posterBlanks,
  posters_save: postersSave,
  posters_link: postersLink,
  posters_done: postersDone,
  poster_decide: posterDecide,
  results_check: resultsCheck,
  results_save: resultsSave,
  certificates_check: certificatesCheck,
  certificates_scopes: certificatesScopes,
  certificates_export: certificatesExport,
  results_link_check: resultsLinkCheck,
  existing_results_scope: existingResultsScope,
  existing_results_preview: existingResultsPreview,
  existing_results_view: existingResultsView,
  existing_email_preview: existingEmailPreview,
  existing_email_send: existingEmailSend,
  existing_email_correct: existingEmailCorrect,
  existing_email_attest_sent: existingEmailAttestSent,
  existing_email_attest_nondelivery: existingEmailAttestNonDelivery,
  existing_results_save: existingResultsSave,
  existing_results_add_ready: existingResultsAddReady,
  existing_phase3_review: existingPhase3Review,
  existing_page_list_preview: existingPageListPreview,
  existing_page_list_update: existingPageListUpdate,
  existing_page_list_generate: existingPageListGenerate,
  existing_page_list_view: existingPageListView,
  existing_page_list_inspect: existingPageInspect,
  existing_page_list_reconcile: existingPageReconcile,
  results_link_save: resultsLinkSave,
  results_view: resultsView,
  results_clear: resultsClear,
  results_email_preview: resultsEmailPreview,
  results_email_send: resultsEmailSend,
  results_email_single_preview: singlePhaseOneMailPreview,
  results_email_single_send: singlePhaseOneMailSend,
  results_email_single_reconcile: singlePhaseOneMailReconcile,
  page_link_preview: pageLinkPreview,
  page_link_confirm: pageLinkConfirm,
  interrupted_page_inspect: interruptedPageInspect,
  interrupted_page_resolve: interruptedPageResolve,
  failed_pages_review: failedPagesReview,
  failed_qr_review: failedQrReview,
  failed_qr_trash: failedQrTrash,
  failed_qr_inspect: failedQrInspect,
  failed_qr_reconcile: failedQrReconcile,
  failed_page_delete: failedPageDelete,
  blogger_preview: bloggerPreview,
  blogger_details: bloggerDetails,
  pictures_share: sharePictures,
  missing_fields: missingFields,
  pictures_open: picturesOpen,
  records_clear: recordsClear,
  blogger_no_pages: bloggerNoPages,
  blogger_pages_view: bloggerPagesView,
  blogger_make_pages: bloggerMakePages,
  blogger_run: bloggerRun,
  page_backup: pageBackup,
  page_restore: pageRestore,
  connection_check: connectionCheck,
  email_setup: emailSetup,
  email_template_save: emailTemplateSave,
  email_program_save: emailProgramSave,
  email_institute_save: emailInstituteSave,
  email_preview: emailPreview
};

module.exports = async (req, res) => {
  if (req.method === "OPTIONS") return preflight(res, "GET, POST, OPTIONS");

  const check = await requireAdmin(req, "blogger");
  if (!check.ok) return json(res, check.status, { error: check.error, detail: check.detail });

  if (req.method === "GET") {
    let url;
    try { url = new URL(req.url || "/api/blogger", "http://localhost"); }
    catch (_) { return json(res, 400, { error: "Bad request" }); }
    try {
      if (url.searchParams.get("view") === "intake") {
        return json(res, 200, { ok: true, ...(await intakeView()) });
      }
      if (url.searchParams.get("view") === "emails") {
        return json(res, 200, { ok: true, ...(await emailView()) });
      }
      if (url.searchParams.get("view") === "backups") {
        return json(res, 200, { ok: true, ...(await backupsView()) });
      }
      if (url.searchParams.get("view") === "pages") {
        const wb = await loadWorkbook();
        const q = String(url.searchParams.get("q") || "").trim().toLowerCase();
        const found = wb.pages.rows.filter(p => !q ||
          `${p.title} ${p.fullName} ${p.email} ${p.program}`.toLowerCase().includes(q));
        return json(res, 200, {
          ok: true, total: wb.pages.rows.length, found: found.length,
          pages: found.slice(0, 200).map(p => ({
            row: p.row, title: p.title, fullName: p.fullName, pageStatus: p.pageStatus,
            pageId: p.pageId, url: p.url, email: p.email, program: p.program, result: p.result
          }))
        });
      }
      const refresh = url.searchParams.get("refresh") === "1";
      if (!refresh && cache.data && Date.now() - cache.at < CACHE_MS) {
        return json(res, 200, { ok: true, data: cache.data, cached: true });
      }
      const data = overview(await loadWorkbook());
      cache = { data, at: Date.now() };
      return json(res, 200, { ok: true, data });
    } catch (e) {
      return json(res, e.status || 500, { error: e.message || "The ACTI workbook could not be read.", code: e.code || "error" });
    }
  }

  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });

  let body;
  try { body = await readJson(req); }
  catch (e) { return json(res, e.status || 400, { error: e.message }); }

  const action = String(body.action || "");
  const run = ACTIONS[action];
  if (!run) return json(res, 400, { error: "Unknown action.", code: "unknown_action" });

  try {
    // When both locks are needed always acquire page before roster, avoiding
    // a lock-order inversion with other app-managed input/page operations.
    const result = PAGE_WRITE_ACTIONS.has(action)
      ? await runPageWriter(ROSTER_APPEND_ACTIONS.has(action)
          ? (b, u) => runRosterWriter(run, b, u) : run, body, check.user)
      : ROSTER_APPEND_ACTIONS.has(action)
        ? await runRosterWriter(run, body, check.user)
        : await run(body, check.user);
    cache = { data: null, at: 0 }; // the workbook changed: the next GET reads it again
    const s = result.summary;
    const meta = s && typeof s === "object"
      ? Object.keys(s).map(key => `${s[key]} ${key}`).join(", ")
      : String(s || "");
    await logAudit(check.user, `blogger_${action}`, action, meta);
    return json(res, 200, { ok: true, ...result });
  } catch (e) {
    return json(res, e.status || 500, { error: e.message || "The action failed.", code: e.code || "error", ...(Array.isArray(e.incomplete) ? { incomplete: e.incomplete } : {}) });
  }
};
