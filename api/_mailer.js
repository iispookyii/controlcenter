/* ==========================================================================
   CONTROL CENTER — Student Concerns e-mail (no dependencies)

   Sends as the Workspace mailbox in GOOGLE_SENDER_EMAIL (for example
   management@actinst.com) through the Gmail API: with the user's OAuth
   refresh token when it is set, otherwise with the service account that
   writes to the Sheet (legacy). The messages are automated notices:
   the From name says "No Reply" and the body asks the student not to reply.

   The words of the three notices are data (DEFAULT_TEMPLATES below). The
   "Email Templates" menu edits them and stores the result in the database
   (collection "concerns_templates"); the layout stays here, so nothing a
   staff member types can break the e-mail or inject HTML.

   Environment (optional):
     GOOGLE_SENDER_EMAIL     mailbox the notices are sent from (required)
     CONCERNS_FROM_NAME      From display name
     CONCERNS_REPLY_TO       Reply-To header (left out when empty)
   ========================================================================== */

const crypto = require("crypto");
const google = require("./_google");
const store = require("./store");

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

/* The layout: a teal header, the text, and the grey footer bar. */
function shell(title, bodyHtml, footer) {
  const bar = footer
    ? `<div style="padding:14px 22px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">
${esc(footer)}
</div>`
    : "";
  return `<!doctype html><html><body style="margin:0;background:#f4f7f9;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
<div style="max-width:560px;margin:24px auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
<div style="background:#0e90a2;color:#ffffff;padding:16px 22px;font-size:17px;font-weight:600;">ACTI Student Concerns</div>
<div style="padding:22px;font-size:14px;line-height:1.55;">
<h2 style="margin:0 0 12px;font-size:18px;">${title}</h2>
${bodyHtml}
</div>
${bar}
</div></body></html>`;
}

const DETAIL_ROWS = [
  ["Ticket ID", "ticketId"],
  ["Concern", "concerns"],
  ["Submitted", "submitted"],
  ["Processing time", "processingTime"],
  ["Target date", "targetDate"]
];

function detailsHtml(ticket) {
  const rows = DETAIL_ROWS.map(([label, key]) => [label, ticket[key]]).filter(r => r[1]);
  if (!rows.length) return "";
  return `<table style="border-collapse:collapse;margin:14px 0;font-size:14px;">${rows
    .map(([k, v]) => `<tr><td style="padding:4px 16px 4px 0;color:#64748b;">${k}</td><td style="padding:4px 0;font-weight:600;">${esc(v)}</td></tr>`)
    .join("")}</table>`;
}

function detailsText(ticket) {
  return DETAIL_ROWS.map(([label, key]) => [label, ticket[key]]).filter(r => r[1]).map(([k, v]) => `${k}: ${v}`).join("\n");
}

/* ---------- editable text ---------- */

const TEMPLATE_IDS = ["acknowledgment", "needs_more", "resolved"];
const COLLECTION = "concerns_templates";

const DEFAULT_TEMPLATES = {
  acknowledgment: {
    subject: "We received your concern ({{ticket_id}})",
    heading: "We received your concern",
    body: "Hi {{student}},\n\nWe received your concern and it is now queued for our staff. Keep your Ticket ID for reference.",
    buttonLabel: "",
    hint: "",
    attachmentNote: "",
    closing: "We will send you another e-mail when there is an update.",
    footer: "This is an automated message from ACTI, Inc. Please do not reply to this e-mail.",
    showDetails: true
  },
  needs_more: {
    subject: "Action needed: more details for {{ticket_id}}",
    heading: "We need more information",
    body: "Hi {{student}},\n\n{{message}}",
    buttonLabel: "Upload your proof",
    hint: "You may upload a photo, video or PDF (up to 3 MB), or paste a link to a file.",
    attachmentNote: "",
    closing: "",
    footer: "This is an automated message from ACTI, Inc. Please do not reply to this e-mail.",
    showDetails: true
  },
  resolved: {
    subject: "Resolved: {{ticket_id}}",
    heading: "Your concern has been resolved",
    body: "Hi {{student}},\n\nYour concern has been resolved.\n\n{{message}}",
    buttonLabel: "",
    hint: "",
    attachmentNote: "A picture is attached for your reference.",
    closing: "",
    footer: "This is an automated message from ACTI, Inc. Please do not reply to this e-mail.",
    showDetails: true
  }
};

/* Longest accepted text per field, and the e-mail a field belongs to when it
   only makes sense for one of them (there is no upload link in the others). */
const TEXT_FIELDS = {
  subject: 200,
  heading: 150,
  body: 6000,
  buttonLabel: 80,
  hint: 300,
  attachmentNote: 300,
  closing: 500,
  footer: 300
};
const FIELD_ONLY = { buttonLabel: "needs_more", attachmentNote: "resolved" };
const REQUIRED_FIELDS = ["subject", "body"];
const FIELD_LABELS = {
  subject: "Subject",
  heading: "Heading",
  body: "Message",
  buttonLabel: "Button label",
  hint: "Note under the button",
  attachmentNote: "Note when a picture is attached",
  closing: "Closing line",
  footer: "Footer",
  showDetails: "Ticket details table"
};

/* What {{placeholders}} mean, shown next to the editor. */
const PLACEHOLDERS = [
  ["{{student}}", "Student's full name"],
  ["{{ticket_id}}", "Ticket ID"],
  ["{{concern}}", "Concern category"],
  ["{{submitted}}", "Date and time submitted"],
  ["{{processing_time}}", "Processing time"],
  ["{{target_date}}", "Target date"],
  ["{{message}}", "Staff's message (Needs more info, Resolved)"],
  ["{{upload_url}}", "Proof upload link (Needs more info)"]
];

/* Returns the clean template, or throws an Error whose message can be shown.
   strict: every field must be valid and Subject / Message must not be empty.
   Not strict (preview): a missing field falls back to the default text. */
function sanitizeTemplate(id, input, options = {}) {
  const base = DEFAULT_TEMPLATES[id];
  if (!base) throw new Error("Unknown e-mail template.");
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("The template must be an object.");

  const strict = options.strict !== false;
  const out = {};
  for (const field of Object.keys(TEXT_FIELDS)) {
    if (FIELD_ONLY[field] && FIELD_ONLY[field] !== id) { out[field] = ""; continue; }
    const raw = input[field];
    if (raw === undefined || raw === null) { out[field] = strict ? "" : base[field]; continue; }
    if (typeof raw !== "string") throw new Error(`${FIELD_LABELS[field]} must be text.`);
    const value = raw.replace(/\r\n?/g, "\n").trim();
    if (value.length > TEXT_FIELDS[field]) {
      throw new Error(`${FIELD_LABELS[field]} is too long (maximum ${TEXT_FIELDS[field]} characters).`);
    }
    out[field] = value;
  }
  if (input.showDetails !== undefined && typeof input.showDetails !== "boolean") {
    throw new Error(`${FIELD_LABELS.showDetails} must be on or off.`);
  }
  out.showDetails = input.showDetails === undefined ? base.showDetails : input.showDetails;

  if (strict) {
    for (const field of REQUIRED_FIELDS) {
      if (!out[field]) throw new Error(`${FIELD_LABELS[field]} cannot be empty.`);
    }
  }
  return out;
}

/* The stored text when there is a valid one, otherwise the default. A database
   that cannot be reached must never stop an e-mail: the default goes out. */
async function getTemplate(id) {
  const base = DEFAULT_TEMPLATES[id];
  if (!base) throw new Error(`Unknown e-mail template: ${id}`);
  let record = null;
  try { record = await store.get(COLLECTION, id); }
  catch (_) { return { ...base }; }
  if (!record || !record.template) return { ...base };
  try { return sanitizeTemplate(id, record.template); }
  catch (_) { return { ...base }; }
}

/* {{name}} -> the ticket's value. A name that is not a placeholder stays as
   typed, so a typo is visible in the preview instead of silently vanishing. */
function fill(value, vars) {
  return String(value === null || value === undefined ? "" : value)
    .replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (match, key) =>
      Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key] === null || vars[key] === undefined ? "" : vars[key]) : match);
}

function paragraphs(text) {
  return String(text || "").split(/\n{2,}/).map(p => p.trim()).filter(Boolean);
}

/* Builds { subject, text, html } for one ticket. Every value is escaped here,
   after the placeholders are filled. */
function render(id, ticket, template, extra = {}) {
  const base = DEFAULT_TEMPLATES[id];
  if (!base) throw new Error(`Unknown e-mail template: ${id}`);
  const tpl = template || base;
  const vars = {
    student: ticket.student,
    ticket_id: ticket.ticketId,
    concern: ticket.concerns,
    submitted: ticket.submitted,
    processing_time: ticket.processingTime,
    target_date: ticket.targetDate,
    message: extra.message || "",
    upload_url: extra.uploadUrl || ""
  };
  const hasAttachment = !!extra.hasAttachment;

  const subject = fill(tpl.subject, vars).trim() || fill(base.subject, vars);
  const heading = fill(tpl.heading, vars).trim() || base.heading;
  const body = paragraphs(fill(tpl.body, vars));
  const button = tpl.buttonLabel && vars.upload_url ? { label: fill(tpl.buttonLabel, vars), url: vars.upload_url } : null;
  const hint = fill(tpl.hint, vars).trim();
  const note = hasAttachment ? fill(tpl.attachmentNote, vars).trim() : "";
  const closing = fill(tpl.closing, vars).trim();
  const footer = fill(tpl.footer, vars).trim();
  const details = tpl.showDetails ? detailsText(ticket) : "";

  const text = [
    ...body,
    button ? `Please send the needed proof using this link:\n${button.url}` : "",
    hint,
    note,
    details,
    closing,
    footer
  ].filter(Boolean).join("\n\n");

  // the footer is the grey bar under the text, as before
  const html = shell(esc(heading), [
    ...body.map(p => `<p style="margin:0 0 10px;white-space:pre-wrap;">${esc(p)}</p>`),
    button ? `<p style="margin:0 0 14px;"><a href="${esc(button.url)}" style="display:inline-block;background:#0e90a2;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600;">${esc(button.label)}</a></p>` : "",
    hint ? `<p style="margin:0 0 4px;font-size:13px;color:#475569;">${esc(hint)}</p>` : "",
    note ? `<p style="margin:0 0 12px;">${esc(note)}</p>` : "",
    tpl.showDetails ? detailsHtml(ticket) : "",
    closing ? `<p style="margin:12px 0 0;">${esc(closing)}</p>` : ""
  ].join(""), footer);

  return { subject, text, html };
}

const NEEDS_MORE_FALLBACK = "We need more information before we can continue with your concern.";

/* The three notices. `template` overrides the stored text (used by the preview). */
async function acknowledgmentMail(ticket, template) {
  return render("acknowledgment", ticket, template || await getTemplate("acknowledgment"));
}

async function needsMoreMail(ticket, uploadUrl, template) {
  const message = String(ticket.message || "").trim() || NEEDS_MORE_FALLBACK;
  return render("needs_more", ticket, template || await getTemplate("needs_more"), { message, uploadUrl });
}

async function resolvedMail(ticket, hasAttachment, template) {
  const message = String(ticket.message || "").trim();
  return render("resolved", ticket, template || await getTemplate("resolved"), { message, hasAttachment });
}

/* What the editor shows: the same renderer, with a sample ticket. */
const SAMPLE_TICKET = {
  ticketId: "TKT-2026-0001",
  student: "Maria Santos",
  concerns: "Request for Transcript of Records (TOR)",
  submitted: "Dec 4, 2026, 12:04 PM",
  processingTime: "3 working days",
  targetDate: "Dec 9, 2026"
};
const SAMPLE_EXTRA = {
  acknowledgment: {},
  needs_more: {
    message: "Please upload a clear photo of your registration form and a valid ID so we can verify your request.",
    uploadUrl: "https://controlcenter.acti.ph/upload.html?t=TKT-2026-0001&s=sample-signature"
  },
  resolved: {
    message: "Your Transcript of Records is ready for pickup at the Registrar's Office. Please bring your ID.",
    hasAttachment: true
  }
};

function previewMail(id, template) {
  return render(id, SAMPLE_TICKET, template, SAMPLE_EXTRA[id]);
}

module.exports = {
  MAX_ATTACHMENT_BYTES,
  buildMime,
  sendMail,
  COLLECTION,
  TEMPLATE_IDS,
  DEFAULT_TEMPLATES,
  TEXT_FIELDS,
  FIELD_LABELS,
  PLACEHOLDERS,
  sanitizeTemplate,
  getTemplate,
  render,
  previewMail,
  acknowledgmentMail,
  needsMoreMail,
  resolvedMail
};
