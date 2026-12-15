/* ==========================================================================
   CONTROL CENTER — Student Invoices & Refunds
   GET  /api/billing             -> the four tabs of the Google Sheet, parsed
   GET  /api/billing?refresh=1   -> bypass the short cache
   POST /api/billing             -> staff actions
            { action: "set_status",   tab, row, status, remarks? }
            { action: "save_invoice", row?, fields, requestRow?, requestStatus? }
            { action: "save_refund",  row?, fields, requestRow?, requestStatus? }

   The Google Sheet "REFUND AND INVOICE REQUEST" is the record: the form
   answers (INVOICE REQUESTS / REFUND REQUESTS) and the tracking tables the
   staff encode them into (INVOICE / REFUND). This route reads those tabs with
   the service account and writes the status cells and tracking rows the
   dashboard changes. api/_billing.js holds the layout and the pure helpers.

   Environment (all optional):
     BILLING_SHEET_ID   spreadsheet id (defaults to the ACTI sheet)

   The sheet must be shared with the service account as Editor.
   ========================================================================== */

const { json, preflight, requireModule, readJson, logAudit } = require("./_lib");
const google = require("./_google");
const lib = require("./_billing");

const SHEET_ID = String(process.env.BILLING_SHEET_ID || lib.SHEET_ID).trim();
const CACHE_MS = 20 * 1000;

/* Warm serverless instances reuse this */
let cache = { data: null, at: 0 };

function serviceAccount() {
  const cred = google.credentials();
  return cred ? cred.email : "";
}

function shareHint() {
  const email = serviceAccount();
  return email
    ? `Share the Google Sheet with ${email} as Editor, then press Refresh.`
    : "The Google service account is not configured on the server.";
}

/* 401 / 403 / 404 from the Sheets API all mean "this account cannot open the
   sheet": it was never shared with the service account, or the id is wrong. */
function mapGoogleError(e, what) {
  const status = e && e.status;
  if (status === 401 || status === 403 || status === 404) {
    return lib.fail(
      "sheet_not_shared",
      `The Control Center cannot open the Google Sheet (${(e && (e.googleMessage || e.message)) || "no access"}). ${shareHint()}`,
      403
    );
  }
  return lib.fail("upstream", `${what}: ${(e && (e.googleMessage || e.message)) || "Google Sheets error"}`, 502);
}

async function readTabs() {
  let meta;
  try { meta = await google.sheetsMeta(SHEET_ID); }
  catch (e) { throw mapGoogleError(e, "Google Sheets"); }
  return lib.resolveTabs(meta);
}

async function readValues(title, range) {
  try { return await google.sheetsRead(SHEET_ID, title, range); }
  catch (e) { throw mapGoogleError(e, "Google Sheets"); }
}

async function readAll() {
  const tabs = await readTabs();
  const values = {};
  await Promise.all(lib.TAB_KEYS.map(async key => {
    values[key] = await readValues(tabs[key].title, lib.TABS[key].range);
  }));
  const data = lib.buildData({ tabs, values });
  data.sheetId = SHEET_ID;
  return data;
}

async function readTab(key) {
  const tabs = await readTabs();
  const parsed = lib.parseTab(key, await readValues(tabs[key].title, lib.TABS[key].range));
  parsed.title = tabs[key].title;
  return parsed;
}

/* Typed cells (dates, numbers, formulas) and cells that must stay text (a TIN
   that starts with zeros) are sent in two batches. */
async function writeCells(writes) {
  const parts = writes.flatMap(lib.splitWrite);
  const plain = ({ range, values }) => ({ range, values });
  const typed = parts.filter(p => !p.raw).map(plain);
  const raw = parts.filter(p => p.raw).map(plain);
  try {
    if (typed.length) await google.sheetsBatchWrite(SHEET_ID, typed, "USER_ENTERED");
    if (raw.length) await google.sheetsBatchWrite(SHEET_ID, raw, "RAW");
  } catch (e) {
    throw mapGoogleError(e, "Saving to the Google Sheet failed");
  }
}

function findRow(parsed, row, what) {
  const number = Number(row);
  const hit = parsed.rows.find(r => r.row === number);
  if (!hit) throw lib.fail("invalid_row", `That ${what} is no longer in the sheet. Press Refresh and try again.`, 409);
  return hit;
}

/* Optional second write: the status of the request the record was encoded from. */
async function requestStatusWrite(requestTab, body) {
  if (body.requestRow === undefined || body.requestRow === null || body.requestRow === "") return null;
  if (body.requestStatus === undefined || body.requestStatus === null || body.requestStatus === "") return null;
  const parsed = await readTab(requestTab);
  findRow(parsed, body.requestRow, "request");
  const status = lib.checkStatus(requestTab, body.requestStatus);
  return lib.buildStatusWrite(requestTab, parsed, body.requestRow, status);
}

async function setStatus(body) {
  const key = String(body.tab || "");
  if (!lib.TABS[key]) throw lib.fail("unknown_tab", "Unknown tab.", 400);
  const status = lib.checkStatus(key, body.status);
  const parsed = await readTab(key);
  findRow(parsed, body.row, "row");
  const writes = [lib.buildStatusWrite(key, parsed, body.row, status)];
  if (key === "refundTracking" && body.remarks !== undefined && body.remarks !== null) {
    writes.push(lib.buildFieldWrite(key, parsed, body.row, lib.TABS[key].remarksField, lib.checkRemarks(body.remarks)));
  }
  await writeCells(writes);
  return { tab: key, row: Number(body.row), status };
}

async function saveInvoice(body) {
  const parsed = await readTab("invoiceTracking");
  const fields = body.fields && typeof body.fields === "object" ? body.fields : {};
  const editing = body.row !== undefined && body.row !== null && body.row !== "";
  let row;
  let no = null;
  let existing = null;
  if (editing) {
    existing = findRow(parsed, body.row, "invoice");
    row = existing.row;
    no = existing.no;
  } else {
    const next = lib.nextTrackingRow("invoiceTracking", parsed);
    row = next.row;
    no = next.no;
  }
  const status = fields.status === undefined || fields.status === null || fields.status === ""
    ? (existing ? existing.status : "TO PROCESS")
    : lib.checkStatus("invoiceTracking", fields.status);
  const writes = [lib.buildInvoiceRow(parsed, row, { ...fields, status }, existing, no)];
  const requestWrite = await requestStatusWrite("invoiceRequests", body);
  if (requestWrite) writes.push(requestWrite);
  await writeCells(writes);
  return { tab: "invoiceTracking", row, no: String(no === null ? "" : no), created: !editing };
}

async function saveRefund(body) {
  const parsed = await readTab("refundTracking");
  const fields = body.fields && typeof body.fields === "object" ? body.fields : {};
  const editing = body.row !== undefined && body.row !== null && body.row !== "";
  let row;
  let existing = null;
  if (editing) {
    existing = findRow(parsed, body.row, "refund");
    row = existing.row;
  } else {
    row = lib.nextTrackingRow("refundTracking", parsed).row;
  }
  const status = fields.status === undefined || fields.status === null || fields.status === ""
    ? (existing ? existing.status : "TO ENDORSE")
    : lib.checkStatus("refundTracking", fields.status);
  const remarks = fields.remarks === undefined || fields.remarks === null
    ? (existing ? existing.remarks : "")
    : lib.checkRemarks(fields.remarks);
  const writes = [lib.buildRefundRow(parsed, row, { ...fields, status, remarks }, existing)];
  const requestWrite = await requestStatusWrite("refundRequests", body);
  if (requestWrite) writes.push(requestWrite);
  await writeCells(writes);
  return { tab: "refundTracking", row, created: !editing };
}

const ACTIONS = { set_status: setStatus, save_invoice: saveInvoice, save_refund: saveRefund };

module.exports = async (req, res) => {
  if (req.method === "OPTIONS") return preflight(res, "GET, POST, OPTIONS");

  const check = await requireModule(req, "invoice");
  if (!check.ok) return json(res, check.status, { error: check.error, detail: check.detail });

  if (!google.isConfigured()) {
    return json(res, 503, {
      error: "The Google service account is not configured, so the Student Invoices & Refunds sheet cannot be read.",
      code: "not_configured"
    });
  }

  if (req.method === "GET") {
    const refresh = /[?&]refresh=1(&|$)/.test(String(req.url || ""));
    try {
      if (!refresh && cache.data && Date.now() - cache.at < CACHE_MS) {
        return json(res, 200, { ok: true, data: cache.data, cached: true });
      }
      const data = await readAll();
      cache = { data, at: Date.now() };
      return json(res, 200, { ok: true, data });
    } catch (e) {
      return json(res, e.status || 500, { error: e.message, code: e.code || "error", serviceAccount: serviceAccount() });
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
    const result = await run(body);
    cache = { data: null, at: 0 }; // the sheet changed: the next GET reads it again
    await logAudit(
      check.user,
      `billing_${action}`,
      `${result.tab} row ${result.row}`,
      action === "set_status" ? `Status: ${result.status}` : (result.created ? "Encoded a new record" : "Updated a record")
    );
    return json(res, 200, { ok: true, ...result });
  } catch (e) {
    return json(res, e.status || 500, { error: e.message, code: e.code || "error", serviceAccount: serviceAccount() });
  }
};
