/* ==========================================================================
   CONTROL CENTER — Student Invoices & Refunds (pure helpers)
   (Leading underscore: this file is a module, not a route.)

   The Google Sheet "REFUND AND INVOICE REQUEST" holds the whole flow:

     INVOICE REQUESTS  form answers of the invoice request form
            ->  INVOICE  "Invoice_Tracking"   (NO., DATE, PAYEE, …, STATUS)
     REFUND REQUESTS   form answers of the refund application form
            ->  REFUND   "Program_Refund_Tracking"  (NAME, PROGRAM, AMOUNT,
                       5%, CONVENIENCE FEE, REFUND AMOUNT, Column 9, STATUS,
                       REMARKS)

   Nothing here talks to Google: api/billing.js reads the tabs with
   api/_google.js and hands the raw values to parseTab(), and writes the cells
   that buildStatusWrite() / buildInvoiceRow() / buildRefundRow() describe.
   ========================================================================== */

const SHEET_ID = "1CHvXsxWA2fdBTpIgblDf2-YqDIIYkDG2rntjxFEvJJ8";
const SHEET_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit`;

const INVOICE_REQUEST_STATUSES = ["PROCESSING", "SENT VIA FB", "FOR SHIPPING", "DONE", "SHIPPED W/ CERT AND ID"];
const REFUND_STATUSES = ["REFUNDED", "ENDORSED TO SUP.", "TO ENDORSE", "FOR APPROVAL", "FOR REFUND"];
const INVOICE_STATUSES = ["RESOLVED", "SHIPPED", "FOR SHIPPING", "TO SEND", "TO PROCESS"];
const REFUND_REMARKS = ["ENROLLMENT", "NCB MEMBERSHIP"];
const CONVENIENCE_FEE = 150;      // the REFUND tab's constant
const COLUMN_9_DEDUCTION = 5;     // "Column 9" = REFUND AMOUNT - 5

/* Fields: [key, header pattern, fallback column (0-based), kind].
   The header pattern is matched against the lower-cased header text with all
   whitespace collapsed; the fallback is used when the header cannot be found
   (the tabs are form answers / tables with a fixed layout). */
const TABS = {
  invoiceRequests: {
    title: "INVOICE REQUESTS",
    range: "A1:N500",
    kind: "requests",
    statusField: "status",
    statuses: INVOICE_REQUEST_STATUSES,
    fields: [
      ["timestamp", /^timestamp\b/, 0, "datetime"],
      ["email", /^email\b/, 1, "text"],
      ["name", /(name of enrollee|full name|^name$)/, 2, "text"],
      ["program", /^program\b/, 3, "text"],
      ["invoiceCopy", /^invoice copy\b/, 4, "text"],
      ["facebook", /facebook/, 5, "text"],
      ["amountPaid", /^amount\b/, 6, "money"],
      ["proof", /proof of payment/, 7, "links"],
      ["company", /company/, 8, "text"],
      ["address", /address/, 9, "text"],
      ["tin", /(taxpayer identification|^tin$)/, 10, "text"],
      ["lineOfBusiness", /line of business/, 11, "text"],
      ["status", /^status$/, 12, "text"]
    ]
  },
  refundRequests: {
    title: "REFUND REQUESTS",
    range: "A1:I500",
    kind: "requests",
    statusField: "status",
    statuses: REFUND_STATUSES,
    fields: [
      ["timestamp", /^timestamp\b/, 0, "datetime"],
      ["email", /^email\b/, 1, "text"],
      ["name", /(name of enrollee|full name|^name$)/, 2, "text"],
      ["facebook", /facebook/, 3, "text"],
      ["program", /^program\b/, 4, "text"],
      ["amountPaid", /^amount\b/, 5, "money"],
      ["proof", /proof of payment/, 6, "links"],
      ["refundForm", /refund form/, 7, "links"],
      ["status", /^status$/, 8, "text"]
    ]
  },
  invoiceTracking: {
    title: "INVOICE",
    range: "A1:K500",
    kind: "tracking",
    statusField: "status",
    statuses: INVOICE_STATUSES,
    numberedSlots: true, // rows that only hold NO. 6, 7, … are waiting for an entry
    fields: [
      ["no", /^no\.?$/, 0, "text"],
      ["date", /^date$/, 1, "date"],
      ["payee", /^payee$/, 2, "text"],
      ["company", /company/, 3, "text"],
      ["address", /address/, 4, "text"],
      ["tin", /(taxpayer identification|^tin$)/, 5, "text"],
      ["lineOfBusiness", /line of business/, 6, "text"],
      ["program", /^program\b/, 7, "text"],
      ["amount", /^amount$/, 8, "money"],
      ["status", /^status$/, 9, "text"],
      ["note", null, 10, "text"]
    ]
  },
  refundTracking: {
    title: "REFUND",
    range: "A1:J500",
    kind: "tracking",
    statusField: "status",
    statuses: REFUND_STATUSES,
    remarksField: "remarks",
    remarks: REFUND_REMARKS,
    fields: [
      ["name", /^name$/, 0, "text"],
      ["program", /^program\b/, 1, "text"],
      ["amount", /^amount$/, 2, "money"],
      ["fivePercent", /^5%$/, 3, "money"],
      ["convenienceFee", /^convenience fee$/, 4, "money"],
      ["refundAmount", /^refund amount$/, 5, "money"],
      ["column9", /^column 9$/, 6, "money"],
      ["status", /^status$/, 7, "text"],
      ["remarks", /^remarks$/, 8, "text"],
      ["note", null, 9, "text"]
    ]
  }
};

const TAB_KEYS = ["invoiceRequests", "refundRequests", "invoiceTracking", "refundTracking"];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/* ---------- small helpers ---------- */

function fail(code, message, status) {
  const err = new Error(message);
  err.code = code;
  if (status) err.status = status;
  return err;
}

function text(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  return String(value).trim();
}

function normHeader(value) {
  return text(value).toLowerCase().replace(/\s+/g, " ").trim();
}

function isBlank(value) {
  return text(value) === "";
}

/* "2,600", "₱1,250.00", 2600 -> 2600. Text that is not one number -> null. */
function toNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const raw = text(value).replace(/[₱$,\s]/g, "");
  if (!raw || !/^-?\d+(\.\d+)?$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function urls(value) {
  const found = text(value).match(/https?:\/\/[^\s,;"'<>]+/g);
  return found ? found.map(u => u.replace(/[.)]+$/, "")) : [];
}

/* Google Sheets stores dates as "days since 1899-12-30" in the sheet's own
   time zone (Asia/Manila). The UTC parts of that instant are therefore the
   wall-clock time the staff typed — no time-zone shift is applied. */
function serialParts(serial) {
  const ms = Math.round((serial - 25569) * 86400000);
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return null;
  return {
    y: d.getUTCFullYear(), m: d.getUTCMonth(), day: d.getUTCDate(),
    h: d.getUTCHours(), min: d.getUTCMinutes(), s: d.getUTCSeconds()
  };
}

function showDate(p) {
  return `${MONTHS[p.m]} ${p.day}, ${p.y}`;
}

function showTime(p) {
  const h12 = p.h % 12 || 12;
  return `${h12}:${String(p.min).padStart(2, "0")} ${p.h < 12 ? "AM" : "PM"}`;
}

/* "12/2/2026 16:07:39" (the way the form writes it) -> parts */
function parseUsDate(value) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(text(value));
  if (!m) return null;
  const month = Number(m[1]) - 1;
  const day = Number(m[2]);
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  return { y: Number(m[3]), m: month, day, h: Number(m[4] || 0), min: Number(m[5] || 0), s: Number(m[6] || 0) };
}

function formatDateTime(value) {
  if (typeof value === "number") {
    const p = serialParts(value);
    return p ? `${showDate(p)}, ${showTime(p)}` : "";
  }
  const p = parseUsDate(value);
  if (!p) return text(value);
  const hasTime = /\d{1,2}:\d{2}/.test(text(value));
  return hasTime ? `${showDate(p)}, ${showTime(p)}` : showDate(p);
}

function formatDate(value) {
  if (typeof value === "number") {
    const p = serialParts(value);
    return p ? showDate(p) : "";
  }
  const p = parseUsDate(value);
  return p ? showDate(p) : text(value);
}

/* "2026-12-02" -> "12/2/2026" (the sheet's en_US date format) */
function isoToUsDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text(value));
  return m ? `${Number(m[2])}/${Number(m[3])}/${m[1]}` : text(value);
}

/* "Oct 1, 2026" / "12/2/2026 16:07:39" / 46358.67 -> "2026-10-01" (for <input type="date">) */
function toIsoDate(value) {
  if (typeof value === "number") {
    const p = serialParts(value);
    return p ? `${p.y}-${String(p.m + 1).padStart(2, "0")}-${String(p.day).padStart(2, "0")}` : "";
  }
  const raw = text(value);
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (iso) return iso[0];
  const p = parseUsDate(raw);
  if (p) return `${p.y}-${String(p.m + 1).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
  const named = MONTHS.findIndex(m => raw.toLowerCase().startsWith(m.toLowerCase()));
  const m2 = named >= 0 ? /^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/.exec(raw) : null;
  if (m2) return `${m2[3]}-${String(named + 1).padStart(2, "0")}-${String(Number(m2[2])).padStart(2, "0")}`;
  return "";
}

function format(kind, value) {
  if (kind === "datetime") return formatDateTime(value);
  if (kind === "date") return formatDate(value);
  return text(value);
}

/* ---------- tab layout ---------- */

/* field key -> column index (0-based). Headers win; a field whose header is
   missing falls back to its fixed column when that column is still free. */
function resolveColumns(def, headers) {
  const columns = {};
  const used = new Set();
  headers.forEach((header, index) => {
    const norm = normHeader(header);
    if (!norm) return;
    const field = def.fields.find(([key, pattern]) => pattern && columns[key] === undefined && pattern.test(norm));
    if (!field) return;
    columns[field[0]] = index;
    used.add(index);
  });
  def.fields.forEach(([key, , fallback]) => {
    if (columns[key] === undefined && fallback !== null && fallback !== undefined && !used.has(fallback)) {
      columns[key] = fallback;
      used.add(fallback);
    }
  });
  return columns;
}

function cellsOf(row) {
  return Array.isArray(row) ? row : [];
}

/* A tracking record needs something besides its first column (NO. / NAME):
   the REFUND tab keeps its form links below the table, in column A only. */
function isRecordRow(row) {
  const cells = cellsOf(row);
  for (let i = 1; i < cells.length; i++) if (!isBlank(cells[i])) return true;
  return false;
}

/* Rows that hold nothing but column A. In a tracking tab these are either a
   pre-numbered slot waiting for an entry (INVOICE keeps NO. 6-10 ready) or a
   label / link written below the table (REFUND keeps its form links there). */
function onlyFirstColumn(row) {
  const cells = cellsOf(row);
  return !isBlank(cells[0]) && !isRecordRow(row);
}

function isBlankRow(row) {
  return cellsOf(row).every(isBlank);
}

function buildRow(def, columns, row, rowNumber) {
  const cells = cellsOf(row);
  const item = { row: rowNumber };
  def.fields.forEach(([key, , , kind]) => {
    const index = columns[key];
    const raw = index === undefined ? "" : cells[index];
    item[key] = format(kind, raw);
    if (kind === "money") item[`${key}Number`] = toNumber(raw);
    if (kind === "links") item[`${key}Urls`] = urls(raw);
    if (kind === "date" || kind === "datetime") item[`${key}Iso`] = toIsoDate(raw);
  });
  return item;
}

/* Label + link pairs written below a tracking table, e.g. the REFUND tab's
   "REQUEST FOR REFUND FORM" and "GOOGLE FORMS - REFUND APPLICATION FORM". */
function footerLinks(parsed, values) {
  const rows = Array.isArray(values) ? values : [];
  const labelRows = parsed && Array.isArray(parsed.labelRows) ? parsed.labelRows : [];
  const links = [];
  for (let i = 0; i < labelRows.length; i++) {
    const number = labelRows[i];
    const label = text((rows[number - 1] || [])[0]);
    const below = rows[number]; // the row right under the label
    const found = below ? urls(below[0]) : [];
    if (!found.length) continue;
    links.push({ label, url: found[0] });
    if (labelRows[i + 1] === number + 1) i += 1; // the link row is a label row too
  }
  return links;
}

/* values: the raw rows of one tab, header first.
   rows       records, ready to show
   slots      rows inside the table that are free: [{ row, no }] (INVOICE keeps
              NO. 6-10 ready; blank rows above the labels count too)
   labelRows  rows below the table that only hold a label or a link
   lastRow    the last row with anything in it */
function parseTab(key, values) {
  const def = TABS[key];
  if (!def) throw fail("unknown_tab", `Unknown tab "${key}".`, 400);
  const rows = Array.isArray(values) ? values : [];
  const headers = cellsOf(rows[0]);
  const columns = resolveColumns(def, headers);
  const items = [];
  const slots = [];
  const labelRows = [];
  let lastRow = 1;
  let seenLabel = false;
  rows.forEach((row, index) => {
    if (index === 0) return;
    const number = index + 1; // 1-based sheet row
    if (!isBlankRow(row)) lastRow = number;
    if (def.kind === "requests") {
      const filled = def.fields.some(([field]) => {
        const col = columns[field];
        return col !== undefined && !isBlank(cellsOf(row)[col]);
      });
      if (filled) items.push(buildRow(def, columns, row, number));
      return;
    }
    if (isRecordRow(row)) {
      items.push(buildRow(def, columns, row, number));
      return;
    }
    if (onlyFirstColumn(row)) {
      const no = def.numberedSlots ? toNumber(cellsOf(row)[0]) : null;
      if (no !== null) slots.push({ row: number, no });
      else { labelRows.push(number); seenLabel = true; }
      return;
    }
    if (!seenLabel) slots.push({ row: number, no: null }); // a blank row above the table's end
  });
  return { key, title: def.title, columns, rows: items, slots, labelRows, lastRow };
}

/* The whole payload the dashboard renders. */
function buildData({ tabs, values }) {
  const parsed = {};
  TAB_KEYS.forEach(key => {
    const tab = tabs[key];
    parsed[key] = parseTab(key, values[key]);
    parsed[key].title = tab.title;
    parsed[key].gid = tab.gid;
  });
  return {
    sheetUrl: SHEET_URL,
    fetchedAt: new Date().toISOString(),
    tabs: parsed,
    options: {
      invoiceRequestStatus: INVOICE_REQUEST_STATUSES,
      refundStatus: REFUND_STATUSES,
      invoiceStatus: INVOICE_STATUSES,
      refundRemarks: REFUND_REMARKS
    },
    rules: { convenienceFee: CONVENIENCE_FEE, column9Deduction: COLUMN_9_DEDUCTION },
    links: footerLinks(parsed.refundTracking, values.refundTracking)
  };
}

/* meta: [{ sheetId, title }] from the Sheets API -> { key: { title, gid } } */
function resolveTabs(meta) {
  const list = Array.isArray(meta) ? meta : [];
  const tabs = {};
  const missing = [];
  TAB_KEYS.forEach(key => {
    const wanted = normHeader(TABS[key].title);
    const found = list.find(s => normHeader(s.title) === wanted);
    if (found) tabs[key] = { title: found.title, gid: found.sheetId };
    else missing.push(TABS[key].title);
  });
  if (missing.length) {
    throw fail("tab_missing", `The Google Sheet has no tab named ${missing.map(t => `“${t}”`).join(", ")}.`, 502);
  }
  return tabs;
}

/* ---------- refund computation (the REFUND tab's formulas) ---------- */

function refundComputation(amount, convenienceFee) {
  const value = toNumber(amount);
  const fee = toNumber(convenienceFee);
  const base = value === null ? 0 : value;
  const feeValue = fee === null ? CONVENIENCE_FEE : fee;
  const refundAmount = base - feeValue;
  return {
    fivePercent: Math.round(base * 0.05 * 100) / 100,
    convenienceFee: feeValue,
    refundAmount: Math.round(refundAmount * 100) / 100,
    column9: Math.round((refundAmount - COLUMN_9_DEDUCTION) * 100) / 100
  };
}

/* ---------- writes ---------- */

function statusOptions(key) {
  const def = TABS[key];
  return def ? def.statuses : [];
}

function checkStatus(key, status) {
  const def = TABS[key];
  if (!def) throw fail("unknown_tab", `Unknown tab "${key}".`, 400);
  const value = text(status);
  if (!value) throw fail("invalid_status", "Choose a status.", 400);
  const allowed = def.statuses;
  const hit = allowed.find(s => s.toLowerCase() === value.toLowerCase());
  if (!hit) {
    throw fail("invalid_status", `“${value}” is not one of the statuses of the ${def.title} tab: ${allowed.join(", ")}.`, 400);
  }
  return hit;
}

function checkRemarks(remarks) {
  const value = text(remarks);
  if (!value) return "";
  const hit = REFUND_REMARKS.find(r => r.toLowerCase() === value.toLowerCase());
  if (!hit) throw fail("invalid_remarks", `“${value}” is not one of the remarks: ${REFUND_REMARKS.join(", ")}.`, 400);
  return hit;
}

/* Where a new tracking record goes, and its NO. (INVOICE only).
   INVOICE: the first numbered row without a payee (the sheet keeps NO. 6-10
   ready), otherwise the first free row.
   REFUND: the first free row above the form links written below the table.
   Never returns a row that holds something. */
function nextTrackingRow(key, parsed) {
  const def = TABS[key];
  if (!def || def.kind !== "tracking") throw fail("unknown_tab", `“${key}” is not a tracking tab.`, 400);
  const slots = parsed && Array.isArray(parsed.slots) ? parsed.slots : [];
  const lastRow = parsed && parsed.lastRow ? parsed.lastRow : 1;
  const numbers = parsed && Array.isArray(parsed.rows) ? parsed.rows.map(r => toNumber(r.no)).filter(n => n !== null) : [];
  const slotNumbers = slots.map(s => s.no).filter(n => n !== null);
  const maxNo = Math.max(0, ...numbers, ...slotNumbers);
  if (key === "invoiceTracking") {
    const numbered = slots.find(s => s.no !== null);
    if (numbered) return { row: numbered.row, no: numbered.no };
    if (slots.length) return { row: slots[0].row, no: maxNo + 1 };
    const candidate = lastRow + 1;
    if (candidate > 500) throw fail("no_free_row", "The INVOICE tab has no free row. Add a row in the Google Sheet, then try again.", 409);
    return { row: candidate, no: maxNo + 1 };
  }
  if (slots.length) return { row: slots[0].row, no: null };
  if (parsed && parsed.labelRows && parsed.labelRows.length) {
    throw fail(
      "no_free_row",
      "The REFUND tab has no free row above the form links. In the Google Sheet, insert a row right below the table (right-click the row with “REQUEST FOR REFUND FORM” → Insert 1 row above), then try again.",
      409
    );
  }
  const candidate = lastRow + 1;
  if (candidate > 500) throw fail("no_free_row", "The REFUND tab has no free row. Add a row in the Google Sheet, then try again.", 409);
  return { row: candidate, no: null };
}

/* 0 -> A, 25 -> Z, 26 -> AA */
function colLetter(index) {
  let out = "";
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/* { range: "'INVOICE REQUESTS'!M2", values: [["PROCESSING"]] } */
function buildStatusWrite(key, parsed, row, status) {
  const def = TABS[key];
  if (!def) throw fail("unknown_tab", `Unknown tab "${key}".`, 400);
  return buildFieldWrite(key, parsed, row, def.statusField, status);
}

/* One cell of one row: { range, values } */
function buildFieldWrite(key, parsed, row, field, value) {
  const def = TABS[key];
  if (!def) throw fail("unknown_tab", `Unknown tab "${key}".`, 400);
  const rowNumber = Number(row);
  if (!Number.isInteger(rowNumber) || rowNumber < 2) throw fail("invalid_row", "Invalid row.", 400);
  const index = parsed.columns[field];
  if (index === undefined) throw fail("no_column", `The ${def.title} tab has no ${String(field).toUpperCase()} column.`, 502);
  return { range: `'${parsed.title.replace(/'/g, "''")}'!${colLetter(index)}${rowNumber}`, values: [[value]] };
}

function fieldValue(fields, key, fallback) {
  const value = fields && fields[key] !== undefined && fields[key] !== null ? fields[key] : fallback;
  return typeof value === "string" ? value.trim() : value;
}

/* One INVOICE record. */
function buildInvoiceRow(parsed, row, fields, existing, no) {
  const c = parsed.columns;
  // The TIN is an identifier: it is always stored as text, never parsed.
  const cell = (key, value, asText) => {
    const index = c[key];
    return index === undefined ? null : [index, value, asText ? true : false];
  };
  // An empty date keeps what the sheet already has, so a date the form cannot
  // show (text in another format) is never cleared by a save.
  const dateTyped = fieldValue(fields, "date", existing ? existing.dateIso : "");
  const date = dateTyped ? isoToUsDate(dateTyped) : (existing ? existing.date : "");
  const cells = [
    cell("no", existing ? (toNumber(existing.no) === null ? existing.no : toNumber(existing.no)) : no),
    cell("date", date),
    cell("payee", fieldValue(fields, "payee", existing ? existing.payee : "")),
    cell("company", fieldValue(fields, "company", existing ? existing.company : "")),
    cell("address", fieldValue(fields, "address", existing ? existing.address : "")),
    cell("tin", fieldValue(fields, "tin", existing ? existing.tin : ""), true),
    cell("lineOfBusiness", fieldValue(fields, "lineOfBusiness", existing ? existing.lineOfBusiness : "")),
    cell("program", fieldValue(fields, "program", existing ? existing.program : "")),
    cell("amount", fieldValue(fields, "amount", existing ? existing.amount : "")),
    cell("status", fieldValue(fields, "status", existing ? existing.status : "TO PROCESS")),
    cell("note", fieldValue(fields, "note", existing ? existing.note : ""))
  ].filter(Boolean);
  return writeFor(parsed.title, row, cells);
}

/* One REFUND record. 5%, REFUND AMOUNT and Column 9 are written as the
   sheet's own formulas, so they keep following AMOUNT and the fee. */
function buildRefundRow(parsed, row, fields, existing) {
  const c = parsed.columns;
  const cell = (key, value) => {
    const index = c[key];
    return index === undefined ? null : [index, value];
  };
  const amount = toNumber(fieldValue(fields, "amount", existing ? existing.amount : ""));
  if (amount === null) throw fail("invalid_amount", "Enter the amount paid as a number.", 400);
  const fee = toNumber(fieldValue(fields, "convenienceFee", existing ? existing.convenienceFeeNumber : CONVENIENCE_FEE));
  if (fee === null) throw fail("invalid_amount", "Enter the convenience fee as a number.", 400);
  if (c.amount === undefined || c.convenienceFee === undefined || c.refundAmount === undefined) {
    throw fail("no_columns", "The REFUND tab has no AMOUNT / CONVENIENCE FEE / REFUND AMOUNT columns.", 502);
  }
  const amountCol = colLetter(c.amount);
  const feeCol = colLetter(c.convenienceFee);
  const refundCol = colLetter(c.refundAmount);
  const cells = [
    cell("name", fieldValue(fields, "name", existing ? existing.name : "")),
    cell("program", fieldValue(fields, "program", existing ? existing.program : "")),
    cell("amount", amount),
    cell("fivePercent", `=${amountCol}${row}*0.05`),
    cell("convenienceFee", fee),
    cell("refundAmount", `=${amountCol}${row}-${feeCol}${row}`),
    cell("column9", `=${refundCol}${row}-${COLUMN_9_DEDUCTION}`),
    cell("status", fieldValue(fields, "status", existing ? existing.status : "TO ENDORSE")),
    cell("remarks", fieldValue(fields, "remarks", existing ? existing.remarks : "")),
    cell("note", fieldValue(fields, "note", existing ? existing.note : ""))
  ].filter(Boolean);
  return writeFor(parsed.title, row, cells);
}

/* cells: [[columnIndex, value, asText?], …] -> one A1 row range holding every
   value, plus the columns that must be stored as they are. */
function writeFor(title, row, cells) {
  if (!cells.length) throw fail("nothing_to_write", "The tab has no matching columns.", 502);
  const first = Math.min(...cells.map(([index]) => index));
  const last = Math.max(...cells.map(([index]) => index));
  const values = [];
  const rawColumns = [];
  for (let index = first; index <= last; index++) {
    const hit = cells.find(([col]) => col === index);
    values.push(hit ? hit[1] : "");
    if (hit && hit[2]) rawColumns.push(index - first);
  }
  return {
    range: `'${title.replace(/'/g, "''")}'!${colLetter(first)}${row}:${colLetter(last)}${row}`,
    values: [values],
    rawColumns
  };
}

/* Google parses what is written the way a user would type it, which turns the
   TIN "0005678850000" into the number 5678850000. Such cells are stored as-is
   instead. Returns the parts of a write: [{ range, values, raw }]. */
function needsRaw(value) {
  return typeof value === "string" && /^0\d+$/.test(value);
}

function colIndex(letters) {
  let n = 0;
  for (const ch of String(letters)) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function splitWrite(write) {
  const m = /^(.*)!([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(String(write && write.range));
  if (!m) return [{ range: write.range, values: write.values, raw: false }];
  const prefix = m[1];
  const first = colIndex(m[2]);
  const row = m[3];
  const cells = (write.values && write.values[0]) || [];
  const forced = new Set(write.rawColumns || []);
  const parts = [];
  let current = null;
  cells.forEach((value, offset) => {
    const raw = forced.has(offset) || needsRaw(value);
    if (!current || current.raw !== raw) {
      current = { raw, start: offset, values: [] };
      parts.push(current);
    }
    current.values.push(value);
  });
  return parts.map(part => {
    const a = colLetter(first + part.start);
    const b = colLetter(first + part.start + part.values.length - 1);
    return { range: `${prefix}!${a}${row}:${b}${row}`, values: [part.values], raw: part.raw };
  });
}

module.exports = {
  SHEET_ID,
  SHEET_URL,
  TABS,
  TAB_KEYS,
  CONVENIENCE_FEE,
  COLUMN_9_DEDUCTION,
  fail,
  text,
  normHeader,
  toNumber,
  urls,
  formatDate,
  formatDateTime,
  toIsoDate,
  isoToUsDate,
  resolveColumns,
  parseTab,
  footerLinks,
  buildData,
  resolveTabs,
  refundComputation,
  statusOptions,
  checkStatus,
  checkRemarks,
  nextTrackingRow,
  colLetter,
  buildStatusWrite,
  buildFieldWrite,
  buildInvoiceRow,
  buildRefundRow,
  needsRaw,
  splitWrite
};
