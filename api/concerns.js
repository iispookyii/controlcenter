/* ==========================================================================
   CONTROL CENTER — Student Concerns
   GET  /api/concerns            -> dashboard data (cached for 30 seconds)
   GET  /api/concerns?refresh=1  -> bypass the cache
   POST /api/concerns            -> staff actions (on_process, needs_more,
                                    resolve, resend, process, attach_start,
                                    attach_chunk, attach_remove)

   Reading needs no Google credentials when the sheet is shared as "Anyone
   with the link can view": it is read through the public "Google
   Visualization" endpoint. When the sheet is restricted, the service account
   reads it instead.

   Writing (new tickets, status changes, uploads to Drive) needs the service
   account described in README -> "Student Concerns: e-mail and status
   updates". Without it the dashboard stays view-only. E-mail is sent through
   the Gmail API with the OAuth refresh token from api/google.js.

   Environment (all optional):
     CONCERNS_SHEET_ID        spreadsheet id (defaults to the ACTI sheet)
     CONCERNS_RESPONSE_SHEET  exact response tab name, e.g. "Form Responses 2"
     CONCERNS_RESPONSE_GID    tab id used when the name cannot be resolved
                              (default 1256401490; empty disables the fallback)
     CONCERNS_TIMEZONE        IANA zone of the sheet (default Asia/Manila)
     CONCERNS_STAFF           comma-separated staff names, used only when the
                              "Staff" tab cannot be read
     CONCERNS_FORM_ID         student form id (defaults to the ACTI form)
     CONCERNS_FORM_URL        internal: overrides the form's view URL (tests)
     CONCERNS_GVIZ_BASE       internal: overrides the Google host (tests)
   ========================================================================== */

const store = require("./_store");
const { json, preflight, requireSession, readJson, logAudit, SUPER_ADMINS } = require("./_lib");
const google = require("./_google");
const lock = require("./_lock");
const mailer = require("./_mailer");
const lib = require("./_concerns");

const {
  SHEET_ID, DRIVE_FOLDER_ID, TIMEZONE,
  STATUS_PENDING, STATUS_NEEDS_INFO, STATUS_ON_PROCESS, STATUS_RESOLVED,
  COMPLEXITY_POINTS, DEFAULT_COMPLEXITY, RESOLUTION_ATTACHMENT, STAFF_ATTACHMENTS, SLA_PAUSED, OVERDUE_NOTIFIED, DUPLICATE_CHECK, MANAGED_COLUMNS, FORM_FIELDS,
  norm, normKey, text, pad, at, camel, fmtDate, fmtDateTime, fmtStamp, parseGvizDate,
  toDate, splitList, urls, isEmail, normalizeComplexity, fail
} = lib;

const GVIZ_BASE = String(process.env.CONCERNS_GVIZ_BASE || "https://docs.google.com/spreadsheets/d").replace(/\/+$/, "");
const RESPONSE_SHEET = String(process.env.CONCERNS_RESPONSE_SHEET || "").trim();
const RESPONSE_GID = process.env.CONCERNS_RESPONSE_GID === undefined
  ? "1256401490"
  : String(process.env.CONCERNS_RESPONSE_GID).trim();
const FORM_ID = process.env.CONCERNS_FORM_ID || "1W_gKHyRmAcZQ54inas9FFoKKANw-1bxQ_QzfqWPWfi4";
const FORM_VIEW_URL = String(process.env.CONCERNS_FORM_URL || `https://docs.google.com/forms/d/${FORM_ID}/viewform`).trim();

const CACHE_MS = 30 * 1000;          // how long a result is reused
const DISCOVER_MS = 5 * 60 * 1000;   // how long the response tab name is reused
const FETCH_TIMEOUT_MS = 15000;
const PROCESS_COOLDOWN_MS = 45 * 1000; // how often a warm instance looks for new answers
const PROCESS_LEASE_MS = 120 * 1000;   // one instance at a time creates tickets
const OVERDUE_COOLDOWN_MS = 5 * 60 * 1000; // how often a warm instance looks for overdue concerns
const OVERDUE_BUDGET_MS = 12 * 1000;       // the dashboard must not wait long for the warnings

/* Used only when the "Staff" / "Concern Categories" tabs cannot be read, so
   the KPI still lists the whole team. Override with CONCERNS_STAFF. */
const DEFAULT_STAFF = ["Abi", "Sarah", "Eds", "Sir Jun", "Ten", "Mon", "Isa", "Anj", "Pat", "Ma'am Cham"];
const RESPONSE_HEADERS = ["ticket id", "concern category", "category"];
const STAFF_HEADERS = ["staff name", "name"];
const CATEGORY_HEADERS = ["concern category", "category"];
const STAFF_EMAIL_HEADERS = ["email", "email address", "staff email", "e-mail"];
const CATEGORY_ADMIN_HEADERS = ["assigned admin", "assigned staff", "assigned to", "handlers", "handler", "admin", "staff", "assigned"];

/* Warm serverless instances reuse these */
let resultCache = { data: null, at: 0 };
let discovered = { name: "", at: 0 };
let formState = { data: null, at: 0 };
let lastProcessAt = 0;
let lastOverdueAt = 0;
let publicBlockedUntil = 0;       // the sheet is not shared with the link (see fetchTab)

/* ---------- Google Visualization API (gviz): reading without credentials ---------- */

function cellValue(cell) {
  if (!cell || cell.v === null || cell.v === undefined) return "";
  const v = cell.v;
  if (typeof v === "number") {
    // keep the displayed text (e.g. a phone number stored as a number)
    return cell.f === null || cell.f === undefined || cell.f === "" ? v : String(cell.f);
  }
  if (typeof v === "boolean") return v;
  if (typeof v === "string") {
    if (v.indexOf("Date(") === 0) return parseGvizDate(v) || (cell.f == null ? v : String(cell.f));
    return v;
  }
  return v;
}

/* Reads one tab. Returns the gviz table, or null when the tab does not exist.
   Throws with .code:
     sheet_not_shared  Google answered with a sign-in / error page
     timeout           Google did not answer in time
     network           Google could not be reached
     upstream          Google answered with an unexpected error               */
async function fetchGviz(target) {
  const query = target.sheet
    ? "sheet=" + encodeURIComponent(target.sheet)
    : "gid=" + encodeURIComponent(target.gid);
  const url = `${GVIZ_BASE}/${encodeURIComponent(SHEET_ID)}/gviz/tq?tqx=out:json&headers=1&${query}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    let res;
    try {
      res = await fetch(url, {
        redirect: "follow",
        signal: controller.signal,
        headers: { Accept: "application/json, text/plain, */*" }
      });
    } catch (e) {
      if (e && e.name === "AbortError") throw fail("timeout", "Google Sheets did not answer in time.");
      throw fail("network", "Could not reach Google Sheets.");
    }

    const body = await res.text();
    const marker = body.indexOf("setResponse(");
    if (marker === -1) {
      // A sign-in page (sheet not shared) or an HTML error page.
      const signIn = res.status === 401 || res.status === 403 || /accounts\.google\.com/i.test(res.url || "") || /<html/i.test(body);
      throw signIn ? fail("sheet_not_shared") : fail("upstream", `Google Sheets answered with HTTP ${res.status}.`);
    }

    const from = body.indexOf("{", marker);
    const to = body.lastIndexOf("}");
    if (from === -1 || to <= from) throw fail("upstream", "Google Sheets returned an unreadable response.");
    let payload;
    try { payload = JSON.parse(body.slice(from, to + 1)); }
    catch (_) { throw fail("upstream", "Google Sheets returned an unreadable response."); }

    if (payload && payload.status === "error") {
      const message = text((payload.errors && payload.errors[0] && (payload.errors[0].detailed_message || payload.errors[0].message)) || "");
      if (/not found/i.test(message)) return null; // the tab does not exist
      throw fail("upstream", message || "Google Sheets rejected the request.");
    }
    if (!res.ok) throw fail("upstream", `Google Sheets answered with HTTP ${res.status}.`);
    if (!payload || payload.status !== "ok" || !payload.table) return null;
    return payload.table;
  } finally {
    clearTimeout(timer);
  }
}

function matchesExpected(row, expected) {
  return expected.some(name => row.some(v => { const k = norm(v); return k === name || k.indexOf(name) === 0; }));
}

/* gviz table -> { headers, rows }. When every column label is generic it may
   treat the first row as data; the expected header names let us correct that. */
function tableToSheet(table, expected) {
  const cols = Array.isArray(table.cols) ? table.cols : [];
  let headers = cols.map(c => String(c && c.label !== null && c.label !== undefined ? c.label : ""));
  let rows = (Array.isArray(table.rows) ? table.rows : [])
    .map(r => (r && Array.isArray(r.c) ? r.c : []).map(cellValue));
  const generic = headers.every(h => !h || /^[A-Za-z]+$/.test(h));
  if (generic && rows.length && matchesExpected(rows[0], expected || [])) {
    headers = rows[0].map(v => text(v));
    rows = rows.slice(1);
  }
  return { headers, rows };
}

function buildHeaderMap(headers) {
  const byName = {};
  const all = {};
  headers.forEach((h, index) => {
    const key = norm(h);
    if (!key) return;
    if (!(key in byName)) byName[key] = index;
    if (!all[key]) all[key] = [];
    all[key].push(index);
  });
  return { byName, all };
}

function emailCols(map) {
  const exact = [];
  const loose = [];
  Object.keys(map.all).forEach(key => {
    if (key.indexOf("email") === -1) return;
    (key === "email address" || key === "email" ? exact : loose).push(...map.all[key]);
  });
  const byColumn = (a, b) => a - b;
  return exact.sort(byColumn).concat(loose.sort(byColumn));
}

/* A response tab is the one with the form's category column. (The second form
   that collects additional proof has none and is skipped.) The Ticket ID column
   is added by this system, so a new tab does not need to have it yet. */
function isResponseTable(table) {
  if (!table) return false;
  const hm = buildHeaderMap(tableToSheet(table, RESPONSE_HEADERS).headers);
  return lib.findCol(hm.byName, FORM_FIELDS.category) >= 0;
}

/* Cheap fingerprint: two different tab names that answer with the same data
   mean the names are not being resolved (Google is returning a default tab). */
function tableSignature(table) {
  const first = table.rows && table.rows[0] && Array.isArray(table.rows[0].c) ? table.rows[0].c.map(cellValue) : [];
  return [(table.cols || []).length, (table.rows || []).length, norm(first.join("|"))].join("#");
}

/* ---------- the same tabs through the service account ---------- */

/* Values from the Sheets API -> the shape of a gviz table, so everything
   below (headers, rows, dates) works the same for both ways of reading. */
function tableFromValues(values) {
  const grid = Array.isArray(values) ? values : [];
  const headers = (Array.isArray(grid[0]) ? grid[0] : []).map(v => text(v));
  return {
    cols: headers.map(label => ({ label })),
    rows: grid.slice(1).map(cells => ({
      c: (Array.isArray(cells) ? cells : []).map(v => ({ v: v === undefined ? null : v }))
    }))
  };
}

/* Which account was asked, and for which spreadsheet: named in the errors, so
   a wrong service account or a wrong CONCERNS_SHEET_ID can be told apart
   without opening the Vercel settings. */
function serviceAccountLabel() {
  try {
    const cred = google.credentials();
    return cred && cred.email ? cred.email : "the service account";
  } catch (_) { return "the service account"; }
}

function shortId(id) {
  const s = String(id || "");
  return s.length > 14 ? s.slice(0, 6) + "…" + s.slice(-4) : s;
}

/* The spreadsheets the service account can actually see. A wrong id and a
   missing share both answer 404 from the Sheets API; this tells them apart.
   Best effort, and remembered for a minute: every tab candidate asks. */
let visibleCache = { promise: null, at: 0 };

async function listVisibleSpreadsheets() {
  try {
    const files = await google.driveList("mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false");
    if (!files.length) return "none";
    return files.slice(0, 10).map(f => `${f.name} (${shortId(f.id)})`).join(", ");
  } catch (e) {
    return "unknown (" + String((e && e.googleMessage) || (e && e.message) || e) + ")";
  }
}

function visibleSpreadsheets() {
  if (visibleCache.promise && Date.now() - visibleCache.at < 60 * 1000) return visibleCache.promise;
  visibleCache = { promise: listVisibleSpreadsheets(), at: Date.now() };
  return visibleCache.promise;
}

/* One tab by name or gid, read with the service account.
   Returns null when the tab does not exist (gviz answers the same way). */
async function readTabWithServiceAccount(target) {
  try {
    let title = target.sheet || "";
    if (!title) {
      const sheets = await google.sheetsMeta(SHEET_ID);
      const found = sheets.find(s => String(s.sheetId) === String(target.gid));
      if (!found) return null;
      title = found.title;
    }
    return tableFromValues(await google.sheetsRead(SHEET_ID, title));
  } catch (e) {
    const message = String(e && e.message ? e.message : e);
    if (/unable to parse range|does not exist/i.test(message)) return null; // the tab does not exist
    if (/^Google sign-in/i.test(message)) throw e;                         // the key itself, not the sheet
    if (e && (e.status === 401 || e.status === 403)) {
      const googleSays = String((e && e.googleMessage) || message).trim();
      throw fail("sheet_not_accessible",
        "The service account " + serviceAccountLabel() + " cannot read the spreadsheet " + shortId(SHEET_ID) +
        ". Share the sheet with the service account as Editor, or check CONCERNS_SHEET_ID. Google says: " + googleSays);
    }
    if (e && e.status === 404) { // the spreadsheet itself: wrong id, or no access for this account
      const visible = await visibleSpreadsheets();
      throw fail("sheet_not_found",
        "The spreadsheet " + shortId(SHEET_ID) + " was not found for the service account " + serviceAccountLabel() +
        ". Check CONCERNS_SHEET_ID: it must be the ID from the spreadsheet link, and that account must be an Editor on that sheet." +
        " Spreadsheets this account can see: " + visible + ".");
    }
    throw e;
  }
}

/* Public link first (no credentials needed). When the sheet is not shared
   with the link, the service account reads it instead. */
async function fetchTab(target) {
  if (!(google.isConfigured() && Date.now() < publicBlockedUntil)) {
    try {
      const table = await fetchGviz(target);
      publicBlockedUntil = 0;
      return table;
    } catch (e) {
      if (!google.isConfigured() || !e || e.code !== "sheet_not_shared") throw e;
      publicBlockedUntil = Date.now() + DISCOVER_MS; // do not ask again for a while
    }
  }
  return readTabWithServiceAccount(target);
}

/* ---------- finding the response tab ---------- */

async function loadResponseTable(refresh) {
  const now = Date.now();
  const errors = [];
  const tryName = async (name) => {
    try {
      const table = await fetchTab({ sheet: name });
      return isResponseTable(table) ? table : null;
    } catch (e) {
      if (e && e.code === "sheet_not_shared") throw e;
      errors.push(e);
      return null;
    }
  };

  let ambiguous = null; // newest valid candidate when the names are unreliable

  if (RESPONSE_SHEET) {
    const table = await tryName(RESPONSE_SHEET);
    if (table) return { table, name: RESPONSE_SHEET, target: { sheet: RESPONSE_SHEET } };
  } else {
    const cached = !refresh && discovered.name && now - discovered.at < DISCOVER_MS ? discovered.name : "";
    if (cached) {
      const table = await tryName(cached);
      if (table) return { table, name: cached, target: { sheet: cached } };
    }
    // Newest "Form Responses N" with the category column.
    // (A second form for additional proof has no category column and is skipped.)
    const candidates = [];
    for (let i = 9; i >= 1; i--) if ("Form Responses " + i !== cached) candidates.push("Form Responses " + i);
    const tables = await Promise.all(candidates.map(tryName));
    const valid = [];
    for (let i = 0; i < candidates.length; i++) {
      if (tables[i]) valid.push({ name: candidates[i], table: tables[i], sig: tableSignature(tables[i]) });
    }
    if (valid.length && !(valid.length > 1 && valid.every(v => v.sig === valid[0].sig))) {
      discovered = { name: valid[0].name, at: now };
      return { table: valid[0].table, name: valid[0].name, target: { sheet: valid[0].name } };
    }
    if (valid.length) ambiguous = valid[0];
  }

  // Fallback: the tab id from the sheet link (works when names are not resolved).
  if (RESPONSE_GID) {
    try {
      const table = await fetchTab({ gid: RESPONSE_GID });
      if (isResponseTable(table)) return { table, name: "gid " + RESPONSE_GID, target: { gid: RESPONSE_GID } };
    } catch (e) {
      if (e && e.code === "sheet_not_shared") throw e;
      errors.push(e);
    }
  }

  if (ambiguous) {
    discovered = { name: ambiguous.name, at: now };
    return { table: ambiguous.table, name: ambiguous.name, target: { sheet: ambiguous.name } };
  }
  if (errors.length) throw errors[0];
  throw fail("no_response_sheet");
}

/* The real tab name, also when the dashboard only knows its id */
async function tabTitle(response) {
  if (response.target.sheet) return response.target.sheet;
  const sheets = await google.sheetsMeta(SHEET_ID);
  const found = sheets.find(s => String(s.sheetId) === String(response.target.gid));
  if (!found) throw fail("no_response_sheet", "The response tab could not be found in the sheet.");
  return found.title;
}

/* Finds the response tab through the service account (no public sharing needed) */
async function scanResponseTab() {
  const sheets = await google.sheetsMeta(SHEET_ID);
  const candidates = sheets
    .map(s => {
      const m = /^form responses\s*(\d+)$/i.exec(s.title);
      return { title: s.title, order: m ? Number(m[1]) : -1 };
    })
    .filter(s => s.order > 0)
    .sort((a, b) => b.order - a.order);
  for (const candidate of candidates) {
    const header = await google.sheetsRead(SHEET_ID, candidate.title, "A1:ZZ1");
    const index = lib.headerIndex(header[0] || []);
    if (lib.findCol(index, FORM_FIELDS.category) >= 0) return candidate.title;
  }
  if (RESPONSE_GID) {
    const found = sheets.find(s => String(s.sheetId) === String(RESPONSE_GID));
    if (found) return found.title;
  }
  throw fail("no_response_sheet");
}

/* The tab the dashboard shows is the tab that is written to. When the sheet
   cannot be read publicly, the service account finds it instead. */
async function resolveWritableTab() {
  if (RESPONSE_SHEET) return RESPONSE_SHEET;
  try {
    return await tabTitle(await loadResponseTable(false));
  } catch (_) {
    return scanResponseTab();
  }
}

/* ---------- reading the supporting tabs ---------- */

function readCategories(sheet) {
  const map = {};
  if (!sheet) return map;
  const hm = buildHeaderMap(sheet.headers);
  const cCategory = lib.findCol(hm.byName, CATEGORY_HEADERS);
  const cAdmin = lib.findCol(hm.byName, CATEGORY_ADMIN_HEADERS);
  if (cCategory < 0) return map;
  sheet.rows.forEach(values => {
    const category = text(at(values, cCategory));
    if (!category) return;
    map[normKey(category)] = { category, adminNames: cAdmin >= 0 ? splitList(at(values, cAdmin)) : [] };
  });
  return map;
}

function readStaff(sheet, categories) {
  const names = [];
  const emails = {}; // normKey(name) -> e-mail, when the Staff tab lists one
  const add = (name) => {
    if (name && !names.some(existing => normKey(existing) === normKey(name))) names.push(name);
  };
  if (sheet) {
    const hm = buildHeaderMap(sheet.headers);
    const cName = lib.findCol(hm.byName, STAFF_HEADERS);
    const cEmail = lib.findCol(hm.byName, STAFF_EMAIL_HEADERS);
    if (cName >= 0) {
      sheet.rows.forEach(values => {
        const name = text(at(values, cName));
        add(name);
        const email = cEmail >= 0 ? text(at(values, cEmail)) : "";
        if (name && lib.isEmail(email)) emails[normKey(name)] = email;
      });
      if (names.length) return { names, source: "sheet", emails };
    }
  }
  Object.keys(categories).forEach(key => categories[key].adminNames.forEach(add));
  if (names.length) return { names, source: "sheet", emails };
  splitList(process.env.CONCERNS_STAFF || DEFAULT_STAFF.join(",")).forEach(add);
  return { names, source: "default", emails };
}

/* ---------- KPI ---------- */

/* A ticket can name several resolvers ("Ten, Sarah"). Every one of them is
   counted as a resolver, and the complexity points of the ticket are divided
   equally between them, so shared work is shared credit. */
function buildKpiLines(tickets, staffNames, filterFn) {
  const kpi = {};
  const blank = () => ({ resolved: 0, shared: 0, points: 0, onTime: 0, days: 0, counted: 0, levels: {} });
  // "ten" in the sheet is "Ten" of the staff list
  const canonical = {};
  staffNames.forEach(name => { const key = String(name).toLowerCase(); if (canonical[key] === undefined) canonical[key] = name; });
  const rowFor = (name) => {
    const label = canonical[String(name).toLowerCase()] || name;
    return kpi[label] || (kpi[label] = blank());
  };
  tickets.forEach(t => {
    if (t.status !== STATUS_RESOLVED || !t.resolvedBy) return;
    if (filterFn && !filterFn(t, t._resolvedAt)) return;
    const names = lib.resolverNames(t.resolvedBy);
    if (!names.length) return;
    const level = normalizeComplexity(t.complexity);
    const share = 1 / names.length;
    names.forEach(name => {
      const k = rowFor(name);
      k.resolved++;
      if (names.length > 1) k.shared++;
      k.levels[level] = (k.levels[level] || 0) + 1;
      k.points += (COMPLEXITY_POINTS[level] || 0) * share;
      if (t.onTime === true) k.onTime++;
      if (t.daysToResolve !== null) { k.days += t.daysToResolve; k.counted++; }
    });
  });

  const names = staffNames.slice();
  Object.keys(kpi).forEach(name => { if (names.indexOf(name) === -1) names.push(name); });
  return names.map(name => {
    const k = kpi[name] || blank();
    return [
      name,
      k.resolved,
      k.shared,
      k.levels.Low || 0,
      k.levels.Medium || 0,
      k.levels.High || 0,
      Math.round(k.points * 10) / 10,
      k.onTime,
      k.counted ? Math.round((k.days / k.counted) * 10) / 10 : ""
    ];
  });
}

/* ---------- dashboard ---------- */

function computeDashboard(resp, staffSheet, catSheet, responseSheetName) {
  const map = buildHeaderMap(resp.headers);
  const col = {};
  MANAGED_COLUMNS.forEach(name => { col[camel(name)] = map.byName[norm(name)] !== undefined ? map.byName[norm(name)] : -1; });
  // the form's own questions, found by their header (never by position)
  const formCols = lib.formColumns(resp.headers);
  const field = (values, key) => (formCols.base[key] >= 0 ? text(at(values, formCols.base[key])) : "");
  // the timestamp may arrive as a Sheets serial number, which must stay a number
  const rawField = (values, key) => (formCols.base[key] >= 0 ? at(values, formCols.base[key]) : "");
  const mailCols = emailCols(map);

  const categories = readCategories(catSheet);
  // "sheet" only when the tab really lists handlers (a wrong tab has none).
  const handlersSource = Object.keys(categories).some(key => categories[key].adminNames.length) ? "sheet" : "default";
  const staff = readStaff(staffSheet, categories);
  const handlersFor = (categoryText) => {
    const names = [];
    const add = (list) => list.forEach(name => { if (names.indexOf(name) === -1) names.push(name); });
    text(categoryText).split(",").forEach(part => {
      const category = text(part);
      if (!category) return;
      if (handlersSource === "sheet") {
        const entry = categories[normKey(category)];
        if (entry) add(entry.adminNames);
      } else {
        add(lib.defaultHandlers(category));
      }
    });
    return names.join(" / ");
  };

  const { y, m, d } = lib.nowInZone(TIMEZONE);
  const todayStart = new Date(Date.UTC(y, m - 1, d));

  const tickets = [];
  resp.rows.forEach(values => {
    const ticketId = text(at(values, col.ticketId));
    if (!ticketId) return; // rows without a ticket are not tickets yet
    let email = "";
    for (const index of mailCols) {
      const candidate = text(at(values, index));
      if (isEmail(candidate)) { email = candidate; break; }
    }
    const status = text(at(values, col.status)) || STATUS_PENDING;
    const targetDate = toDate(at(values, col.targetDate));
    const submitted = toDate(rawField(values, "timestamp"));
    const resolvedAt = toDate(at(values, col.resolvedAt));
    const concerns = field(values, "category");
    const form = lib.formAnswers(values, formCols);
    const endOfTarget = targetDate ? new Date(targetDate.getTime()) : null;
    if (endOfTarget) endOfTarget.setUTCHours(23, 59, 59, 999);
    const lastEmailSent = toDate(at(values, col.lastEmailSent));

    tickets.push({
      ticketId,
      status,
      submitted: fmtDateTime(submitted),
      student: field(values, "fullName"),
      email,
      phone: field(values, "phone"),
      program: field(values, "program"),
      batch: field(values, "batch"),
      concerns,
      description: form.description,
      subCategories: form.subCategories,
      answers: form.answers,
      attachments: urls(field(values, "upload")),
      processingTime: text(at(values, col.processingTime)),
      targetDate: targetDate ? fmtDate(targetDate) : (status === STATUS_NEEDS_INFO ? "Waiting for proof" : ""),
      overdue: status !== STATUS_RESOLVED && !!targetDate && targetDate.getTime() < todayStart.getTime(),
      handlers: handlersFor(concerns),
      message: text(at(values, col.messageToStudent)),
      studentReply: text(at(values, col.messageFromStudent)),
      statusUpdated: fmtDateTime(toDate(at(values, col.statusUpdated))),
      lastEmailSent: fmtDateTime(lastEmailSent),
      emailSent: !!lastEmailSent,
      complexity: text(at(values, col.complexity)),
      resolvedBy: text(at(values, col.resolvedBy)),
      resolvedAt: fmtDateTime(resolvedAt),
      additionalProof: urls(at(values, col.additionalProof)),
      proofReceived: fmtDateTime(toDate(at(values, col.proofReceived))),
      resolutionAttachment: text(at(values, col.resolutionAttachment)),
      staffAttachments: urls(at(values, col.staffAttachments)),
      duplicateCheck: text(at(values, col.duplicateCheck)),
      overdueNotified: fmtDateTime(toDate(at(values, col.overdueNotifiedAt))),
      onTime: status === STATUS_RESOLVED && endOfTarget && resolvedAt ? resolvedAt.getTime() <= endOfTarget.getTime() : null,
      daysToResolve: submitted && resolvedAt
        ? Math.max(0, Math.round(((resolvedAt.getTime() - submitted.getTime()) / 86400000) * 10) / 10)
        : null,
      // kept for the KPI maths only
      _submitted: submitted,
      _resolvedAt: resolvedAt,
      _targetDate: targetDate
    });
  });

  const summary = { total: tickets.length, pending: 0, needsInfo: 0, onProcess: 0, resolved: 0, overdue: 0, flagged: 0 };
  tickets.forEach(t => {
    if (t.duplicateCheck) summary.flagged++;
    if (t.status === STATUS_PENDING) summary.pending++;
    else if (t.status === STATUS_NEEDS_INFO) summary.needsInfo++;
    else if (t.status === STATUS_ON_PROCESS) summary.onProcess++;
    else if (t.status === STATUS_RESOLVED) summary.resolved++;
    if (t.overdue) summary.overdue++;
  });

  // Open tickets first (earliest target date), then resolved (newest first).
  tickets.sort((a, b) => {
    const aOpen = a.status !== STATUS_RESOLVED;
    const bOpen = b.status !== STATUS_RESOLVED;
    if (aOpen !== bOpen) return aOpen ? -1 : 1;
    if (aOpen) {
      const ta = a._targetDate ? a._targetDate.getTime() : null;
      const tb = b._targetDate ? b._targetDate.getTime() : null;
      if (ta !== null && tb !== null && ta !== tb) return ta - tb;
      if (ta !== null && tb === null) return -1;
      if (ta === null && tb !== null) return 1;
      return (a._submitted ? a._submitted.getTime() : 0) - (b._submitted ? b._submitted.getTime() : 0);
    }
    return (b._resolvedAt ? b._resolvedAt.getTime() : 0) - (a._resolvedAt ? a._resolvedAt.getTime() : 0);
  });

  const dayOfWeek = (todayStart.getUTCDay() + 6) % 7; // 0 = Monday
  const weekStart = new Date(Date.UTC(y, m - 1, d - dayOfWeek));
  const weekEnd = new Date(Date.UTC(weekStart.getUTCFullYear(), weekStart.getUTCMonth(), weekStart.getUTCDate() + 6, 23, 59, 59, 999));
  const monthStart = new Date(Date.UTC(y, m - 1, 1));
  const monthEnd = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999));
  const yearStart = new Date(Date.UTC(y, 0, 1));
  const yearEnd = new Date(Date.UTC(y, 11, 31, 23, 59, 59, 999));
  const inRange = (start, end) => (t, when) =>
    !!when && when.getTime() >= start.getTime() && when.getTime() <= end.getTime();

  const staffNames = staff.names;
  const kpi = {
    allTime: buildKpiLines(tickets, staffNames, null),
    week: buildKpiLines(tickets, staffNames, inRange(weekStart, weekEnd)),
    month: buildKpiLines(tickets, staffNames, inRange(monthStart, monthEnd)),
    year: buildKpiLines(tickets, staffNames, inRange(yearStart, yearEnd))
  };

  tickets.forEach(t => { delete t._submitted; delete t._resolvedAt; delete t._targetDate; });

  return {
    summary,
    staff: staffNames,
    tickets,
    kpi,
    periods: {
      week: `${fmtDate(weekStart)} to ${fmtDate(weekEnd)}`,
      month: `${y}-${pad(m)}`,
      year: String(y)
    },
    sheetUrl: `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit`,
    responseSheet: responseSheetName,
    handlersSource,
    staffSource: staff.source,
    staffEmails: Object.keys(staff.emails).length,
    fetchedAt: new Date().toISOString()
  };
}

/* ---------- the student form ---------- */

/* The form can only be shown inside the system when it answers without a
   Google sign-in (Google refuses to show its sign-in page inside a frame). */
async function checkForm(refresh) {
  const now = Date.now();
  if (!refresh && formState.data && now - formState.at < DISCOVER_MS) return formState.data;

  const data = { public: false, embedUrl: "", viewUrl: FORM_VIEW_URL };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(FORM_VIEW_URL + "?embedded=true", {
      redirect: "follow",
      signal: controller.signal,
      headers: { Accept: "text/html" }
    });
    const finalUrl = String(res.url || "");
    const signIn = /accounts\.google\.com/i.test(finalUrl) || res.status === 401 || res.status === 403;
    if (!signIn && res.ok && /\/forms\/d\//i.test(finalUrl)) {
      const embed = new URL(finalUrl);
      embed.searchParams.set("embedded", "true");
      data.public = true;
      data.embedUrl = embed.toString();
    }
  } catch (_) {
    /* keep the default: the form is not shown inside the system */
  } finally {
    clearTimeout(timer);
  }
  formState = { data, at: now };
  return data;
}

/* ---------- writing: tickets from new form answers ---------- */

/* The "Concern Categories" tab through the service account: the processing
   time and SLA of every category, and who is assigned to it when the tab
   lists handlers. Anything missing falls back to the built-in table. */
async function readCategoryInfo() {
  const info = { sla: {}, handlers: {} };
  try {
    const grid = await lib.readGrid("Concern Categories");
    const catCol = lib.findCol(grid.index, CATEGORY_HEADERS);
    if (catCol < 0) return info;
    const procCol = lib.findCol(grid.index, ["processing time", "processing"]);
    const slaCol = lib.findCol(grid.index, ["sla", "days", "target days"]);
    const adminCol = lib.findCol(grid.index, CATEGORY_ADMIN_HEADERS);
    grid.rows.forEach(row => {
      const category = text(at(row.cells, catCol));
      if (!category) return;
      const fallback = lib.SLA_RULES.find(r => r.test.test(category)) || lib.SLA_DEFAULT;
      const days = Number(text(at(row.cells, slaCol)));
      const processing = procCol >= 0 ? text(at(row.cells, procCol)) : "";
      info.sla[normKey(category)] = {
        processing: processing || fallback.processing,
        days: Number.isFinite(days) && days > 0 ? days : fallback.days
      };
      const names = adminCol >= 0 ? splitList(at(row.cells, adminCol)) : [];
      if (names.length) info.handlers[normKey(category)] = names;
    });
  } catch (_) {
    // the built-in table is used instead
  }
  return info;
}

/* The "Staff" tab through the service account: normKey(name) -> e-mail.
   Without addresses nobody can be notified about a new ticket. */
async function readStaffEmails() {
  const map = {};
  try {
    const grid = await lib.readGrid("Staff");
    const nameCol = lib.findCol(grid.index, STAFF_HEADERS);
    const emailCol = lib.findCol(grid.index, STAFF_EMAIL_HEADERS);
    if (nameCol < 0 || emailCol < 0) return map;
    grid.rows.forEach(row => {
      const name = text(at(row.cells, nameCol));
      const email = text(at(row.cells, emailCol));
      if (name && lib.isEmail(email)) map[normKey(name)] = email;
    });
  } catch (_) {
    // no staff notice without addresses
  }
  return map;
}

/* The id of a tab, for a link that opens it. "" when it cannot be resolved. */
async function tabGid(title) {
  try {
    const sheets = await google.sheetsMeta(SHEET_ID) || [];
    const found = sheets.find(s => s && (s.title === title || (s.properties && s.properties.title === title)));
    const id = found ? (found.sheetId !== undefined ? found.sheetId : found.properties && found.properties.sheetId) : undefined;
    return id === undefined || id === null ? "" : String(id);
  } catch (_) {
    return "";
  }
}

function sheetRowUrl(rowNumber, gid) {
  const anchor = gid ? `gid=${gid}&range=A${rowNumber}` : `range=A${rowNumber}`;
  return `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit#${anchor}`;
}

/* Who is told about a new ticket: the staff assigned to its concerns, when
   the sheet knows their address (an address written in the "Assigned admin"
   column is used as it is). */
function noticeRecipients(rows, staffEmails) {
  const out = [];
  rows.forEach(row => (row.handlers || []).forEach(name => {
    const email = lib.isEmail(name) ? name : staffEmails[normKey(name)];
    if (email && !out.some(p => p.email.toLowerCase() === email.toLowerCase())) out.push({ email, name: lib.isEmail(name) ? "" : name });
  }));
  return out;
}

/* Ticket IDs already used anywhere in the spreadsheet, so the numbering keeps
   going even when older answers live in another "Form Responses" tab. */
async function allTicketIds(title, grid) {
  const ids = [];
  const collect = (values) => {
    const col = lib.findCol(lib.headerIndex(values[0] || []), ["ticket id"]);
    if (col < 0) return;
    for (let r = 1; r < values.length; r++) {
      const id = text(at(values[r], col));
      if (id) ids.push(id);
    }
  };
  collect([grid.headers].concat(grid.rows.map(row => row.cells)));
  try {
    const sheets = await google.sheetsMeta(SHEET_ID);
    for (const sheet of sheets) {
      if (sheet.title === title || !/^form responses\b/i.test(sheet.title)) continue;
      collect(await google.sheetsRead(SHEET_ID, sheet.title));
    }
  } catch (_) { /* numbering falls back to the response tab */ }
  return ids;
}

/* The first run adopts the tickets that already exist, so the system never
   e-mails a ticket it did not create. */
async function isAdopted() {
  try {
    const meta = await store.get("concerns_meta", "state");
    return !!(meta && meta.adopted);
  } catch (_) {
    return false; // when in doubt, do not e-mail old tickets
  }
}

async function markAdopted() {
  const stamp = new Date().toISOString();
  try {
    const meta = await store.get("concerns_meta", "state");
    if (meta) await store.update("concerns_meta", "state", { adopted: true, adoptedAt: stamp });
    else await store.create("concerns_meta", { id: "state", adopted: true, adoptedAt: stamp });
  } catch (_) { /* the sheet itself records what was adopted */ }
}

/* A status that was changed in the sheet itself (not with the dashboard's
   buttons) still has to reach the student. "Last Notified Status" remembers
   the status the student was last told about: when it no longer matches the
   Status column, the notice for the new status is sent and the column is
   updated. Pending and unknown statuses are only recorded. */
async function syncSheetStatuses({ title, grid, baseUrl, info, result }) {
  const idx = grid.index;
  const startedAt = Date.now();
  let handled = 0;
  for (const row of grid.rows) {
    if (handled >= 10 || Date.now() - startedAt > 8000) break;
    const ticketId = text(lib.cellOf(row, idx, "Ticket ID"));
    if (!ticketId) continue;
    const status = text(lib.cellOf(row, idx, "Status")) || STATUS_PENDING;
    const notified = text(lib.cellOf(row, idx, "Last Notified Status"));
    if (!notified || notified === status) continue;
    handled++;

    const ticket = lib.ticketFromRow(row, grid);
    const concernRows = lib.categoryRows(ticket.concerns, info, ticket.subCategories);
    let mail = null;
    let attachments = [];
    if (status === STATUS_ON_PROCESS) {
      mail = await mailer.onProcessMail({ ...ticket, concernRows }, ticket.message);
    } else if (status === STATUS_NEEDS_INFO) {
      const url = lib.uploadUrl(baseUrl, ticketId);
      if (!url) continue; // upload links cannot be made yet: tried again later
      mail = await mailer.needsMoreMail({ ...ticket, concernRows }, url);
    } else if (status === STATUS_RESOLVED) {
      const picked = await mailForStatus({ ...ticket, concernRows }, baseUrl);
      if (!picked.error) { mail = picked.mail; attachments = picked.attachments; }
    }
    if (mail) {
      if (!ticket.email) {
        result.errors.push({ ticketId, error: "The ticket has no student e-mail address." });
        continue;
      }
      const sent = await mailer.sendMail({ to: ticket.email, toName: ticket.student, ...mail, attachments });
      if (!sent.ok) {
        const failure = { ticketId, error: sent.error };
        if (sent.code) failure.code = sent.code;
        result.errors.push(failure);
        continue; // not recorded: tried again on the next run
      }
      result.statusNotified.push(ticketId);
      await logAudit(null, "concern_status_notified", ticketId, `${ticket.student || ticket.email} -> ${status} (status changed in the sheet)`);
    }
    const updates = { "Last Notified Status": status };
    if (mail) updates["Last Email Sent"] = fmtStamp(lib.nowWall());
    try { await lib.writeCells(title, idx, row.rowNumber, updates); }
    catch (e) { result.errors.push({ ticketId, error: `Status notice: ${describe(e)}` }); }
    lib.setCell(row, idx, "Last Notified Status", status);
  }
}

/* Turns new form answers into tickets and sends the "we received your
   concern" e-mail. One instance at a time (lease), so nothing is duplicated. */
async function processSheet({ title, baseUrl }) {
  if (!google.isConfigured()) return { skipped: "not_configured" };
  const lease = await lock.acquire("concerns-process", PROCESS_LEASE_MS);
  if (!lease.ok) return { skipped: "busy" };

  const result = { created: [], notified: [], staffNotified: [], statusNotified: [], flagged: [], suppressed: [], errors: [] };
  try {
    const grid = await lib.readGrid(title);
    await lib.ensureColumns(title, grid, MANAGED_COLUMNS);
    const idx = grid.index;
    const apply = (row, updates) => {
      Object.keys(updates).forEach(name => lib.setCell(row, idx, name, updates[name]));
    };

    // First run only: tickets that already exist are adopted as they are.
    if (!(await isAdopted())) {
      const entries = [];
      grid.rows.forEach(row => {
        if (!text(lib.cellOf(row, idx, "Ticket ID"))) return;
        if (text(lib.cellOf(row, idx, "Last Notified Status"))) return;
        entries.push({ rowNumber: row.rowNumber, status: text(lib.cellOf(row, idx, "Status")) || STATUS_PENDING });
      });
      if (entries.length) {
        await lib.writeMany(title, idx, entries.map(e => ({ rowNumber: e.rowNumber, updates: { "Last Notified Status": e.status } })));
        entries.forEach(e => {
          const row = grid.rows.find(r => r.rowNumber === e.rowNumber);
          if (row) apply(row, { "Last Notified Status": e.status });
        });
      }
      await markAdopted();
    }

    // New answers -> tickets
    const ids = await allTicketIds(title, grid);
    const info = await readCategoryInfo();
    const createdRows = [];
    const now = lib.nowWall();
    // Every ticket that already exists, so that a concern sent again by the
    // same e-mail address (or a flood of them) is noticed.
    const known = [];
    grid.rows.forEach(row => {
      if (!text(lib.cellOf(row, idx, "Ticket ID"))) return;
      const t = lib.ticketFromRow(row, grid);
      known.push({ ticketId: t.ticketId, email: t.email, status: t.status, key: lib.concernKey(t), when: t.submittedAt });
    });
    for (const row of grid.rows) {
      if (result.created.length >= 25) break;
      if (text(lib.cellOf(row, idx, "Ticket ID"))) continue;
      const submitted = toDate(lib.pick(row, idx, FORM_FIELDS.timestamp));
      const email = lib.studentEmail(row, grid);
      const student = text(lib.pick(row, idx, FORM_FIELDS.fullName));
      if (!submitted || (!email && !student)) continue; // an empty row
      const concerns = text(lib.pick(row, idx, FORM_FIELDS.category));
      const sla = lib.slaFor(concerns, info.sla);
      const ticketId = lib.nextTicketId(ids, submitted.getUTCFullYear());
      ids.push(ticketId);
      const draft = lib.ticketFromRow(row, grid);
      const flag = lib.duplicateCheck({ ...draft, email, submittedAt: submitted }, known);
      const updates = {
        "Ticket ID": ticketId,
        "Status": STATUS_PENDING,
        "Processing Time": sla.processing,
        "Target Date": fmtDate(lib.addBusinessDays(submitted, sla.days)),
        "Status Updated": fmtStamp(now)
      };
      if (flag) updates[DUPLICATE_CHECK] = flag;
      await lib.writeCells(title, idx, row.rowNumber, updates);
      apply(row, updates);
      result.created.push(ticketId);
      createdRows.push({ row, ticketId, flag });
      known.push({ ticketId, email, status: STATUS_PENDING, key: lib.concernKey(draft), when: submitted });
      if (flag) {
        result.flagged.push({ ticketId, flag });
        await logAudit(null, lib.isSpamFlag(flag) ? "concern_spam_flagged" : "concern_duplicate_flagged", ticketId, `${email || student}: ${flag}`);
      }
      await logAudit(null, "concern_ticket_created", ticketId, `New concern from ${email || student}`);
    }

    // Tickets that are still waiting for their first e-mail
    for (const row of grid.rows) {
      const ticketId = text(lib.cellOf(row, idx, "Ticket ID"));
      if (!ticketId || text(lib.cellOf(row, idx, "Last Notified Status"))) continue;
      const ticket = lib.ticketFromRow(row, grid);
      if (lib.isSpamFlag(ticket.duplicateCheck)) {
        // A flood gets no receipt (it would only be more noise from this
        // address). The ticket stays on the dashboard, flagged, and is
        // recorded as handled so that it is not tried again.
        const updates = { "Last Notified Status": STATUS_PENDING };
        await lib.writeCells(title, idx, row.rowNumber, updates);
        apply(row, updates);
        result.suppressed.push(ticketId);
        continue;
      }
      if (!ticket.email) {
        result.errors.push({ ticketId, error: "The ticket has no student e-mail address." });
        continue;
      }
      const concernRows = lib.categoryRows(ticket.concerns, info, ticket.subCategories);
      const sent = await mailer.sendMail({ to: ticket.email, toName: ticket.student, ...(await mailer.acknowledgmentMail({ ...ticket, concernRows })) });
      if (!sent.ok) {
        const failure = { ticketId, error: sent.error };
        if (sent.code) failure.code = sent.code;
        result.errors.push(failure);
        continue;
      }
      // "Pending" is recorded, not the status the sheet may already show: the
      // notice for that status follows right after (syncSheetStatuses).
      const updates = { "Last Email Sent": fmtStamp(lib.nowWall()), "Last Notified Status": STATUS_PENDING };
      await lib.writeCells(title, idx, row.rowNumber, updates);
      apply(row, updates);
      result.notified.push(ticketId);
      await logAudit(null, "concern_email_sent", ticketId, "Acknowledgment e-mail sent");
    }

    // A status that was typed into the sheet reaches the student too.
    await syncSheetStatuses({ title, grid, baseUrl, info, result });

    // The staff assigned to a new ticket are told about it, when the sheet
    // knows their e-mail address.
    if (createdRows.length) {
      const staffEmails = await readStaffEmails();
      const gid = Object.keys(staffEmails).length ? await tabGid(title) : "";
      for (const item of createdRows) {
        if (item.flag) continue; // a repeated or suspected spam concern: the dashboard shows it
        const ticket = lib.ticketFromRow(item.row, grid);
        const rows = lib.categoryRows(ticket.concerns, info, ticket.subCategories);
        for (const person of noticeRecipients(rows, staffEmails).slice(0, 10)) {
          const mail = await mailer.newTicketMail({ ...ticket, concernRows: rows }, sheetRowUrl(item.row.rowNumber, gid));
          const sent = await mailer.sendMail({ to: person.email, toName: person.name, ...mail });
          if (!sent.ok) {
            const failure = { ticketId: item.ticketId, error: `Staff notice: ${sent.error}` };
            if (sent.code) failure.code = sent.code;
            result.errors.push(failure);
            break; // one failed address is enough to report for this ticket
          }
          result.staffNotified.push(person.email);
          await logAudit(null, "concern_email_sent", item.ticketId, `New ticket notice sent to ${person.email}`);
        }
      }
    }
  } finally {
    await lease.release();
  }
  return result;
}

/* ---------- staff actions ---------- */

function guessMime(url) {
  const m = /\.([A-Za-z0-9]+)(?:[?#]|$)/.exec(String(url || ""));
  const ext = m ? m[1].toLowerCase() : "";
  const types = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", pdf: "application/pdf" };
  return types[ext] || "";
}

/* The notice for the ticket's current status (used by "resend" and when a
   status was changed in the sheet itself) */
async function mailForStatus(ticket, baseUrl) {
  if (ticket.status === STATUS_NEEDS_INFO) {
    const url = lib.uploadUrl(baseUrl, ticket.ticketId);
    if (!url) return { error: "Upload links are not configured (set CONCERNS_LINK_SECRET)." };
    return { mail: await mailer.needsMoreMail(ticket, url), attachments: [] };
  }
  if (ticket.status === STATUS_RESOLVED) {
    const attachments = [];
    const files = [];
    let picture = true;
    const fileId = lib.driveFileId(ticket.resolutionAttachment);
    if (fileId) {
      try {
        const content = await google.driveDownload(fileId);
        const mimeType = guessMime(ticket.resolutionAttachment) || "application/octet-stream";
        picture = /^image\//.test(mimeType);
        // a big file is shared as a link: an e-mail cannot carry it
        if (content.length <= mailer.MAX_ATTACHMENT_BYTES) attachments.push({ name: `${ticket.ticketId}-resolved`, mimeType, content });
        else files.push(ticket.resolutionAttachment);
      } catch (_) { /* send without the file */ }
    }
    return { mail: await mailer.resolvedMail(ticket, attachments.length > 0, undefined, { picture, files }), attachments };
  }
  if (ticket.status === STATUS_ON_PROCESS) {
    return { mail: await mailer.onProcessMail(ticket, ticket.message), attachments: [] };
  }
  return { mail: await mailer.pendingMail(ticket, ticket.message), attachments: [] };
}

/* ---------- files on a ticket: upload, replace, remove ---------- */

/* The columns of a row that hold files: the form's own upload columns and the
   columns this system manages. */
function attachmentColumns(grid) {
  const cols = [];
  grid.headers.forEach((header, i) => {
    const k = norm(header);
    if (!k) return;
    if (k === norm("Additional Proof") || k === norm(RESOLUTION_ATTACHMENT) || k === norm(STAFF_ATTACHMENTS) || k.indexOf("upload") === 0) cols.push(i);
  });
  return cols;
}

/* Two links are the same file when they are the same text or the same Drive file */
const sameFile = (a, b) => a === b || (!!lib.driveFileId(a) && lib.driveFileId(a) === lib.driveFileId(b));

/* Where a file of the ticket is written: the column and the links it holds */
function findAttachment(grid, row, url) {
  for (const col of attachmentColumns(grid)) {
    const value = text(at(row.cells, col));
    if (!value) continue;
    const tokens = value.split(/[\s,]+/).filter(Boolean);
    if (tokens.some(token => sameFile(token, url))) return { col, tokens };
  }
  return null;
}

const MAX_STAFF_ATTACHMENTS = 20;

async function trashFile(url) {
  const fileId = lib.driveFileId(url);
  if (!fileId) return { driveDeleted: false, driveError: "" };
  try {
    await google.driveTrash(fileId);
    return { driveDeleted: true, driveError: "" };
  } catch (e) {
    return { driveDeleted: false, driveError: describe(e) };
  }
}

async function handleAttachment(res, user, { action, body, ticketId, ticket, row, grid, title }) {
  const idx = grid.index;

  if (action === "attach_remove") {
    const url = text(body.url).slice(0, 500);
    const found = findAttachment(grid, row, url);
    if (!found) return json(res, 404, { error: "That file is no longer on this ticket." });
    const value = found.tokens.filter(token => !sameFile(token, url)).join("\n");
    try { await lib.writeCells(title, idx, row.rowNumber, { [grid.headers[found.col]]: value }); }
    catch (e) { return json(res, 502, { error: "The ticket could not be updated", detail: describe(e) }); }
    const trashed = await trashFile(url);
    await logAudit(user, "concern_attachment_removed", ticketId, url);
    resultCache = { data: null, at: 0 };
    return json(res, 200, { ok: true, removed: true, ...trashed });
  }

  if (action === "attach_start") {
    const meta = lib.checkUploadMeta({ name: body.name, type: body.type, size: body.size });
    if (meta instanceof Error) return json(res, 400, { error: meta.message });
    const slot = text(body.slot) || "staff";
    if (["staff", "proof", "resolution"].indexOf(slot) === -1) return json(res, 400, { error: "Choose where the file goes." });
    if (!body.pending && !text(body.replaceUrl) && slot !== "resolution") {
      const name = slot === "proof" ? "Additional Proof" : STAFF_ATTACHMENTS;
      const col = idx[norm(name)];
      const count = col === undefined ? 0 : text(at(row.cells, col)).split(/\s+/).filter(u => /^https?:\/\//i.test(u)).length;
      if (count >= MAX_STAFF_ATTACHMENTS) return json(res, 429, { error: "This ticket already has many files. Remove one first." });
    }
    try {
      const uploadUri = await google.driveUploadStart({
        folderId: DRIVE_FOLDER_ID,
        name: `${ticketId}-staff-${Date.now()}-${meta.name}`,
        mimeType: meta.mimeType,
        size: meta.size
      });
      return json(res, 200, { ok: true, uploadUri, chunkSize: lib.UPLOAD_CHUNK_BYTES });
    } catch (e) {
      return json(res, 502, { error: "The file could not be uploaded", detail: describe(e) });
    }
  }

  // attach_chunk
  const part = lib.parseChunk(body.data, body.start, body.total);
  if (part instanceof Error) return json(res, 400, { error: part.message });
  let uploaded;
  try {
    uploaded = await google.driveUploadChunk({ uri: body.uploadUri, content: part.content, start: part.start, total: part.total });
  } catch (e) {
    return json(res, 502, { error: "The file could not be uploaded", detail: describe(e) });
  }
  if (!uploaded.done) return json(res, 200, { ok: true, done: false, received: part.start + part.content.length });
  await google.driveMakePublic(uploaded.file.id).catch(() => {});
  const url = uploaded.file.url;
  const fileToken = lib.signFileToken(ticketId, uploaded.file.id);

  // The Resolve form keeps the file for the "Resolved" e-mail: the sheet is
  // written when the ticket is resolved, not now.
  if (body.pending) return json(res, 200, { ok: true, done: true, file: uploaded.file, fileToken });

  const replaceUrl = text(body.replaceUrl).slice(0, 500);
  const slot = text(body.slot) || "staff";
  const found = replaceUrl ? findAttachment(grid, row, replaceUrl) : null;
  if (replaceUrl && !found) return json(res, 404, { error: "That file is no longer on this ticket." });
  let col;
  let value;
  if (found) {
    col = found.col;
    value = found.tokens.map(token => (sameFile(token, replaceUrl) ? url : token)).join("\n");
  } else {
    const name = slot === "proof" ? "Additional Proof" : slot === "resolution" ? RESOLUTION_ATTACHMENT : STAFF_ATTACHMENTS;
    col = idx[norm(name)];
    if (col === undefined) return json(res, 500, { error: "The file column is missing from the sheet." });
    const current = text(at(row.cells, col));
    value = slot === "resolution" ? url : [current, url].filter(Boolean).join("\n");
  }
  try { await lib.writeCells(title, idx, row.rowNumber, { [grid.headers[col]]: value }); }
  catch (e) { return json(res, 502, { error: "The ticket could not be updated", detail: describe(e) }); }
  const trashed = found ? await trashFile(replaceUrl) : { driveDeleted: false, driveError: "" };
  await logAudit(user, found ? "concern_attachment_replaced" : "concern_attachment_added", ticketId, url);
  resultCache = { data: null, at: 0 };
  return json(res, 200, { ok: true, done: true, file: uploaded.file, fileToken, replaced: !!found, ...trashed });
}

async function handleAction(req, res, user) {
  let body;
  try { body = await readJson(req, 6 * 1024 * 1024); }
  catch (e) { return json(res, e.status || 400, { error: e.message }); }

  const action = text(body.action);
  if (!google.isConfigured()) {
    return json(res, 503, {
      error: "Status updates are not connected",
      detail: "Add the Google service account (README: Student Concerns setup) to enable Resolve and e-mail."
    });
  }
  const baseUrl = lib.publicUrl(req);

  let title;
  try { title = await resolveWritableTab(); }
  catch (e) { return json(res, 502, { error: "Could not find the response tab", detail: describe(e) }); }

  if (action === "process") {
    let result;
    try { result = await processSheet({ title, baseUrl }); }
    catch (e) { return json(res, 502, { error: "Could not process new answers", detail: String(e && e.message || e) }); }
    resultCache = { data: null, at: 0 };
    return json(res, 200, { ok: true, result });
  }

  const ticketId = text(body.ticketId);
  let grid;
  try {
    grid = await lib.readGrid(title);
    await lib.ensureColumns(title, grid, MANAGED_COLUMNS);
  } catch (e) {
    return json(res, 502, { error: "Could not read the Google Sheet", detail: String(e && e.message || e) });
  }
  const row = lib.findTicketRow(grid, ticketId);
  if (!row) return json(res, 404, { error: "Ticket not found" });
  const ticket = lib.ticketFromRow(row, grid);
  const concernRows = lib.categoryRows(ticket.concerns, await readCategoryInfo(), ticket.subCategories);
  const idx = grid.index;
  const stamp = fmtStamp(lib.nowWall());

  let updates = {};
  let mail = null;
  let attachments = [];

  if (action === "attach_start" || action === "attach_chunk" || action === "attach_remove") {
    return handleAttachment(res, user, { action, body, ticketId, ticket, row, grid, title });
  }

  if (action === "on_process") {
    if (ticket.status === STATUS_RESOLVED) return json(res, 409, { error: "This ticket is already resolved." });
    // The button says "Mark On-Process and send e-mail": a ticket that is
    // already On-Process (for example because the status was typed into the
    // sheet) still gets the e-mail the staff asked for.
    const message = text(body.message).slice(0, 2000);
    updates = { "Status": STATUS_ON_PROCESS, "Status Updated": stamp };
    if (message) updates["Message to Student"] = message;
    mail = await mailer.onProcessMail({ ...ticket, concernRows }, message);
  } else if (action === "needs_more") {
    if (ticket.status === STATUS_RESOLVED) return json(res, 409, { error: "This ticket is already resolved." });
    const message = text(body.message).slice(0, 2000);
    if (!message) return json(res, 400, { error: "Write what the student needs to send." });
    const url = lib.uploadUrl(baseUrl, ticketId);
    if (!url) return json(res, 503, { error: "Upload links are not configured", detail: "Set CONCERNS_LINK_SECRET or the Google service account key." });
    updates = { "Status": STATUS_NEEDS_INFO, "Message to Student": message, "Status Updated": stamp };
    // the countdown stops while the student is asked for more proof
    if (!text(lib.cellOf(row, idx, SLA_PAUSED))) updates[SLA_PAUSED] = stamp;
    mail = await mailer.needsMoreMail({ ...ticket, message, concernRows }, url);
  } else if (action === "resolve") {
    if (ticket.status === STATUS_RESOLVED) return json(res, 409, { error: "This ticket is already resolved." });
    // Several people can share the resolution: "Ten, Sarah"
    const names = lib.resolverNames(body.resolvedBy).slice(0, 10).map(name => name.slice(0, 80));
    if (!names.length) return json(res, 400, { error: "Choose who resolved this ticket." });
    const resolvedBy = names.join(", ");
    const complexity = normalizeComplexity(body.complexity);
    const message = text(body.message).slice(0, 2000);
    const file = lib.parseUpload(body.attachment);
    if (file instanceof Error) return json(res, 400, { error: file.message });
    let attachmentUrl = "";
    if (file) {
      try {
        const uploaded = await google.driveUpload({
          folderId: DRIVE_FOLDER_ID,
          name: `${ticketId}-resolved-${Date.now()}-${file.name}`,
          mimeType: file.mimeType,
          content: file.content
        });
        await google.driveMakePublic(uploaded.id).catch(() => {});
        attachmentUrl = uploaded.url;
        attachments = [{ name: file.name, mimeType: file.mimeType, content: file.content }];
      } catch (e) {
        return json(res, 502, { error: "The file could not be uploaded", detail: String(e && e.message || e) });
      }
    } else if (text(body.attachmentUrl)) {
      // A file that was uploaded in parts just before: confirmed by its token.
      attachmentUrl = text(body.attachmentUrl).slice(0, 300);
      const fileId = lib.driveFileId(attachmentUrl);
      if (!fileId || !lib.verifyFileToken(ticketId, fileId, text(body.fileToken))) {
        return json(res, 400, { error: "The uploaded file could not be confirmed. Please upload it again." });
      }
    }
    updates = {
      "Status": STATUS_RESOLVED,
      "Resolved By": resolvedBy,
      "Resolved At": stamp,
      "Complexity": complexity,
      "Status Updated": stamp
    };
    if (message) updates["Message to Student"] = message;
    if (attachmentUrl) updates[RESOLUTION_ATTACHMENT] = attachmentUrl;
    mail = await mailer.resolvedMail({ ...ticket, message, resolvedBy, complexity, concernRows }, attachments.length > 0, undefined, {
      picture: file ? /^image\//.test(file.mimeType) : true,
      files: !file && attachmentUrl ? [attachmentUrl] : []
    });
  } else if (action === "resend") {
    const picked = await mailForStatus({ ...ticket, concernRows }, baseUrl);
    if (picked.error) return json(res, 503, { error: picked.error });
    mail = picked.mail;
    attachments = picked.attachments;
  } else {
    return json(res, 400, { error: "Unknown action" });
  }

  try { await lib.writeCells(title, idx, row.rowNumber, updates); }
  catch (e) { return json(res, 502, { error: "Could not update the Google Sheet", detail: String(e && e.message || e) }); }

  let email = { sent: false, skipped: true };
  if (mail) {
    if (!ticket.email) {
      email = { sent: false, error: "The ticket has no student e-mail address." };
    } else {
      const sent = await mailer.sendMail({ to: ticket.email, toName: ticket.student, ...mail, attachments });
      if (sent.ok) {
        email = { sent: true, id: sent.id };
        const status = updates["Status"] || ticket.status;
        await lib.writeCells(title, idx, row.rowNumber, { "Last Email Sent": fmtStamp(lib.nowWall()), "Last Notified Status": status })
          .catch(() => { /* the notice went out; the stamp is cosmetic */ });
      } else {
        email = { sent: false, error: sent.error };
        if (sent.code) email.code = sent.code;
      }
    }
  }

  resultCache = { data: null, at: 0 };
  const newStatus = updates["Status"] || ticket.status;
  await logAudit(user, "concern_" + action, ticketId, `${ticket.student || ticket.email} -> ${newStatus}${email.sent ? " (e-mail sent)" : email.error ? " (e-mail failed: " + email.error + ")" : ""}`);
  return json(res, 200, { ok: true, ticketId, status: newStatus, email });
}

/* ---------- overdue: the staff are warned once per concern ---------- */

/* A concern is overdue when its target date has passed and it is still open
   (the same rule the dashboard shows). Every ticket is reported once: the
   stamp in "Overdue Notified At" remembers it. One instance at a time (lease),
   so the cron and an open dashboard never warn twice. */
async function processOverdue(opts = {}) {
  if (!google.isConfigured()) return { skipped: "not_configured" };
  const lease = await lock.acquire("concerns-overdue", PROCESS_LEASE_MS);
  if (!lease.ok) return { skipped: "busy" };

  const result = { notified: [], errors: [] };
  try {
    const title = opts.title || await resolveWritableTab();
    const grid = await lib.readGrid(title);
    await lib.ensureColumns(title, grid, MANAGED_COLUMNS);
    const idx = grid.index;
    const { y, m, d } = lib.nowInZone(TIMEZONE);
    const todayStart = new Date(Date.UTC(y, m - 1, d));
    const due = [];
    grid.rows.forEach(row => {
      const ticketId = text(lib.cellOf(row, idx, "Ticket ID"));
      if (!ticketId) return;
      if (text(lib.cellOf(row, idx, "Status")) === STATUS_RESOLVED) return;
      if (lib.isSpamFlag(text(lib.cellOf(row, idx, DUPLICATE_CHECK)))) return; // a flood is not worth a warning
      const target = toDate(lib.cellOf(row, idx, "Target Date"));
      if (!target || target.getTime() >= todayStart.getTime()) return;
      if (text(lib.cellOf(row, idx, OVERDUE_NOTIFIED))) return;
      due.push({ row, ticketId, target });
    });
    if (!due.length) return result;

    const info = await readCategoryInfo();
    const staffEmails = await readStaffEmails();
    const office = mailer.staffEmail();
    const deadline = Date.now() + (Number(opts.budgetMs) > 0 ? Number(opts.budgetMs) : 30000);
    for (const item of due) {
      // a run never takes long: what is left is reported by the next one
      if (result.notified.length + result.errors.length >= 10 || Date.now() > deadline) break;
      const ticket = lib.ticketFromRow(item.row, grid);
      const rows = lib.categoryRows(ticket.concerns, info, ticket.subCategories);
      const days = Math.max(1, Math.round((todayStart.getTime() - item.target.getTime()) / 86400000));
      const handlers = [];
      rows.forEach(r => (r.handlers || []).forEach(name => { if (handlers.indexOf(name) === -1) handlers.push(name); }));
      // the office always, the handlers of the concern when the Staff tab knows their address
      const to = [office].concat(noticeRecipients(rows, staffEmails).map(person => person.email))
        .filter(email => isEmail(email))
        .filter((email, n, list) => list.findIndex(e => e.toLowerCase() === email.toLowerCase()) === n);
      const mail = mailer.overdueMail({ ...ticket, concernRows: rows }, { targetDate: fmtDate(item.target), daysOverdue: days, handlers });
      const sent = await mailer.sendMail({ to: to.join(", "), ...mail });
      if (!sent.ok) {
        const failure = { ticketId: item.ticketId, error: sent.error };
        if (sent.code) failure.code = sent.code;
        result.errors.push(failure);
        continue; // no stamp: the next run tries again
      }
      const stamp = fmtStamp(lib.nowWall());
      await lib.writeCells(title, idx, item.row.rowNumber, { [OVERDUE_NOTIFIED]: stamp });
      lib.setCell(item.row, idx, OVERDUE_NOTIFIED, stamp);
      result.notified.push(item.ticketId);
      await logAudit(null, "concern_overdue_notified", item.ticketId, `Overdue notice sent to ${to.join(", ")}`);
    }
  } finally {
    await lease.release();
  }
  return result;
}

/* ---------- access ---------- */

/* Same rule as the menu: super admins, or an admin whose permissions include
   "studentconcerns" (no permission list = every module). */
async function canView(user) {
  const email = String(user.email || "").toLowerCase();
  if (SUPER_ADMINS.includes(email)) return true;
  const admin = await store.find("admins", a => String(a.email || "").toLowerCase() === email);
  if (!admin) return false;
  const perms = admin.permissions;
  if (!Array.isArray(perms) || perms.length === 0 || perms.includes("*")) return true;
  return perms.includes("studentconcerns");
}

function describe(err) {
  const code = err && err.code;
  // "not found" / "not accessible" carry the account and the spreadsheet they mean
  if ((code === "sheet_not_accessible" || code === "sheet_not_found") && err.message) return err.message;
  if (code === "sheet_not_shared") {
    return "The Google Sheet could not be read. Share it as \"Anyone with the link can view\" (or check CONCERNS_SHEET_ID).";
  }
  if (code === "sheet_not_accessible") {
    return "The Google Sheet could not be read by the service account. Share the sheet with the service account as Editor (or check CONCERNS_SHEET_ID).";
  }
  if (code === "sheet_not_found") {
    return "The Google Sheet was not found (check CONCERNS_SHEET_ID).";
  }
  if (code === "no_response_sheet") {
    return "No \"Form Responses\" tab with a Concern Category column was found in the sheet.";
  }
  if (code === "timeout") return "Google Sheets did not answer in time.";
  if (code === "network") return "Could not reach Google Sheets.";
  return String(err && err.message ? err.message : err);
}

/* ---------- assembling the dashboard ---------- */

async function buildDashboard(refresh, req) {
  let response = await loadResponseTable(refresh);

  // New form answers become tickets and get their first e-mail.
  let processing = { skipped: "not_configured" };
  if (google.isConfigured() && (refresh || Date.now() - lastProcessAt > PROCESS_COOLDOWN_MS)) {
    lastProcessAt = Date.now();
    try {
      processing = await processSheet({ title: await tabTitle(response), baseUrl: lib.publicUrl(req) });
    } catch (e) {
      processing = { error: String(e && e.message ? e.message : e) };
    }
    const changed = (processing.created && processing.created.length) || (processing.notified && processing.notified.length)
      || (processing.statusNotified && processing.statusNotified.length);
    if (changed) {
      const again = await fetchTab(response.target).catch(() => null);
      if (isResponseTable(again)) response = { ...response, table: again };
    }
  }

  // A concern that passed its target date is reported to the staff once.
  if (google.isConfigured() && Date.now() - lastOverdueAt > OVERDUE_COOLDOWN_MS) {
    lastOverdueAt = Date.now();
    try {
      const overdue = await processOverdue({ title: await tabTitle(response), budgetMs: OVERDUE_BUDGET_MS });
      if (overdue.notified && overdue.notified.length) {
        const again = await fetchTab(response.target).catch(() => null);
        if (isResponseTable(again)) response = { ...response, table: again };
      }
    } catch (e) {
      // the dashboard must still load when the check itself failed
      console.warn("[concerns] overdue check failed:", String(e && e.message ? e.message : e));
    }
  }

  const [staffTable, catTable, form] = await Promise.all([
    fetchTab({ sheet: "Staff" }).catch(() => null),
    fetchTab({ sheet: "Concern Categories" }).catch(() => null),
    checkForm(refresh)
  ]);
  const data = computeDashboard(
    tableToSheet(response.table, RESPONSE_HEADERS),
    staffTable ? tableToSheet(staffTable, STAFF_HEADERS) : null,
    catTable ? tableToSheet(catTable, CATEGORY_HEADERS) : null,
    response.name
  );
  data.form = form;
  data.sheetPreviewUrl = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/preview`;
  data.config = {
    actions: google.isConfigured(),
    email: google.gmailMode() !== "none",
    emailMode: google.gmailMode(),
    sender: google.senderEmail()
  };
  data.processing = processing;
  return data;
}

/* ---------- route ---------- */

/* The Hobby plan counts every non-underscore file in api/ as a function, so the
   three sub-routes of this module live beside it as _concerns-*.js instead of
   being functions of their own. vercel.json sends all four paths here and this
   table picks the handler; each one keeps its own access rule. */

const SUB_ROUTES = {
  "/api/concerns/cron": "./_concerns-cron",
  "/api/concerns/upload": "./_concerns-upload",
  "/api/concerns/templates": "./_concerns-templates",
  "/api/concerns/templates/preview": "./_concerns-templates"
};

function subRouteFor(req) {
  let pathname;
  try { pathname = new URL(req.url || "/api/concerns", "http://localhost").pathname; }
  catch (_) { return null; }
  const module = SUB_ROUTES[pathname.replace(/\/+$/, "")];
  return module ? require(module) : null;
}

module.exports = async (req, res) => {
  const subRoute = subRouteFor(req);
  if (subRoute) return subRoute(req, res);

  if (req.method === "OPTIONS") return preflight(res, "GET, POST, OPTIONS");

  const check = await requireSession(req);
  if (!check.ok) return json(res, check.status, { error: check.error, detail: check.detail });

  let allowed;
  try { allowed = await canView(check.user); }
  catch (e) { return json(res, 503, { error: "Storage unavailable", detail: String(e && e.message || e) }); }
  if (!allowed) return json(res, 403, { error: "You do not have access to Student Concerns" });

  if (req.method === "POST") return handleAction(req, res, check.user);
  if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" });

  let refresh = false;
  try { refresh = new URL(req.url || "/api/concerns", "http://localhost").searchParams.get("refresh") === "1"; }
  catch (_) { /* keep the default */ }

  if (!refresh && resultCache.data && Date.now() - resultCache.at < CACHE_MS) {
    res.setHeader("Cache-Control", "no-store");
    return json(res, 200, { ok: true, cached: true, data: resultCache.data });
  }

  try {
    const data = await buildDashboard(refresh, req);
    resultCache = { data, at: Date.now() };
    res.setHeader("Cache-Control", "no-store");
    return json(res, 200, { ok: true, cached: false, data });
  } catch (e) {
    return json(res, 502, { error: "Could not read the Google Sheet", detail: describe(e) });
  }
};

/* Used by the daily cron (api/concerns-cron.js) and the student upload link */
module.exports.resolveWritableTab = resolveWritableTab;
module.exports.canView = canView; // same rule as the menu, also used by /api/concerns/templates
module.exports.processNewTickets = async (req) => {
  if (!google.isConfigured()) return { skipped: "not_configured" };
  const title = await resolveWritableTab();
  return processSheet({ title, baseUrl: lib.publicUrl(req) });
};
module.exports.processOverdue = processOverdue; // also used by the daily cron

/* Google can be slow on a cold start; keep the function alive a little longer.
   The daily cron, now part of this function, asked for 60 seconds on its own. */
module.exports.config = { maxDuration: 60 };
