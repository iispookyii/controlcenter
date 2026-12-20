/* ==========================================================================
   CONTROL CENTER — Student Concerns: "send more proof" link

   GET  /api/concerns/upload?ticket=...&token=...   -> what the student may see
   POST /api/concerns/upload  { ticket, token, file?, link?, message? }
   POST /api/concerns/upload  { ticket, token, action: "start", file: { name, type, size } }
   POST /api/concerns/upload  { ticket, token, action: "chunk", uploadUri, data, start, total, link?, message? }

   The link is sent by e-mail when staff ask for more proof. It carries a
   signed token (HMAC of ticket id + expiry), so nobody can guess a link, and
   it needs no sign-in. The upload goes to the Google Drive proofs folder and
   the link is written back to the ticket's row in the sheet.

   Files: photos, videos, PDF and Office documents (Word, Excel, PowerPoint),
   up to 25 MB. A file of up to 3 MB travels in the request itself; a bigger
   one is opened as an upload session and sent in 2 MB parts, because one
   request cannot carry more than 4.5 MB. Students may also paste a link
   instead, and may write a message for the staff (kept on the ticket, with
   the time it was sent).
   ========================================================================== */

const { json, preflight, readJson, logAudit } = require("./_lib");
const google = require("./_google");
const lib = require("./_concerns");
const concerns = require("./concerns");
const mailer = require("./_mailer");

const MAX_PROOFS_PER_TICKET = 10;
const MAX_MESSAGES_PER_TICKET = 10;
const MAX_MESSAGE_CHARS = 1000;

async function loadTicket(ticketId) {
  const title = await concerns.resolveWritableTab();
  const grid = await lib.readGrid(title);
  await lib.ensureColumns(title, grid, lib.MANAGED_COLUMNS);
  const row = lib.findTicketRow(grid, ticketId);
  return { title, grid, row };
}

/* What Google itself said, short enough to show the student */
function googleReason(e) {
  return String(e && (e.googleMessage || e.message) || e).replace(/\s+/g, " ").trim().slice(0, 240);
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
      },
      limits: {
        maxBytes: lib.UPLOAD_MAX_BYTES,
        inlineBytes: lib.UPLOAD_INLINE_MAX_BYTES,
        chunkBytes: lib.UPLOAD_CHUNK_BYTES
      }
    });
  }

  const action = lib.text(body.action) || "send";
  if (action !== "send" && action !== "start" && action !== "chunk") {
    return json(res, 400, { error: "Unknown action" });
  }

  const existing = lib.text(lib.cellOf(row, idx, "Additional Proof"));
  const already = existing.split(/\s+/).filter(u => /^https?:\/\//i.test(u)).length;
  const tooManyProofs = () => json(res, 429, { error: "You have already sent several proofs. Please wait for our reply." });

  const link = lib.text(body.link).slice(0, 500);
  // what the student wrote for the staff: line breaks stay, control characters do not
  const message = lib.text(body.message)
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .slice(0, MAX_MESSAGE_CHARS);
  if (link && !/^https?:\/\//i.test(link)) return json(res, 400, { error: "The link must start with http:// or https://." });

  const replies = lib.text(lib.cellOf(row, idx, lib.STUDENT_REPLY));
  const replyCount = replies.split("\n").filter(line => /^\[\d{4}-\d{2}-\d{2} /.test(line)).length;
  if (message && replyCount >= MAX_MESSAGES_PER_TICKET) {
    return json(res, 429, { error: "You have already sent several messages. Please wait for our reply." });
  }
  // A request that would be refused anyway uploads nothing.
  if (already >= MAX_PROOFS_PER_TICKET && (action === "chunk" || link || body.file)) return tooManyProofs();

  // A big file: Google opens the upload, the browser sends the parts.
  if (action === "start") {
    const meta = lib.checkUploadMeta(body.file);
    if (meta instanceof Error) return json(res, 400, { error: meta.message });
    if (already >= MAX_PROOFS_PER_TICKET) return tooManyProofs();
    try {
      const uploadUri = await google.driveUploadStart({
        folderId: lib.DRIVE_FOLDER_ID,
        name: `${ticketId}-proof-${Date.now()}-${meta.name}`,
        mimeType: meta.mimeType,
        size: meta.size
      });
      return json(res, 200, { ok: true, uploadUri, chunkSize: lib.UPLOAD_CHUNK_BYTES });
    } catch (e) {
      console.error(`[concerns-upload] Drive upload could not start for ${ticketId}: ${e && e.stack ? e.stack : e}`);
      return json(res, 502, { error: `The file could not be uploaded (${googleReason(e)}). Please try again.` });
    }
  }

  let fileUrl = "";
  if (action === "chunk") {
    const part = lib.parseChunk(body.data, body.start, body.total);
    if (part instanceof Error) return json(res, 400, { error: part.message });
    let uploaded;
    try {
      uploaded = await google.driveUploadChunk({ uri: body.uploadUri, content: part.content, start: part.start, total: part.total });
    } catch (e) {
      console.error(`[concerns-upload] Drive upload failed for ${ticketId}: ${e && e.stack ? e.stack : e}`);
      return json(res, 502, { error: `The file could not be uploaded (${googleReason(e)}). Please try again.` });
    }
    if (!uploaded.done) {
      return json(res, 200, { ok: true, done: false, received: part.start + part.content.length });
    }
    await google.driveMakePublic(uploaded.file.id).catch(() => {});
    fileUrl = uploaded.file.url;
  } else {
    const file = lib.parseUpload(body.file);
    if (file instanceof Error) return json(res, 400, { error: file.message });
    if (file) {
      try {
        const uploaded = await google.driveUpload({
          folderId: lib.DRIVE_FOLDER_ID,
          name: `${ticketId}-proof-${Date.now()}-${file.name}`,
          mimeType: file.mimeType,
          content: file.content
        });
        await google.driveMakePublic(uploaded.id).catch(() => {});
        fileUrl = uploaded.url;
      } catch (e) {
        // what Google said, so the staff can fix it (for example: the Drive API is not enabled)
        console.error(`[concerns-upload] Drive upload failed for ${ticketId}: ${e && e.stack ? e.stack : e}`);
        return json(res, 502, { error: `The file could not be uploaded (${googleReason(e)}). Please try again.` });
      }
    }
  }

  const parts = [fileUrl, link].filter(Boolean);
  if (!parts.length && !message) return json(res, 400, { error: "Choose a file, paste a link, or write a message." });

  const now = lib.nowWall();
  const stamp = lib.fmtStamp(now);
  const updates = {};
  if (parts.length) {
    updates["Additional Proof"] = [existing, ...parts].filter(Boolean).join("\n");
    updates["Proof Received"] = stamp;
    updates["Status Updated"] = stamp;
  }
  // a message alone does not end the wait for the proof
  if (message) updates[lib.STUDENT_REPLY] = [replies, `[${stamp}] ${message}`].filter(Boolean).join("\n");
  if (parts.length && lib.text(lib.cellOf(row, idx, "Status")) === lib.STATUS_NEEDS_INFO) {
    updates["Status"] = lib.STATUS_ON_PROCESS; // the wait is over: back to the staff
    // the student was told on this page that the proof arrived: no status
    // e-mail follows for a status the system itself set
    updates["Last Notified Status"] = lib.STATUS_ON_PROCESS;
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

  if (parts.length) await logAudit(null, "concern_proof_received", ticketId, parts.join(" "));
  if (message) await logAudit(null, "concern_student_message", ticketId, message);

  // The office is told at once, so nobody has to keep the dashboard open. The
  // student's answer is already saved: a notice that cannot be sent is only logged.
  try {
    const ticket = lib.ticketFromRow(row, grid);
    const notice = mailer.staffReplyMail(ticket, { files: parts, message, status: updates["Status"] || ticket.status });
    const sent = await mailer.sendMail({ to: notice.to, subject: notice.subject, text: notice.text, html: notice.html });
    if (!sent.ok) console.error(`[concerns-upload] The staff notice for ${ticketId} was not sent: ${sent.error}`);
  } catch (e) {
    console.error(`[concerns-upload] The staff notice for ${ticketId} could not be prepared: ${e && e.stack ? e.stack : e}`);
  }
  return json(res, 200, { ok: true, done: true, files: parts, message: !!message });
};

/* Drive can be slow on a cold start */
module.exports.config = { maxDuration: 30 };
