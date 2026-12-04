/* ==========================================================================
   CONTROL CENTER — Student Concerns e-mail (no dependencies)

   Sends as the Workspace mailbox in GOOGLE_SENDER_EMAIL (for example
   management@actinst.com) through the Gmail API: with the user's OAuth
   refresh token when it is set, otherwise with the service account that
   writes to the Sheet (legacy). The messages are automated notices:
   the From name says "No Reply" and the body asks the student not to reply.

   Environment (optional):
     GOOGLE_SENDER_EMAIL     mailbox the notices are sent from (required)
     CONCERNS_FROM_NAME      From display name
     CONCERNS_REPLY_TO       Reply-To header (left out when empty)
   ========================================================================== */

const crypto = require("crypto");
const google = require("./_google");

const FROM_NAME = String(process.env.CONCERNS_FROM_NAME || "ACTI Student Concerns (No Reply)").trim();
const REPLY_TO = String(process.env.CONCERNS_REPLY_TO || "").trim();
const MAX_ATTACHMENT_BYTES = 3 * 1024 * 1024;

const esc = (value) => String(value === null || value === undefined ? "" : value)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const b64 = (input) => Buffer.isBuffer(input) ? input.toString("base64") : Buffer.from(String(input), "utf8").toString("base64");
const wrap = (value) => value.replace(/(.{76})/g, "$1\r\n");

function headerValue(value) {
  const raw = String(value === null || value === undefined ? "" : value).replace(/[\r\n]+/g, " ").trim();
  if (!raw) return "";
  return /^[\x20-\x7E]*$/.test(raw) ? raw : `=?UTF-8?B?${Buffer.from(raw, "utf8").toString("base64")}?=`;
}

function address(name, email) {
  const mail = String(email || "").trim();
  const display = String(name || "").replace(/["\\]/g, "").trim();
  return display ? `${headerValue(display)} <${mail}>` : mail;
}

function asciiName(name) {
  return String(name || "attachment").replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_").slice(0, 120) || "attachment";
}

/* Builds the whole MIME message (plain text + HTML + optional attachments). */
function buildMime({ from, fromName, to, toName, subject, text, html, attachments = [], replyTo }) {
  const mixed = "ccmix" + crypto.randomBytes(10).toString("hex");
  const alt = "ccalt" + crypto.randomBytes(10).toString("hex");
  const headers = [
    `From: ${address(fromName, from)}`,
    `To: ${address(toName, to)}`,
    `Subject: ${headerValue(subject)}`,
    "MIME-Version: 1.0",
    "X-Mailer: ACTI Control Center"
  ];
  if (replyTo) headers.push(`Reply-To: ${replyTo}`);

  const parts = [];
  parts.push(
    `--${mixed}\r\nContent-Type: multipart/alternative; boundary="${alt}"\r\n\r\n` +
    `--${alt}\r\nContent-Type: text/plain; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(b64(text))}\r\n` +
    `--${alt}\r\nContent-Type: text/html; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(b64(html))}\r\n` +
    `--${alt}--\r\n`
  );
  for (const file of attachments) {
    const name = asciiName(file.name);
    parts.push(
      `--${mixed}\r\nContent-Type: ${file.mimeType}; name="${name}"\r\n` +
      `Content-Disposition: attachment; filename="${name}"\r\n` +
      `Content-Transfer-Encoding: base64\r\n\r\n${wrap(b64(file.content))}\r\n`
    );
  }
  return headers.join("\r\n") + "\r\n" +
    `Content-Type: multipart/mixed; boundary="${mixed}"\r\n\r\n` +
    parts.join("") + `--${mixed}--\r\n`;
}

function base64url(value) {
  return Buffer.from(value, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/* Returns { ok: true, id } or { ok: false, error, code? } — never throws.
   code: "gmail_not_configured" | "gmail_reauth_required" | (none) */
async function sendMail(message) {
  const from = google.senderEmail();
  if (!from) {
    return { ok: false, error: "E-mail is not connected (GOOGLE_SENDER_EMAIL is missing).", code: "gmail_not_configured" };
  }
  if (google.gmailMode() === "none") {
    return {
      ok: false,
      error: "E-mail is not connected (set GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET and GOOGLE_OAUTH_REFRESH_TOKEN).",
      code: "gmail_not_configured"
    };
  }
  try {
    const mime = buildMime({ ...message, from, fromName: FROM_NAME, replyTo: REPLY_TO });
    const sent = await google.gmailSend(base64url(mime));
    return { ok: true, id: sent.id };
  } catch (e) {
    const error = String(e && e.message ? e.message : e);
    const code = e && (e.code === "gmail_reauth_required" || e.code === "gmail_not_configured") ? e.code : "";
    return code ? { ok: false, error, code } : { ok: false, error };
  }
}

/* ---------- templates ---------- */

function shell(title, bodyHtml) {
  return `<!doctype html><html><body style="margin:0;background:#f4f7f9;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
<div style="max-width:560px;margin:24px auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
<div style="background:#0e90a2;color:#ffffff;padding:16px 22px;font-size:17px;font-weight:600;">ACTI Student Concerns</div>
<div style="padding:22px;font-size:14px;line-height:1.55;">
<h2 style="margin:0 0 12px;font-size:18px;">${title}</h2>
${bodyHtml}
</div>
<div style="padding:14px 22px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">
This is an automated message from ACTI, Inc. Please do not reply to this e-mail.
</div>
</div></body></html>`;
}

function detailsHtml(ticket) {
  const rows = [
    ["Ticket ID", ticket.ticketId],
    ["Concern", ticket.concerns],
    ["Submitted", ticket.submitted],
    ["Processing time", ticket.processingTime],
    ["Target date", ticket.targetDate]
  ].filter(r => r[1]);
  if (!rows.length) return "";
  return `<table style="border-collapse:collapse;margin:14px 0;font-size:14px;">${rows
    .map(([k, v]) => `<tr><td style="padding:4px 16px 4px 0;color:#64748b;">${k}</td><td style="padding:4px 0;font-weight:600;">${esc(v)}</td></tr>`)
    .join("")}</table>`;
}

function detailsText(ticket) {
  return [
    ["Ticket ID", ticket.ticketId],
    ["Concern", ticket.concerns],
    ["Submitted", ticket.submitted],
    ["Processing time", ticket.processingTime],
    ["Target date", ticket.targetDate]
  ].filter(r => r[1]).map(([k, v]) => `${k}: ${v}`).join("\n");
}

const greeting = (name) => `Hi ${String(name || "").trim() || "there"},`;

function acknowledgmentMail(ticket) {
  const subject = `We received your concern (${ticket.ticketId})`;
  const text = [
    greeting(ticket.student),
    "",
    "We received your concern and it is now queued for our staff. Keep your Ticket ID for reference.",
    "",
    detailsText(ticket),
    "",
    "We will send you another e-mail when there is an update.",
    "",
    "This is an automated message from ACTI, Inc. Please do not reply to this e-mail."
  ].join("\n");
  const html = shell("We received your concern", `
<p style="margin:0 0 10px;">${esc(greeting(ticket.student))}</p>
<p style="margin:0 0 10px;">We received your concern and it is now queued for our staff. Keep your Ticket ID for reference.</p>
${detailsHtml(ticket)}
<p style="margin:12px 0 0;">We will send you another e-mail when there is an update.</p>`);
  return { subject, text, html };
}

function needsMoreMail(ticket, uploadUrl) {
  const subject = `Action needed: more details for ${ticket.ticketId}`;
  const message = String(ticket.message || "").trim() || "We need more information before we can continue with your concern.";
  const text = [
    greeting(ticket.student),
    "",
    message,
    "",
    "Please send the needed proof using this link:",
    uploadUrl,
    "",
    "You may upload a photo, video or PDF (up to 3 MB), or paste a link to a file.",
    "",
    detailsText(ticket),
    "",
    "This is an automated message from ACTI, Inc. Please do not reply to this e-mail."
  ].join("\n");
  const html = shell("We need more information", `
<p style="margin:0 0 10px;">${esc(greeting(ticket.student))}</p>
<p style="margin:0 0 12px;white-space:pre-wrap;">${esc(message)}</p>
<p style="margin:0 0 14px;"><a href="${esc(uploadUrl)}" style="display:inline-block;background:#0e90a2;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600;">Upload your proof</a></p>
<p style="margin:0 0 4px;font-size:13px;color:#475569;">You may upload a photo, video or PDF (up to 3 MB), or paste a link to a file.</p>
${detailsHtml(ticket)}`);
  return { subject, text, html };
}

function resolvedMail(ticket, hasAttachment) {
  const subject = `Resolved: ${ticket.ticketId}`;
  const message = String(ticket.message || "").trim();
  const lines = [greeting(ticket.student), "", "Your concern has been resolved."];
  if (message) lines.push("", message);
  if (hasAttachment) lines.push("", "A picture is attached for your reference.");
  lines.push("", detailsText(ticket), "", "This is an automated message from ACTI, Inc. Please do not reply to this e-mail.");
  const text = lines.join("\n");
  const html = shell("Your concern has been resolved", `
<p style="margin:0 0 10px;">${esc(greeting(ticket.student))}</p>
<p style="margin:0 0 10px;">Your concern has been resolved.</p>
${message ? `<p style="margin:0 0 12px;white-space:pre-wrap;">${esc(message)}</p>` : ""}
${hasAttachment ? `<p style="margin:0 0 12px;">A picture is attached for your reference.</p>` : ""}
${detailsHtml(ticket)}`);
  return { subject, text, html };
}

module.exports = {
  MAX_ATTACHMENT_BYTES,
  buildMime,
  sendMail,
  acknowledgmentMail,
  needsMoreMail,
  resolvedMail
};
