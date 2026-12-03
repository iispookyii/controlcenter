/* ==========================================================================
   CONTROL CENTER — Student Concerns: "send more proof" link

   GET  /api/concerns/upload?ticket=...&token=...   -> what the student may see
   POST /api/concerns/upload  { ticket, token, file?, link? }

   The link is sent by e-mail when staff ask for more proof. It carries a
   signed token (HMAC of ticket id + expiry), so nobody can guess a link, and
   it needs no sign-in. The upload goes to the Google Drive proofs folder and
   the link is written back to the ticket's row in the sheet.

   Files are limited to 3 MB (photos, videos, PDF) to stay under the platform's
   request size limit; students may also paste a link instead.
   ========================================================================== */

const { json, preflight, readJson, logAudit } = require("./_lib");
const google = require("./_google");
const lib = require("./_concerns");
const concerns = require("./concerns");

const MAX_PROOFS_PER_TICKET = 10;

async function loadTicket(ticketId) {
  const title = await concerns.resolveWritableTab();
  const grid = await lib.readGrid(title);
  await lib.ensureColumns(title, grid, lib.MANAGED_COLUMNS);
  const row = lib.findTicketRow(grid, ticketId);
  return { title, grid, row };
}

module.exports = async (req, res) => {
  if (req.method === "OPTIONS") return preflight(res, "GET, POST, OPTIONS");
  res.setHeader("Cache-Control", "no-store");

  let ticketId = "";
  let token = "";
  let body = null;
  if (req.method === "GET") {
    try {
      const url = new URL(req.url || "/api/concerns/upload", "http://localhost");
      ticketId = lib.text(url.searchParams.get("ticket"));
      token = lib.text(url.searchParams.get("token"));
    } catch (_) { /* keep the empty values */ }
  } else if (req.method === "POST") {
    try { body = await readJson(req, 4.4 * 1024 * 1024); }
    catch (e) { return json(res, e.status || 400, { error: e.message }); }
    ticketId = lib.text(body.ticket);
    token = lib.text(body.token);
  } else {
    return json(res, 405, { error: "Method not allowed" });
  }

  if (!lib.verifyUploadToken(ticketId, token)) {
    return json(res, 403, { error: "This link is invalid or has expired." });
  }
  if (!google.isConfigured()) {
    return json(res, 503, { error: "Uploads are not connected yet. Please reply to the e-mail instead." });
  }

  let loaded;
  try { loaded = await loadTicket(ticketId); }
  catch (e) { return json(res, 502, { error: "The ticket could not be read. Please try again later." }); }
  const { title, grid, row } = loaded;
  if (!row) return json(res, 404, { error: "This ticket was not found." });
  const idx = grid.index;

  if (req.method === "GET") {
    const ticket = lib.ticketFromRow(row, grid);
    return json(res, 200, {
      ok: true,
      ticket: {
        ticketId: ticket.ticketId,
        status: ticket.status,
        concerns: ticket.concerns,
        message: ticket.message,
        submitted: ticket.submitted,
        proofReceived: !!lib.text(lib.cellOf(row, idx, "Proof Received"))
      }
    });
  }

  const file = lib.parseUpload(body.file);
  if (file instanceof Error) return json(res, 400, { error: file.message });
  const link = lib.text(body.link).slice(0, 500);
  if (!file && !link) return json(res, 400, { error: "Choose a file or paste a link." });
  if (link && !/^https?:\/\//i.test(link)) return json(res, 400, { error: "The link must start with http:// or https://." });

  const existing = lib.text(lib.cellOf(row, idx, "Additional Proof"));
  const already = existing.split(/\s+/).filter(u => /^https?:\/\//i.test(u)).length;
  if (already >= MAX_PROOFS_PER_TICKET) {
    return json(res, 429, { error: "You have already sent several proofs. Please wait for our reply." });
  }

  const parts = [];
  if (file) {
    try {
      const uploaded = await google.driveUpload({
        folderId: lib.DRIVE_FOLDER_ID,
        name: `${ticketId}-proof-${Date.now()}-${file.name}`,
        mimeType: file.mimeType,
        content: file.content
      });
      await google.driveMakePublic(uploaded.id).catch(() => {});
      parts.push(uploaded.url);
    } catch (e) {
      return json(res, 502, { error: "The file could not be uploaded. Please try again." });
    }
  }
  if (link) parts.push(link);

  const now = lib.nowWall();
  const stamp = lib.fmtStamp(now);
  const updates = {
    "Additional Proof": [existing, ...parts].filter(Boolean).join("\n"),
    "Proof Received": stamp,
    "Status Updated": stamp
  };
  if (lib.text(lib.cellOf(row, idx, "Status")) === lib.STATUS_NEEDS_INFO) {
    updates["Status"] = lib.STATUS_ON_PROCESS; // the wait is over: back to the staff
    // the countdown resumes with the business days that were left when it was paused
    const paused = lib.toDate(lib.cellOf(row, idx, lib.SLA_PAUSED));
    const target = lib.toDate(lib.cellOf(row, idx, "Target Date"));
    if (paused && target) {
      const left = Math.max(0, lib.businessDaysBetween(paused, target));
      updates["Target Date"] = lib.fmtDate(lib.addBusinessDays(now, left));
    }
    updates[lib.SLA_PAUSED] = "";
  }
  try { await lib.writeCells(title, idx, row.rowNumber, updates); }
  catch (e) { return json(res, 502, { error: "The ticket could not be updated. Please try again later." }); }

  await logAudit(null, "concern_proof_received", ticketId, parts.join(" "));
  return json(res, 200, { ok: true, files: parts });
};

/* Drive can be slow on a cold start */
module.exports.config = { maxDuration: 30 };
