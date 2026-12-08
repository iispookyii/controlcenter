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
        { action: "email_setup" }                      creates the e-mail tabs that are missing
        { action: "email_template_save", result, subject, body }
        { action: "email_program_save", program: { program, programName, examName, designation,
                institute, formsLink, membershipEmail, applicationSubject, fbGroupLink } }
        { action: "email_institute_save", institute: { institute, instituteName, bankName,
                accountName, accountNumber } }
        { action: "email_preview", program, name?, grade?, examDate?, drafts? }
   GET  /api/blogger?view=intake          -> FOR POSTER (THIS WEEK), the list of a new batch
   GET  /api/blogger?view=emails          -> the e-mail template, the programs and the institutes

   What this replaces: the Apps Script "ACTI CONTROL CENTER" (Code.gs), plus
   UPDATE BLOGGER.txt and DATE UPDATE.txt. Those scripts ran inside a bound
   Google Sheet, could not see each other's variables and stopped at the
   6-minute limit. Here every action is one HTTP request with a dry run.

   The record is the workbook "ACTI BLOGGER WORKBOOK", the copy of "ACTI INTAKE
   PHASE 1" that management@actinst.com owns (api/_blogger.js describes the
   tabs and the page template). Nothing is stored in the Control Center
   database except the audit trail.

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
     BLOGGER_PHOTO_WIDTH         picture width on the page (default 400)
     BLOGGER_ALLOW_OTHER_PHOTOS  "1" also accepts pictures that are not in Drive
     BLOGGER_ALLOW_SERVICE_ACCOUNT  "1" lets the service account read the
                                 workbook and Drive when the connected
                                 account cannot (default: never)
     BLOGGER_REGISTRATION_SHEET_ID registration sheet that the list of a new
                                 batch is looked up in (default: "ACTI ONLINE
                                 REGISTRATION V2 (Mga Tugon)")
   ========================================================================== */

const { json, preflight, requireAdmin, readJson, logAudit } = require("./_lib");
const google = require("./_google");
const lib = require("./_blogger");
const intake = require("./_intake");
const email = require("./_email");

const TIMEOUT_MS = 20000;
const CACHE_MS = 20 * 1000;
const CONCURRENCY = 5;
const MAX_BATCH = 40;
const LOG_LIMIT = 100;
const PAGE_FIELDS = "nextPageToken,items(id,title,url,status)";
const META_FIELDS = "sheets.properties(sheetId,title,gridProperties(rowCount,columnCount))";

const env = (name, fallback) => {
  const value = String(process.env[name] || "").trim();
  return value || fallback;
};
const sheetId = () => env("BLOGGER_SHEET_ID", lib.DEFAULT_SHEET_ID);
const blogId = () => env("BLOGGER_BLOG_ID", lib.DEFAULT_BLOG_ID);
const logoUrl = () => env("BLOGGER_LOGO_URL", "");
const photoFolderId = () => env("BLOGGER_PHOTO_FOLDER_ID", lib.DEFAULT_PHOTO_FOLDER_ID);
const photoWidth = () => Number(process.env.BLOGGER_PHOTO_WIDTH) || lib.DEFAULT_PHOTO_WIDTH;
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
  const meta = async (id) => (await rawRequest(google.sheetsBase, `${base(id)}?fields=${encodeURIComponent(META_FIELDS)}`, { token: await token() })).sheets || [];
  const read = async (id, title, range, render) => values(await rawRequest(
    google.sheetsBase,
    `${base(id)}/values/${google.encodeRange(title, range)}` +
      (render
        ? `?valueRenderOption=${render}&majorDimension=ROWS`
        : "?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER&majorDimension=ROWS"),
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

function driveOps(token) {
  return {
    get: async (path) => rawRequest(google.apiBase, path, { token: await token() }),
    share: async (fileId) => rawRequest(
      google.apiBase,
      `/drive/v3/files/${encodeURIComponent(fileId)}/permissions?supportsAllDrives=true`,
      { method: "POST", token: await token(), body: { type: "anyone", role: "reader" } }
    )
  };
}

const OPS = {
  sheets: {
    user: () => sheetsOps(() => google.getUserAccessToken(false)),
    "service-account": () => sheetsOps(() => google.getAccessToken([google.SCOPES.sheets]))
  },
  drive: {
    user: () => driveOps(() => google.getUserAccessToken(false)),
    "service-account": () => driveOps(() => google.getAccessToken([google.SCOPES.drive]))
  }
};

/* Which identity answered last is remembered for the next call. */
const identity = { sheets: "", drive: "" };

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
  if (google.oauthClient()) can.push("user");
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
  if (identity[kind] === "user" || google.oauthClient()) return "the connected Google account (management@actinst.com)";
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
  if (!google.oauthClient()) {
    const error = lib.fail("blogger_not_connected",
      "Blogger is not connected yet. Open /api/google/connect?key=<CRON_SECRET>, sign in as management@actinst.com, " +
      "and put the new refresh token in Vercel as GOOGLE_OAUTH_REFRESH_TOKEN.", 503);
    error.fatal = true;
    throw error;
  }
  const fresh = async (force) => {
    try { return await google.getUserAccessToken(force); }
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
        results[index] = await worker(items[index]);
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
    photoWidth: photoWidth(),
    logoUrl: logoUrl(),
    allowOtherPhotos: allowOtherPhotos(),
    registrationSheetId: registrationSheetId(),
    intakeTab: intake.INTAKE_TAB,
    google: {
      sheets: identity.sheets || (google.oauthClient() ? "user" : fallbackIdentity()),
      drive: identity.drive || (google.oauthClient() ? "user" : fallbackIdentity()),
      blogger: google.oauthClient() ? "user" : "none",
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
const DRIVE_LIST_FIELDS = "nextPageToken,files(id,name,mimeType,permissions(type,role))";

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
            folder: entry.item.name,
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
async function loadRegistration(id) {
  let sheets;
  try { sheets = await via("sheets", "metaIn", id); }
  catch (e) { throw registrationError(e); }
  const tabs = [];
  for (const sheet of sheets) {
    const title = lib.text((sheet.properties || sheet).title);
    if (!title) continue;
    let head;
    try { head = await via("sheets", "readIn", id, title, REGISTRATION_HEAD, "FORMATTED_STRING"); }
    catch (e) { continue; }                       // a chart or a tab that cannot be read as values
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

function intakeSummary(upload, id, index, merged) {
  return {
    file: { name: upload.name, kind: upload.kind, sheetName: upload.sheetName, students: merged.students.length, missingColumns: upload.missingColumns },
    registration: { sheetId: id, tabs: index.tabs, rows: index.rows, duplicates: index.duplicates },
    total: merged.students.length,
    ready: merged.ready.length,
    blocked: merged.blocked.length,
    students: merged.students
  };
}

/* Reads the list and looks every student up. Nothing is written. */
async function intakeCheck(body) {
  const upload = readUpload(body);
  const id = registrationSheetId(body);
  const index = await loadRegistration(id);
  const merged = intake.mergeList(upload.rows, index);
  return { dryRun: true, ...intakeSummary(upload, id, index, merged) };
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

/* Saves the list in the tab. A student whose e-mail, program and batch are
   already there is left alone and reported. */
async function intakeSave(body, user) {
  const upload = readUpload(body);
  const id = registrationSheetId(body);
  const index = await loadRegistration(id);
  const merged = intake.mergeList(upload.rows, index);
  const tab = await ensureIntakeTab(merged.students.length);
  const seen = new Set(tab.rows.map(intake.intakeKey));
  const rows = [];
  const skipped = [];
  const addedAt = nowText();
  const addedBy = user && user.email;
  for (const student of merged.students) {
    const key = intake.intakeKey(student);
    if (seen.has(key)) {
      skipped.push({ line: student.line, email: student.sourceEmail, fullName: student.fullName, reason: `already in ${intake.INTAKE_TAB}` });
      continue;
    }
    seen.add(key);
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
  return {
    dryRun: false, ...intakeSummary(upload, id, index, merged),
    tab: intake.INTAKE_TAB, created: tab.created,
    saved: rows.length, firstRow, lastRow: rows.length ? firstRow + rows.length - 1 : 0, skipped
  };
}

/* The tab for the page: the newest rows first. */
async function intakeView() {
  const lastColumn = lib.colLetter(intake.INTAKE_HEADERS.length - 1);
  let parsed;
  try { parsed = intake.parseIntake(await read(intake.INTAKE_TAB, `A1:${lastColumn}`)); }
  catch (e) {
    if (e && e.code === "missing_tab") return { exists: false, tab: intake.INTAKE_TAB, total: 0, ready: 0, blocked: 0, rows: [] };
    throw e;
  }
  const rows = parsed.rows.slice(-INTAKE_VIEW_LIMIT).reverse();
  return {
    exists: true, tab: intake.INTAKE_TAB,
    total: parsed.rows.length,
    ready: parsed.rows.filter(r => !r.blocked).length,
    blocked: parsed.rows.filter(r => r.blocked).length,
    rows
  };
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
  const [template, programs, institutes] = await Promise.all([
    readEmailTab(email.TABS.template, lib.colLetter(email.TEMPLATE_HEADERS.length - 1)),
    readEmailTab(email.TABS.programs, lib.colLetter(email.PROGRAM_HEADERS.length - 1)),
    readEmailTab(email.TABS.institutes, lib.colLetter(email.INSTITUTE_HEADERS.length - 1))
  ]);
  const t = template ? email.parseTemplates(template) : null;
  const p = programs ? email.parsePrograms(programs) : null;
  const i = institutes ? email.parseInstitutes(institutes) : null;
  return {
    exists: !!(template && programs && institutes),
    tabs: { template: !!template, programs: !!programs, institutes: !!institutes },
    tabNames: { template: email.TABS.template, programs: email.TABS.programs, institutes: email.TABS.institutes },
    template: {
      passed: t ? emailTemplateRow(t, "PASSED") : { row: 0, ...email.DEFAULT_TEMPLATE.PASSED },
      failed: t ? emailTemplateRow(t, "FAILED") : { row: 0, ...email.DEFAULT_TEMPLATE.FAILED }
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
  for (const kind of ["template", "programs", "institutes"]) {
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
  await ensureEmailTab("template");
  const title = email.TABS.template;
  const parsed = email.parseTemplates(await read(title, `A1:${lib.colLetter(email.TEMPLATE_HEADERS.length - 1)}`));
  const found = parsed.rows.find(r => r.result === result);
  const row = found ? found.row : (parsed.rows.length ? parsed.rows[parsed.rows.length - 1].row + 1 : 2);
  const values = { result, subject, body: text };
  await writeCells({ raw: emailCells(title, parsed.columns, email.TEMPLATE_FIELDS, row, values), typed: [] });
  await appendLog(user, "EMAIL TEMPLATE", `${result} template saved`);
  return { result, row, created: !found, subject, body: text };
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

/* ---------- route ---------- */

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
  intake_save: intakeSave,
  email_setup: emailSetup,
  email_template_save: emailTemplateSave,
  email_program_save: emailProgramSave,
  email_institute_save: emailInstituteSave,
  email_preview: emailPreview
};

module.exports = async (req, res) => {
  if (req.method === "OPTIONS") return preflight(res, "GET, POST, OPTIONS");

  const check = await requireAdmin(req);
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
    const result = await run(body, check.user);
    cache = { data: null, at: 0 }; // the workbook changed: the next GET reads it again
    const s = result.summary;
    const meta = s && typeof s === "object"
      ? `${s.updated} updated, ${s.unchanged} unchanged, ${s.errors} errors`
      : String(s || "");
    await logAudit(check.user, `blogger_${action}`, action, meta);
    return json(res, 200, { ok: true, ...result });
  } catch (e) {
    return json(res, e.status || 500, { error: e.message || "The action failed.", code: e.code || "error" });
  }
};
