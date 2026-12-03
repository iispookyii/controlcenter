/* ==========================================================================
   CONTROL CENTER — Student Concerns (read-only view of the Google Sheet)
   GET /api/concerns            -> dashboard data (cached for 30 seconds)
   GET /api/concerns?refresh=1  -> bypass the cache

   All ticket logic (ticket IDs, e-mails, status updates, "Resolve") stays in
   the Google Apps Script bound to the sheet. This endpoint only READS the
   sheet, so nothing here can change a ticket.

   The sheet must be shared as "Anyone with the link can view" so the server
   can read it without a Google sign-in.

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

const store = require("./store");
const { json, preflight, requireSession, SUPER_ADMINS } = require("./_lib");

const SHEET_ID = process.env.CONCERNS_SHEET_ID || "1yMDupmNXt94IUvJ6NpC2YFSZVEbs0roVvXqcna7QM7M";
const GVIZ_BASE = String(process.env.CONCERNS_GVIZ_BASE || "https://docs.google.com/spreadsheets/d").replace(/\/+$/, "");
const TIMEZONE = process.env.CONCERNS_TIMEZONE || "Asia/Manila";
const RESPONSE_SHEET = String(process.env.CONCERNS_RESPONSE_SHEET || "").trim();
const RESPONSE_GID = process.env.CONCERNS_RESPONSE_GID === undefined
  ? "1256401490"
  : String(process.env.CONCERNS_RESPONSE_GID).trim();

const CACHE_MS = 30 * 1000;          // how long a result is reused
const DISCOVER_MS = 5 * 60 * 1000;   // how long the response tab name is reused
const FETCH_TIMEOUT_MS = 15000;

/* Mirror of the Apps Script CONFIG */
const STATUS_PENDING = "Pending";
const STATUS_NEEDS_INFO = "Needs More Proof/Details";
const STATUS_ON_PROCESS = "On-Process";
const STATUS_RESOLVED = "Resolved";
const COMPLEXITY_LEVELS = ["Low", "Medium", "High"];
const COMPLEXITY_POINTS = { Low: 1, Medium: 2, High: 3 };
const DEFAULT_COMPLEXITY = "Medium";

/* Used only when the "Staff" / "Concern Categories" tabs cannot be read, so
   the KPI still lists the whole team. Override with CONCERNS_STAFF. */
const DEFAULT_STAFF = ["Abi", "Sarah", "Eds", "Sir Jun", "Ten", "Mon", "Isa", "Anj", "Pat", "Ma'am Cham"];
const DEFAULT_HANDLERS = [
  { test: /enroll/i, handlers: ["Abi", "Sarah", "Eds", "Sir Jun"] },
  { test: /payment|balance/i, handlers: ["Sir Jun", "Abi", "Sarah", "Eds"] },
  { test: /group\s*chat/i, handlers: ["Ten", "Mon", "Eds"] },
  { test: /\blms\b/i, handlers: ["Ten", "Sarah", "Eds", "Sir Jun"] },
  { test: /gmeet|google\s*meet/i, handlers: ["Ten", "Abi", "Sarah"] },
  { test: /class|exam/i, handlers: ["Ten", "Mon", "Sarah"] },
  { test: /certificate/i, handlers: ["Mon", "Eds", "Abi"] },
  { test: /student\s*id/i, handlers: ["Isa", "Mon", "Sarah"] },
  { test: /renewal/i, handlers: ["Mon", "Eds", "Abi"] },
  { test: /track|courier/i, handlers: ["Sarah", "Abi", "Mon", "Isa"] }
];
const OTHER_HANDLERS = ["Anj", "Pat", "Ma'am Cham"];

const MANAGED_COLUMNS = [
  "Ticket ID", "Status", "Processing Time", "Target Date", "Message to Student",
  "Status Updated", "Last Email Sent", "Last Notified Status", "Resolved By",
  "Resolved At", "Complexity", "Additional Proof", "Proof Received"
];

const FORM_FIELDS = {
  timestamp: ["timestamp"],
  fullName: ["full name", "name"],
  phone: ["phone"],
  program: ["program"],
  batch: ["batch"],
  description: ["concern description", "description"],
  upload: ["upload"],
  category: ["concern category", "category"]
};

const RESPONSE_HEADERS = ["ticket id", "concern category", "category"];
const STAFF_HEADERS = ["staff name", "name"];
const CATEGORY_HEADERS = ["concern category", "category"];
const CATEGORY_ADMIN_HEADERS = ["assigned admin", "assigned staff", "assigned to", "handlers", "handler", "admin", "staff", "assigned"];

/* The student form (answers land in the sheet's "Form Responses" tab) */
const FORM_ID = process.env.CONCERNS_FORM_ID || "1W_gKHyRmAcZQ54inas9FFoKKANw-1bxQ_QzfqWPWfi4";
const FORM_VIEW_URL = String(process.env.CONCERNS_FORM_URL || `https://docs.google.com/forms/d/${FORM_ID}/viewform`).trim();

/* Warm serverless instances reuse these */
let resultCache = { data: null, at: 0 };
let discovered = { name: "", at: 0 };
let formState = { data: null, at: 0 };

/* ---------- small helpers ---------- */

const norm = (v) => String(v === null || v === undefined ? "" : v).toLowerCase().replace(/\s+/g, " ").trim();
const normKey = (v) => norm(v).replace(/[^a-z0-9]+/g, "");
const text = (v) => String(v === null || v === undefined ? "" : v).trim();
const pad = (n) => String(n).padStart(2, "0");
const at = (values, index) => (index >= 0 && index < values.length ? values[index] : "");

const camel = (name) => name.toLowerCase().replace(/[^a-z0-9]+(.)/g, (m, c) => c.toUpperCase());

function fmtDate(d) { return d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : ""; }
function fmtDateTime(d) { return d ? `${fmtDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}` : ""; }

function toDate(value) {
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw) return null;
  // Date-only text: keep the calendar day whatever the server time zone is.
  const day = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
  if (day) {
    const d = new Date(+day[1], +day[2] - 1, +day[3]);
    return isNaN(d.getTime()) ? null : d;
  }
  const parsed = new Date(raw);
  return isNaN(parsed.getTime()) ? null : parsed;
}

function splitList(value) {
  return text(value).split(/[\/,;|\n]+/).map(v => v.trim()).filter(Boolean);
}

function urls(value) {
  return text(value).split(/[\s,]+/).filter(u => /^https?:\/\//i.test(u));
}

function isEmail(value) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text(value)); }

function normalizeComplexity(value) {
  const lower = text(value).toLowerCase();
  for (const level of COMPLEXITY_LEVELS) if (level.toLowerCase() === lower) return level;
  return DEFAULT_COMPLEXITY;
}

function fail(code, message) {
  const err = new Error(message || code);
  err.code = code;
  return err;
}

/* ---------- Google Visualization API (gviz) ---------- */

/* "Date(2026,11,3,18,31,13)" -> Date. The month is 0-based. */
function parseGvizDate(value) {
  const m = /^Date\((\d+),(\d+),(\d+)(?:,(\d+),(\d+),(\d+))?\)$/.exec(String(value || ""));
  if (!m) return null;
  const d = new Date(+m[1], +m[2], +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  return isNaN(d.getTime()) ? null : d;
}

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

/* Exact match first, then "starts with". Returns -1 when there is no match. */
function findCol(map, candidates) {
  for (const c of candidates) {
    const key = norm(c);
    if (map.byName[key] !== undefined) return map.byName[key];
  }
  for (const c of candidates) {
    const key = norm(c);
    for (const header in map.byName) if (header.indexOf(key) === 0) return map.byName[header];
  }
  return -1;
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

/* A response tab is the one with the form's category column and ticket IDs. */
function isResponseTable(table) {
  if (!table) return false;
  const hm = buildHeaderMap(tableToSheet(table, RESPONSE_HEADERS).headers);
  return findCol(hm, FORM_FIELDS.category) >= 0 && findCol(hm, ["ticket id"]) >= 0;
}

/* Cheap fingerprint: two different tab names that answer with the same data
   mean the names are not being resolved (Google is returning a default tab). */
function tableSignature(table) {
  const first = table.rows && table.rows[0] && Array.isArray(table.rows[0].c) ? table.rows[0].c.map(cellValue) : [];
  return [(table.cols || []).length, (table.rows || []).length, norm(first.join("|"))].join("#");
}

/* ---------- finding the response tab ---------- */

async function loadResponseTable(refresh) {
  const now = Date.now();
  const errors = [];
  const tryName = async (name) => {
    try {
      const table = await fetchGviz({ sheet: name });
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
    if (table) return { table, name: RESPONSE_SHEET };
  } else {
    const cached = !refresh && discovered.name && now - discovered.at < DISCOVER_MS ? discovered.name : "";
    if (cached) {
      const table = await tryName(cached);
      if (table) return { table, name: cached };
    }
    // Newest "Form Responses N" that has tickets.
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
      return { table: valid[0].table, name: valid[0].name };
    }
    if (valid.length) ambiguous = valid[0];
  }

  // Fallback: the tab id from the sheet link (works when names are not resolved).
  if (RESPONSE_GID) {
    try {
      const table = await fetchGviz({ gid: RESPONSE_GID });
      if (isResponseTable(table)) return { table, name: "gid " + RESPONSE_GID };
    } catch (e) {
      if (e && e.code === "sheet_not_shared") throw e;
      errors.push(e);
    }
  }

  if (ambiguous) {
    discovered = { name: ambiguous.name, at: now };
    return { table: ambiguous.table, name: ambiguous.name };
  }
  if (errors.length) throw errors[0];
  throw fail("no_response_sheet");
}

/* ---------- reading the supporting tabs ---------- */

function readCategories(sheet) {
  const map = {};
  if (!sheet) return map;
  const hm = buildHeaderMap(sheet.headers);
  const cCategory = findCol(hm, CATEGORY_HEADERS);
  const cAdmin = findCol(hm, CATEGORY_ADMIN_HEADERS);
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
  const add = (name) => {
    if (name && !names.some(existing => normKey(existing) === normKey(name))) names.push(name);
  };
  if (sheet) {
    const cName = findCol(buildHeaderMap(sheet.headers), STAFF_HEADERS);
    if (cName >= 0) {
      sheet.rows.forEach(values => add(text(at(values, cName))));
      if (names.length) return { names, source: "sheet" };
    }
  }
  Object.keys(categories).forEach(key => categories[key].adminNames.forEach(add));
  if (names.length) return { names, source: "sheet" };
  splitList(process.env.CONCERNS_STAFF || DEFAULT_STAFF.join(",")).forEach(add);
  return { names, source: "default" };
}

function defaultHandlers(category) {
  for (const rule of DEFAULT_HANDLERS) if (rule.test.test(category)) return rule.handlers;
  return OTHER_HANDLERS;
}

/* ---------- KPI ---------- */

function buildKpiLines(tickets, staffNames, filterFn) {
  const kpi = {};
  tickets.forEach(t => {
    if (t.status !== STATUS_RESOLVED || !t.resolvedBy) return;
    if (filterFn && !filterFn(t, t._resolvedAt)) return;
    const k = kpi[t.resolvedBy] || (kpi[t.resolvedBy] = { resolved: 0, points: 0, onTime: 0, days: 0, counted: 0, levels: {} });
    const level = normalizeComplexity(t.complexity);
    k.resolved++;
    k.levels[level] = (k.levels[level] || 0) + 1;
    k.points += COMPLEXITY_POINTS[level] || 0;
    if (t.onTime === true) k.onTime++;
    if (t.daysToResolve !== null) { k.days += t.daysToResolve; k.counted++; }
  });

  const names = staffNames.slice();
  Object.keys(kpi).forEach(name => { if (names.indexOf(name) === -1) names.push(name); });
  return names.map(name => {
    const k = kpi[name] || { resolved: 0, points: 0, onTime: 0, days: 0, counted: 0, levels: {} };
    return [
      name,
      k.resolved,
      k.levels.Low || 0,
      k.levels.Medium || 0,
      k.levels.High || 0,
      k.points,
      k.onTime,
      k.counted ? Math.round((k.days / k.counted) * 10) / 10 : ""
    ];
  });
}

/* Wall-clock date of the sheet's time zone (used for week / month / year). */
function nowInZone(timeZone) {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone, hour12: false,
      year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(new Date());
    const get = (type) => Number(parts.find(p => p.type === type).value);
    return { y: get("year"), m: get("month"), d: get("day") };
  } catch (_) {
    const n = new Date();
    return { y: n.getFullYear(), m: n.getMonth() + 1, d: n.getDate() };
  }
}

/* ---------- dashboard ---------- */

function computeDashboard(resp, staffSheet, catSheet, responseSheetName) {
  const map = buildHeaderMap(resp.headers);
  const col = {};
  MANAGED_COLUMNS.forEach(name => { col[camel(name)] = map.byName[norm(name)] !== undefined ? map.byName[norm(name)] : -1; });
  const form = {};
  Object.keys(FORM_FIELDS).forEach(key => { form[key] = findCol(map, FORM_FIELDS[key]); });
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
        add(defaultHandlers(category));
      }
    });
    return names.join(" / ");
  };

  const { y, m, d } = nowInZone(TIMEZONE);
  const todayStart = new Date(y, m - 1, d);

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
    const submitted = toDate(at(values, form.timestamp));
    const resolvedAt = toDate(at(values, col.resolvedAt));
    const concerns = text(at(values, form.category));
    const endOfTarget = targetDate ? new Date(targetDate.getTime()) : null;
    if (endOfTarget) endOfTarget.setHours(23, 59, 59, 999);

    tickets.push({
      ticketId,
      status,
      submitted: fmtDateTime(submitted),
      student: text(at(values, form.fullName)),
      email,
      phone: text(at(values, form.phone)),
      program: text(at(values, form.program)),
      batch: text(at(values, form.batch)),
      concerns,
      description: text(at(values, form.description)),
      attachments: urls(at(values, form.upload)),
      processingTime: text(at(values, col.processingTime)),
      targetDate: targetDate ? fmtDate(targetDate) : (status === STATUS_NEEDS_INFO ? "Waiting for proof" : ""),
      overdue: status !== STATUS_RESOLVED && !!targetDate && targetDate.getTime() < todayStart.getTime(),
      handlers: handlersFor(concerns),
      message: text(at(values, col.messageToStudent)),
      statusUpdated: fmtDateTime(toDate(at(values, col.statusUpdated))),
      lastEmailSent: fmtDateTime(toDate(at(values, col.lastEmailSent))),
      complexity: text(at(values, col.complexity)),
      resolvedBy: text(at(values, col.resolvedBy)),
      resolvedAt: fmtDateTime(resolvedAt),
      additionalProof: urls(at(values, col.additionalProof)),
      proofReceived: text(at(values, col.proofReceived)),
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

  const summary = { total: tickets.length, pending: 0, needsInfo: 0, onProcess: 0, resolved: 0, overdue: 0 };
  tickets.forEach(t => {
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

  const dayOfWeek = (todayStart.getDay() + 6) % 7; // 0 = Monday
  const weekStart = new Date(y, m - 1, d - dayOfWeek);
  const weekEnd = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 6, 23, 59, 59, 999);
  const monthStart = new Date(y, m - 1, 1);
  const monthEnd = new Date(y, m, 0, 23, 59, 59, 999);
  const yearStart = new Date(y, 0, 1);
  const yearEnd = new Date(y, 11, 31, 23, 59, 59, 999);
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

async function buildDashboard(refresh) {
  const response = await loadResponseTable(refresh);
  const [staffTable, catTable, form] = await Promise.all([
    fetchGviz({ sheet: "Staff" }).catch(() => null),
    fetchGviz({ sheet: "Concern Categories" }).catch(() => null),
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
  return data;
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
  if (code === "sheet_not_shared") {
    return "The Google Sheet could not be read. Share it as \"Anyone with the link can view\" (or check CONCERNS_SHEET_ID).";
  }
  if (code === "no_response_sheet") {
    return "No \"Form Responses\" tab with Ticket ID and Concern Category columns was found in the sheet.";
  }
  if (code === "timeout") return "Google Sheets did not answer in time.";
  if (code === "network") return "Could not reach Google Sheets.";
  return String(err && err.message ? err.message : err);
}

/* ---------- route ---------- */

module.exports = async (req, res) => {
  if (req.method === "OPTIONS") return preflight(res, "GET, OPTIONS");
  if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" });

  const check = await requireSession(req);
  if (!check.ok) return json(res, check.status, { error: check.error, detail: check.detail });

  let allowed;
  try { allowed = await canView(check.user); }
  catch (e) { return json(res, 503, { error: "Storage unavailable", detail: String(e && e.message || e) }); }
  if (!allowed) return json(res, 403, { error: "You do not have access to Student Concerns" });

  let refresh = false;
  try { refresh = new URL(req.url || "/api/concerns", "http://localhost").searchParams.get("refresh") === "1"; }
  catch (_) { /* keep the default */ }

  if (!refresh && resultCache.data && Date.now() - resultCache.at < CACHE_MS) {
    res.setHeader("Cache-Control", "no-store");
    return json(res, 200, { ok: true, cached: true, data: resultCache.data });
  }

  try {
    const data = await buildDashboard(refresh);
    resultCache = { data, at: Date.now() };
    res.setHeader("Cache-Control", "no-store");
    return json(res, 200, { ok: true, cached: false, data });
  } catch (e) {
    return json(res, 502, { error: "Could not read the Google Sheet", detail: describe(e) });
  }
};

/* Google can be slow on a cold start; keep the function alive a little longer. */
module.exports.config = { maxDuration: 30 };
