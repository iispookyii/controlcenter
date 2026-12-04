/* ==========================================================================
   CONTROL CENTER — Student Concerns: shared helpers
   (Leading underscore: this file is a module, not a route.)

   Used by api/concerns.js (dashboard + staff actions) and
   api/concerns-upload.js (the link students use to send more proof).

   Dates are handled as "wall-clock of the sheet": a Date whose UTC parts are
   the date and time the sheet shows, so the result does not depend on the
   server's time zone.
   ========================================================================== */

const crypto = require("crypto");
const google = require("./_google");

const SHEET_ID = process.env.CONCERNS_SHEET_ID || "1yMDupmNXt94IUvJ6NpC2YFSZVEbs0roVvXqcna7QM7M";
const DRIVE_FOLDER_ID = process.env.CONCERNS_DRIVE_FOLDER_ID || "1HMXd725essjQhkb0EIH1sgpcQkrddnnx3mF5ym2D7yUMOH15RbwZA186gVjCFZdmRbTyDDE6";
const TIMEZONE = process.env.CONCERNS_TIMEZONE || "Asia/Manila";

/* Mirror of the Apps Script CONFIG */
const STATUS_PENDING = "Pending";
const STATUS_NEEDS_INFO = "Needs More Proof/Details";
const STATUS_ON_PROCESS = "On-Process";
const STATUS_RESOLVED = "Resolved";
const COMPLEXITY_LEVELS = ["Low", "Medium", "High"];
const COMPLEXITY_POINTS = { Low: 1, Medium: 2, High: 3 };
const DEFAULT_COMPLEXITY = "Medium";

const RESOLUTION_ATTACHMENT = "Resolution Attachment";
const SLA_PAUSED = "SLA Paused At";
const MANAGED_COLUMNS = [
  "Ticket ID", "Status", "Processing Time", "Target Date", "Message to Student",
  "Status Updated", "Last Email Sent", "Last Notified Status", "Resolved By",
  "Resolved At", "Complexity", "Additional Proof", "Proof Received",
  RESOLUTION_ATTACHMENT, SLA_PAUSED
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

/* Category -> processing time and SLA, used when the sheet's
   "Concern Categories" tab has no SLA column. Same targets as the Apps
   Script; the wording follows the approved category table. */
const SLA_RULES = [
  { test: /enroll/i, processing: "within 24 hours", days: 1 },
  { test: /payment|balance/i, processing: "2-3 days", days: 3 },
  { test: /group\s*chat/i, processing: "within 24 hours", days: 1 },
  { test: /\blms\b/i, processing: "within 24 hours", days: 1 },
  { test: /gmeet|google\s*meet/i, processing: "within 24 hours", days: 1 },
  { test: /class|exam/i, processing: "within 48 hours", days: 2 },
  { test: /certificate|student\s*id|renewal/i, processing: "3-6 weeks", days: 30 },
  { test: /track|courier/i, processing: "within 48 hours", days: 2 }
];
const SLA_DEFAULT = { processing: "within 48 hours", days: 2 }; // "Other Concerns"

/* Category -> the staff who can handle it (the "Assigned to" column of the
   approved table). Used when the sheet's "Concern Categories" tab lists no
   handlers, and by the staff notice. */
const HANDLER_RULES = [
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

const UPLOAD_ALLOWED_TYPES = [
  "image/jpeg", "image/png", "image/gif", "image/webp", "image/heic",
  "video/mp4", "video/quicktime", "video/webm", "application/pdf"
];
const UPLOAD_MAX_BYTES = 3 * 1024 * 1024; // stays under the 4.5 MB request limit

/* ---------- small helpers ---------- */

const norm = (v) => String(v === null || v === undefined ? "" : v).toLowerCase().replace(/\s+/g, " ").trim();
const normKey = (v) => norm(v).replace(/[^a-z0-9]+/g, "");
const text = (v) => String(v === null || v === undefined ? "" : v).trim();
const pad = (n) => String(n).padStart(2, "0");
const at = (values, index) => (index >= 0 && index < values.length ? values[index] : "");
const camel = (name) => name.toLowerCase().replace(/[^a-z0-9]+(.)/g, (m, c) => c.toUpperCase());

function fmtDate(d) { return d ? `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` : ""; }
function fmtDateTime(d) { return d ? `${fmtDate(d)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` : ""; }
function fmtStamp(d) { return d ? `${fmtDateTime(d)}:${pad(d.getUTCSeconds())}` : ""; }

/* Google Sheets serial number (days since 1899-12-30) -> Date */
function serialToDate(value) {
  if (typeof value !== "number" || !isFinite(value)) return null;
  const d = new Date(Math.round((value - 25569) * 86400) * 1000);
  return isNaN(d.getTime()) ? null : d;
}

/* "Date(2026,11,3,18,31,13)" -> Date. The month is 0-based. */
function parseGvizDate(value) {
  const m = /^Date\((\d+),(\d+),(\d+)(?:,(\d+),(\d+),(\d+))?\)$/.exec(String(value || ""));
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2], +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)));
  return isNaN(d.getTime()) ? null : d;
}

function toDate(value) {
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
  if (typeof value === "number") return serialToDate(value);
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/.exec(raw);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)));
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/.exec(raw);
  if (m) return new Date(Date.UTC(+m[3], +m[1] - 1, +m[2], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)));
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
    return { y: n.getUTCFullYear(), m: n.getUTCMonth() + 1, d: n.getUTCDate() };
  }
}

/* Wall-clock "now" of the sheet's time zone, as a Date with UTC parts */
function nowWall() {
  const { y, m, d } = nowInZone(TIMEZONE);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIMEZONE, hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit"
  }).formatToParts(new Date());
  const get = (type) => Number(parts.find(p => p.type === type).value) || 0;
  return new Date(Date.UTC(y, m - 1, d, get("hour") % 24, get("minute"), get("second")));
}

function addBusinessDays(start, days) {
  const d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()));
  let left = Math.max(0, Math.round(Number(days) || 0));
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) left--;
  }
  return d;
}

/* Business days from one date to another (negative when "to" is earlier) */
function businessDaysBetween(from, to) {
  if (!from || !to) return 0;
  let a = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
  let b = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  const sign = b >= a ? 1 : -1;
  if (sign < 0) { const t = a; a = b; b = t; }
  const d = new Date(a);
  let count = 0;
  while (d.getTime() < b) {
    d.setUTCDate(d.getUTCDate() + 1);
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) count++;
  }
  return count * sign;
}

/* Longest SLA of the ticket's categories (a ticket may list more than one). */
function slaFor(categoryText, sheetMap) {
  let best = null;
  text(categoryText).split(",").forEach(part => {
    const category = text(part);
    if (!category) return;
    const fromSheet = sheetMap && sheetMap[normKey(category)];
    const rule = fromSheet || SLA_RULES.find(r => r.test.test(category)) || SLA_DEFAULT;
    if (!best || rule.days > best.days) best = rule;
  });
  const picked = best || SLA_DEFAULT;
  return { processing: picked.processing, days: picked.days };
}

function defaultHandlers(category) {
  for (const rule of HANDLER_RULES) if (rule.test.test(category)) return rule.handlers;
  return OTHER_HANDLERS;
}

/* One row per concern of a ticket, for the table in the e-mails and for the
   "Assigned admin" column: [{ category, processing, days, handlers }].
   sheet (optional): { sla: { key: { processing, days } }, handlers: { key: [names] } }
   as read from the "Concern Categories" tab; what it does not list falls back
   to the built-in table above. */
function categoryRows(categoryText, sheet) {
  const sla = (sheet && sheet.sla) || {};
  const handlers = (sheet && sheet.handlers) || {};
  return text(categoryText).split(",").map(text).filter(Boolean).map(category => {
    const key = normKey(category);
    const rule = SLA_RULES.find(r => r.test.test(category)) || SLA_DEFAULT;
    const fromSheet = sla[key];
    const names = Array.isArray(handlers[key]) && handlers[key].length ? handlers[key] : defaultHandlers(category);
    return {
      category,
      processing: (fromSheet && fromSheet.processing) || rule.processing,
      days: (fromSheet && fromSheet.days) || rule.days,
      handlers: names.slice()
    };
  });
}

/* How a processing time is written to students and staff: the sheet's
   shorthand "24 hours" reads as "within 24 hours", as in the approved table. */
function processingLabel(value) {
  const m = /^(\d+)\s*hours?$/i.exec(text(value));
  return m ? `within ${m[1]} ${m[1] === "1" ? "hour" : "hours"}` : text(value);
}

/* TKT-2026-0001, TKT-2026-0002, ... (per year, continuing from the highest one) */
function nextTicketId(existingIds, year) {
  let max = 0;
  existingIds.forEach(id => {
    const m = /^TKT-(\d{4})-(\d+)$/i.exec(String(id || "").trim());
    if (m && Number(m[1]) === year) max = Math.max(max, Number(m[2]));
  });
  return `TKT-${year}-${String(max + 1).padStart(4, "0")}`;
}

/* ---------- the sheet as a grid (through the service account) ---------- */

function headerIndex(headers) {
  const map = {};
  headers.forEach((h, i) => { const k = norm(h); if (k && !(k in map)) map[k] = i; });
  return map;
}

async function readGrid(title) {
  const values = await google.sheetsRead(SHEET_ID, title);
  const headers = (values[0] || []).map(v => text(v));
  const rows = values.slice(1).map((cells, i) => ({ rowNumber: i + 2, cells: Array.isArray(cells) ? cells : [] }));
  return { title, headers, index: headerIndex(headers), rows };
}

function cellOf(row, index, name) {
  const col = index[norm(name)];
  return col === undefined ? "" : at(row.cells, col);
}

/* Exact header first, then "starts with". Returns -1 when there is no match. */
function findCol(index, candidates) {
  for (const c of candidates) {
    const key = norm(c);
    if (index[key] !== undefined) return index[key];
  }
  for (const c of candidates) {
    const key = norm(c);
    for (const header in index) if (header.indexOf(key) === 0) return index[header];
  }
  return -1;
}

function pick(row, index, candidates) {
  const col = findCol(index, candidates);
  return col < 0 ? "" : at(row.cells, col);
}

function setCell(row, index, name, value) {
  const col = index[norm(name)];
  if (col === undefined) return;
  while (row.cells.length < col) row.cells.push("");
  row.cells[col] = value;
}

/* Sheets would treat text that starts with = + - @ as a formula */
const safeText = (value) => {
  const s = String(value === null || value === undefined ? "" : value);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
};

function buildWrites(title, index, rowNumber, updates) {
  const data = [];
  Object.keys(updates).forEach(name => {
    const col = index[norm(name)];
    if (col === undefined) return;
    const value = updates[name];
    data.push({
      range: google.a1(title, `${google.colLetter(col)}${rowNumber}`),
      values: [[typeof value === "string" ? safeText(value) : (value === null || value === undefined ? "" : value)]]
    });
  });
  return data;
}

/* One row */
async function writeCells(title, index, rowNumber, updates) {
  const data = buildWrites(title, index, rowNumber, updates);
  if (!data.length) return;
  await google.sheetsBatchWrite(SHEET_ID, data);
}

/* Several rows in a single request: [{ rowNumber, updates }] */
async function writeMany(title, index, entries) {
  const data = [];
  entries.forEach(entry => data.push(...buildWrites(title, index, entry.rowNumber, entry.updates)));
  if (!data.length) return;
  await google.sheetsBatchWrite(SHEET_ID, data);
}

/* Adds the columns the system manages when the sheet does not have them yet */
async function ensureColumns(title, grid, names) {
  const missing = names.filter(n => grid.index[norm(n)] === undefined);
  if (!missing.length) return grid;
  let lastUsed = -1;
  grid.headers.forEach((h, i) => { if (norm(h)) lastUsed = i; });
  await google.sheetsBatchWrite(SHEET_ID, [{ range: google.a1(title, `${google.colLetter(lastUsed + 1)}1`), values: [missing] }]);
  grid.headers = grid.headers.concat(missing);
  grid.index = headerIndex(grid.headers);
  return grid;
}

/* Columns that hold an e-mail address, best first */
function emailIndexes(headers) {
  const exact = [];
  const loose = [];
  headers.forEach((h, i) => {
    const k = norm(h);
    if (k.indexOf("email") === -1) return;
    (k === "email address" || k === "email" ? exact : loose).push(i);
  });
  return exact.concat(loose);
}

function findTicketRow(grid, ticketId) {
  const col = grid.index[norm("Ticket ID")];
  if (col === undefined) return null;
  const wanted = text(ticketId);
  return grid.rows.find(r => text(at(r.cells, col)) === wanted) || null;
}

function studentEmail(row, grid) {
  for (const col of emailIndexes(grid.headers)) {
    const candidate = text(at(row.cells, col));
    if (isEmail(candidate)) return candidate;
  }
  return "";
}

/* The parts of a row the e-mails and the upload page need */
function ticketFromRow(row, grid) {
  const index = grid.index;
  const submitted = toDate(pick(row, index, FORM_FIELDS.timestamp));
  const target = toDate(cellOf(row, index, "Target Date"));
  return {
    ticketId: text(cellOf(row, index, "Ticket ID")),
    status: text(cellOf(row, index, "Status")) || STATUS_PENDING,
    submitted: fmtDateTime(submitted),
    submittedAt: submitted,
    student: text(pick(row, index, FORM_FIELDS.fullName)),
    email: studentEmail(row, grid),
    phone: text(pick(row, index, FORM_FIELDS.phone)),
    program: text(pick(row, index, FORM_FIELDS.program)),
    batch: text(pick(row, index, FORM_FIELDS.batch)),
    concerns: text(pick(row, index, FORM_FIELDS.category)),
    description: text(pick(row, index, FORM_FIELDS.description)),
    attachments: urls(pick(row, index, FORM_FIELDS.upload)),
    processingTime: text(cellOf(row, index, "Processing Time")),
    targetDate: target ? fmtDate(target) : "",
    message: text(cellOf(row, index, "Message to Student")),
    statusUpdated: fmtDateTime(toDate(cellOf(row, index, "Status Updated"))),
    resolvedBy: text(cellOf(row, index, "Resolved By")),
    complexity: text(cellOf(row, index, "Complexity")),
    resolutionAttachment: text(cellOf(row, index, RESOLUTION_ATTACHMENT))
  };
}

/* ---------- upload links ---------- */

function linkSecret() {
  const configured = String(process.env.CONCERNS_LINK_SECRET || "").trim();
  if (configured) return configured;
  const cred = google.credentials();
  return cred ? crypto.createHash("sha256").update(cred.key).digest("hex") : "";
}

function signUploadToken(ticketId, ttlMs = 30 * 24 * 60 * 60 * 1000) {
  const secret = linkSecret();
  if (!secret) return "";
  const exp = Date.now() + ttlMs;
  const sig = crypto.createHmac("sha256", secret).update(`${ticketId}|${exp}`).digest("base64url");
  return `${exp}.${sig}`;
}

function verifyUploadToken(ticketId, token) {
  const secret = linkSecret();
  if (!secret || !token) return false;
  const parts = String(token).split(".");
  if (parts.length !== 2) return false;
  const exp = Number(parts[0]);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${ticketId}|${exp}`).digest("base64url");
  const given = Buffer.from(parts[1]);
  const want = Buffer.from(expected);
  return given.length === want.length && crypto.timingSafeEqual(given, want);
}

function publicUrl(req) {
  const configured = String(process.env.CONCERNS_PUBLIC_URL || "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  const headers = (req && req.headers) || {};
  const proto = String(headers["x-forwarded-proto"] || "https").split(",")[0].trim() || "https";
  const host = String(headers["x-forwarded-host"] || headers.host || "").split(",")[0].trim();
  return host ? `${proto}://${host}` : "";
}

function uploadUrl(baseUrl, ticketId) {
  const token = signUploadToken(ticketId);
  const base = String(baseUrl || "").replace(/\/+$/, "");
  if (!base || !token) return "";
  return `${base}/upload.html?ticket=${encodeURIComponent(ticketId)}&token=${encodeURIComponent(token)}`;
}

function driveFileId(url) {
  const m = /\/file\/d\/([A-Za-z0-9_-]+)/.exec(String(url || "")) || /[?&]id=([A-Za-z0-9_-]+)/.exec(String(url || ""));
  return m ? m[1] : "";
}

function safeFileName(name) {
  return String(name || "file").replace(/[\\/:*?"<>|\r\n]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 120) || "file";
}

/* { name, type, data } from the browser -> { name, mimeType, content } or an Error */
function parseUpload(file, { imagesOnly = false } = {}) {
  if (!file || typeof file !== "object") return null;
  const name = safeFileName(file.name);
  const mimeType = String(file.type || "").toLowerCase().trim();
  const allowed = imagesOnly
    ? UPLOAD_ALLOWED_TYPES.filter(t => t.startsWith("image/") || t === "application/pdf")
    : UPLOAD_ALLOWED_TYPES;
  if (allowed.indexOf(mimeType) === -1) return fail("bad_type", "Only photos, videos and PDF files can be uploaded.");
  const raw = String(file.data || "").replace(/^data:[^;]+;base64,/, "");
  if (!raw || !/^[A-Za-z0-9+/=\s]+$/.test(raw)) return fail("bad_data", "The file could not be read.");
  const content = Buffer.from(raw, "base64");
  if (!content.length) return fail("bad_data", "The file is empty.");
  if (content.length > UPLOAD_MAX_BYTES) return fail("too_large", "The file is larger than 3 MB.");
  return { name, mimeType, content };
}

module.exports = {
  SHEET_ID,
  DRIVE_FOLDER_ID,
  TIMEZONE,
  STATUS_PENDING,
  STATUS_NEEDS_INFO,
  STATUS_ON_PROCESS,
  STATUS_RESOLVED,
  COMPLEXITY_LEVELS,
  COMPLEXITY_POINTS,
  DEFAULT_COMPLEXITY,
  RESOLUTION_ATTACHMENT,
  SLA_PAUSED,
  MANAGED_COLUMNS,
  FORM_FIELDS,
  SLA_RULES,
  SLA_DEFAULT,
  HANDLER_RULES,
  OTHER_HANDLERS,
  defaultHandlers,
  categoryRows,
  processingLabel,
  UPLOAD_ALLOWED_TYPES,
  UPLOAD_MAX_BYTES,
  norm,
  normKey,
  text,
  pad,
  at,
  camel,
  fmtDate,
  fmtDateTime,
  fmtStamp,
  serialToDate,
  parseGvizDate,
  toDate,
  splitList,
  urls,
  isEmail,
  normalizeComplexity,
  fail,
  nowInZone,
  nowWall,
  addBusinessDays,
  businessDaysBetween,
  slaFor,
  nextTicketId,
  headerIndex,
  readGrid,
  cellOf,
  findCol,
  pick,
  setCell,
  safeText,
  writeCells,
  writeMany,
  ensureColumns,
  emailIndexes,
  findTicketRow,
  studentEmail,
  ticketFromRow,
  signUploadToken,
  verifyUploadToken,
  publicUrl,
  uploadUrl,
  driveFileId,
  safeFileName,
  parseUpload
};
