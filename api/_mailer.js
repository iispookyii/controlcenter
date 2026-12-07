/* ==========================================================================
   CONTROL CENTER — Student Concerns e-mail (no dependencies)

   Sends as the Workspace mailbox in GOOGLE_SENDER_EMAIL (for example
   management@actinst.com) through the Gmail API: with the user's OAuth
   refresh token when it is set, otherwise with the service account that
   writes to the Sheet (legacy).

   Six notices, laid out like the approved sample: seal, company name, teal
   rule, greeting, heading, the ticket number, the status, the message, the
   concerns with their sub-categories and processing times, the ticket
   details and the footer.

     acknowledgment  student   a new answer became a ticket
     pending         student   status update: Pending
     needs_more      student   status update: Needs More Proof/Details
                              (carries the private upload link)
     on_process      student   status update: On-Process
     resolved        student   status update: Resolved
     new_ticket      staff     a new ticket for the assigned staff

   Two more fixed notices: staffReplyMail tells the office when a student
   sends proof or a message from the upload page, and overdueMail warns the
   staff that a concern passed its target date.

   The words of every notice are data (DEFAULT_TEMPLATES below). The "E-mail
   Templates" tab edits them and stores the result in the database (collection
   "concerns_templates"); the layout stays here, so nothing a staff member
   types can break the e-mail or inject HTML.

   Environment (optional):
     GOOGLE_SENDER_EMAIL     mailbox the notices are sent from (required)
     CONCERNS_FROM_NAME      From display name
     CONCERNS_REPLY_TO       Reply-To header (left out when empty)
     CONCERNS_LOGO_URL       seal in the header (default: the site's own file)
   ========================================================================== */

const crypto = require("crypto");
const google = require("./_google");
const store = require("./_store");
const lib = require("./_concerns");

const FROM_NAME = String(process.env.CONCERNS_FROM_NAME || "ACTI Student Support Team").trim();
const REPLY_TO = String(process.env.CONCERNS_REPLY_TO || "").trim();
const MAX_ATTACHMENT_BYTES = 3 * 1024 * 1024;

const esc = (value) => String(value === null || value === undefined ? "" : value)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const text = (value) => String(value === null || value === undefined ? "" : value).trim();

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
function buildMime({ from, fromName, to, toName, subject, text: plain, html, attachments = [], replyTo }) {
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
    `--${alt}\r\nContent-Type: text/plain; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(b64(plain))}\r\n` +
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
   code: "gmail_not_configured" | "gmail_reauth_required" | "gmail_unauthorized" | (none) */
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
    const code = e && ["gmail_reauth_required", "gmail_not_configured", "gmail_unauthorized"].includes(e.code) ? e.code : "";
    return code ? { ok: false, error, code } : { ok: false, error };
  }
}

/* ---------- layout ---------- */

/* Poppins is used wherever the mail app supports web fonts (Apple Mail, iOS
   Mail, Samsung Mail, Thunderbird). Gmail and Outlook ignore web fonts and
   take the next font in the stack, so the layout never depends on it. */
const FONT = "'Poppins','Avenir Next','Century Gothic','Trebuchet MS',Arial,sans-serif";
const GOOGLE_FONTS = "https://fonts.googleapis.com/css2?family=Poppins:wght@400;600;700&display=swap";
const TEAL = "#0a879e";
const TEXT = "#134f5c";
const DEEP = "#076172";
const MUTED = "#64748b";
const HAIRLINE = "#e2e8f0";
const TINT = "#f0f8f9";
const HEAD_BG = "#ddeef1";
const SOFT_BG = "#f8fafc";
const HIGHLIGHT = "#fde68a";
const PILL = {
  "Pending": ["#fef3c7", "#92400e"],
  "Needs More Proof/Details": ["#ffedd5", "#9a3412"],
  "On-Process": ["#ddeef1", "#076172"],
  "Resolved": ["#dcfce7", "#166534"]
};

/* The seal in the header is the site's own file, so it has to be reachable
   from the internet. CONCERNS_LOGO_URL overrides it; with no public URL the
   header is text only. */
function logoUrl() {
  const direct = String(process.env.CONCERNS_LOGO_URL || "").trim();
  if (direct) return direct;
  const base = String(process.env.CONCERNS_PUBLIC_URL || "").trim().replace(/\/+$/, "");
  return base ? `${base}/assets/acti-logo.png` : "";
}

/* The layout: seal, company name, a teal rule, the text, and the footer.
   The outer tables keep the 640px width in Outlook, which ignores max-width. */
function shell(bodyHtml, footer) {
  const logo = logoUrl();
  return `<!doctype html><html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="${GOOGLE_FONTS}" rel="stylesheet">
<style>
@import url('${GOOGLE_FONTS}');
body{margin:0;padding:0;background:#ffffff;}
</style>
</head>
<body style="margin:0;padding:0;background:#ffffff;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#ffffff;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="640" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:640px;background:#ffffff;">
<tr><td style="padding:28px 28px 22px;font-family:${FONT};color:${TEXT};line-height:1.6;font-size:14px;">
<div style="text-align:center;">
${logo ? `<img src="${esc(logo)}" alt="ACTI, INC." width="120" style="display:block;margin:0 auto 12px;width:120px;max-width:100%;height:auto;border:0;">` : ""}
<div style="font-size:22px;font-weight:bold;letter-spacing:1px;color:${TEAL};">ACTI, INC.</div>
<div style="font-size:13px;color:${MUTED};margin-top:4px;">Accounting Certification &amp; Training Institute</div>
</div>
<div style="border-top:2px solid ${TEAL};margin:18px 0 22px;"></div>
${bodyHtml}
<hr style="border:none;border-top:1px solid ${HAIRLINE};margin:24px 0 12px;">
<div style="font-size:12px;color:${MUTED};">${esc(footer)}</div>
</td></tr>
</table>
</td></tr>
</table>
</body></html>`;
}

function pillHtml(status) {
  const [bg, fg] = PILL[status] || ["#e2e8f0", "#334155"];
  return `<span style="display:inline-block;padding:3px 12px;border-radius:999px;font-family:${FONT};background:${bg};color:${fg};font-weight:bold;font-size:13px;">${esc(status)}</span>`;
}

function ticketBoxHtml(ticketId) {
  return `<div style="background:${TINT};border-left:4px solid ${TEAL};padding:12px 16px;margin:18px 0;"><div style="font-size:11px;color:${DEEP};letter-spacing:1px;">TICKET NUMBER</div><div style="font-size:24px;font-weight:bold;color:${TEXT};letter-spacing:1px;">${esc(ticketId)}</div></div>`;
}

function labelHtml(label) {
  return `<div style="margin:20px 0 6px;font-weight:bold;color:${TEAL};">${esc(label)}</div>`;
}

function boxHtml(value) {
  return `<div style="background:${SOFT_BG};border:1px solid ${HAIRLINE};border-radius:8px;padding:12px 14px;white-space:pre-wrap;color:${TEXT};">${esc(value)}</div>`;
}

function paragraphHtml(value, extra = "") {
  return `<p style="margin:0 0 12px;${extra}">${esc(value).replace(/\n/g, "<br>")}</p>`;
}

/* The sub-categories a student ticked under a concern ("Cannot access quiz") */
function subCategoriesOf(row) {
  return (Array.isArray(row && row.subCategories) ? row.subCategories : []).map(text).filter(Boolean);
}

/* Concern | Processing time (| Assigned admin) — one row per concern, with
   the sub-categories listed under the concern. */
function concernsTableHtml(rows, withHandlers) {
  const cell = (value, extra = "") => `<td style="padding:8px 12px;border-bottom:1px solid ${HAIRLINE};vertical-align:top;color:${TEXT};${extra}">${value}</td>`;
  const head = `<tr style="background:${HEAD_BG};"><th style="text-align:left;padding:8px 12px;color:${DEEP};">Concern</th><th style="text-align:left;padding:8px 12px;color:${DEEP};">Processing time</th>${withHandlers ? `<th style="text-align:left;padding:8px 12px;color:${DEEP};">Assigned admin</th>` : ""}</tr>`;
  const body = rows.map(r => {
    const subs = subCategoriesOf(r)
      .map(s => `<div style="color:${MUTED};font-size:13px;">\u203a ${esc(s)}</div>`).join("");
    return `<tr>${cell(esc(r.category) + subs)}${cell(`<b>${esc(lib.processingLabel(r.processing))}</b>`, "white-space:nowrap;")}${withHandlers ? cell(esc((r.handlers || []).join(" / "))) : ""}</tr>`;
  }).join("");
  return `<table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font-family:${FONT};font-size:14px;margin:8px 0 16px;">${head}${body}</table>`;
}

/* The same row as plain text: "Category › Sub-category — 3-6 weeks" */
function concernLine(row, withHandlers) {
  const subs = subCategoriesOf(row);
  return text(row.category) + (subs.length ? ` \u203a ${subs.join(", ")}` : "") +
    ` \u2014 ${lib.processingLabel(row.processing)}` +
    (withHandlers ? ` \u2014 assigned to ${(row.handlers || []).join(" / ")}` : "");
}

/* An answer of the form: a link stays a link, anything else is plain text */
function answerHtml(value) {
  const raw = text(value);
  return /^https?:\/\/\S+$/i.test(raw)
    ? `<a href="${esc(raw)}" style="color:${TEAL};">${esc(raw)}</a>`
    : esc(raw).replace(/\n/g, "<br>");
}

/* rows: [label, html, plain text] */
function detailsTableHtml(rows) {
  return `<table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font-family:${FONT};font-size:14px;">${rows.map(([label, html]) =>
    `<tr><td style="padding:6px 14px 6px 0;color:${MUTED};white-space:nowrap;vertical-align:top;width:40%;">${esc(label)}</td><td style="padding:6px 0;color:${TEXT};vertical-align:top;">${html}</td></tr>`
  ).join("")}</table>`;
}

/* A teal button that also shows its background in Outlook. */
function buttonHtml({ label, url, margin = "20px 0" }) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:${margin};"><tr><td align="center" bgcolor="${TEAL}" style="border-radius:6px;"><a href="${esc(url)}" style="display:inline-block;padding:10px 18px;font-family:${FONT};font-size:14px;font-weight:bold;line-height:1.4;color:#ffffff;text-decoration:none;">${esc(label)}</a></td></tr></table>`;
}

/* "2026-12-03 10:30" -> "Dec 3, 2026 10:30 AM"; anything else stays as typed */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function niceDate(value) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text(value));
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : text(value);
}
function niceDateTime(value) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})/.exec(text(value));
  if (!m) return text(value);
  const hour = Number(m[4]);
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]} ${h12}:${m[5]} ${hour < 12 ? "AM" : "PM"}`;
}

function firstName(name) {
  return text(name).split(/\s+/)[0] || "";
}

function programBatch(ticket) {
  return [text(ticket.program), text(ticket.batch) ? "Batch " + text(ticket.batch) : ""].filter(Boolean).join(" - ");
}

/* As in the sample: the program is bold, and "Ticket #..." never breaks
   across lines. Both values are already escaped. */
function replaceOnce(haystack, needle, replacement) {
  if (!needle) return haystack;
  const at = haystack.indexOf(needle);
  return at === -1 ? haystack : haystack.slice(0, at) + replacement + haystack.slice(at + needle.length);
}
function emphasize(escaped, ticketId, program, highlight) {
  let out = escaped;
  if (program) out = replaceOnce(out, esc(program), `<b>${esc(program)}</b>`);
  if (ticketId) {
    const id = esc(ticketId);
    const mark = highlight ? `<span style="background:${HIGHLIGHT};padding:0 3px;">${id}</span>` : id;
    const labelled = new RegExp(`Ticket\\s*#\\s*${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i");
    if (labelled.test(out)) {
      out = out.replace(labelled, found => `<span style="white-space:nowrap;">${found.slice(0, found.length - id.length)}${mark}</span>`);
    } else {
      out = replaceOnce(out, id, mark);
    }
  }
  return out;
}

/* ---------- editable text ---------- */

const TEMPLATE_IDS = ["acknowledgment", "pending", "needs_more", "on_process", "resolved", "new_ticket"];
const COLLECTION = "concerns_templates";

const FOOTER = "This is an automated message from the Student Support Team. Please keep your ticket number for reference. To follow up, reply to this email and include your ticket number.";

/* The default wording is written for the form as it is now: one concern per
   ticket. A ticket that still lists several concerns gets the plural wording
   instead, for as long as the text has not been edited (see wording()). */
const DEFAULT_TEXT = {
  acknowledgment: {
    body: "Please expect an update based on the processing time below:",
    afterTable: "Please keep Ticket #{{ticket_id}} in the subject line if you need to reply with additional details."
  },
  pending: {
    body: "Your concern is in the queue and will be picked up by the assigned staff within the processing time listed below."
  },
  on_process: {
    body: "Our team has started working on your concern. We will update you again as soon as it is resolved."
  }
};
/* The same fields for a ticket with several concerns. These are also what the
   fields said before one concern per ticket, so stored text that still holds
   them counts as unedited. */
const PLURAL_TEXT = {
  acknowledgment: {
    body: "Because different requests are handled by different teams, please expect updates based on the processing times below:",
    afterTable: "You may receive separate updates as each concern is resolved. Please keep Ticket #{{ticket_id}} in the subject line if you need to reply with additional details."
  },
  pending: {
    body: "Your concern is in the queue and will be picked up by the assigned staff within the processing times listed below."
  },
  on_process: {
    body: "Our team has started working on your concern. If only some of your concerns are finished, the message below will say which ones are still in progress."
  }
};

/* The text of one field for a ticket with one concern or with several. Words
   typed in the editor are always used as they are. */
function wording(id, field, value, many) {
  const single = DEFAULT_TEXT[id] && DEFAULT_TEXT[id][field];
  if (single === undefined) return value;
  if (value !== single && value !== PLURAL_TEXT[id][field]) return value;
  return many ? PLURAL_TEXT[id][field] : single;
}

const DEFAULT_TEMPLATES = {
  acknowledgment: {
    subject: "Student Concern Received \u2013 Ticket #{{ticket_id}}",
    greeting: "Hi {{first_name}}!",
    heading: "We received your concern",
    intro: "Thank you for reaching out to us. We have logged your submission for {{program}} under Ticket #{{ticket_id}}.",
    body: DEFAULT_TEXT.acknowledgment.body,
    afterTable: DEFAULT_TEXT.acknowledgment.afterTable,
    closing: "Best regards,\nStudent Support Team",
    footer: FOOTER,
    showDetails: true
  },
  pending: {
    subject: "Ticket #{{ticket_id}} \u2013 Your concern is pending review",
    greeting: "Hi {{first_name}}!",
    heading: "Your concern is pending review",
    intro: "This is an update on your concern.",
    body: DEFAULT_TEXT.pending.body,
    closing: "Best regards,\nStudent Support Team",
    footer: FOOTER,
    showDetails: true
  },
  needs_more: {
    subject: "Ticket #{{ticket_id}} \u2013 Action needed: more details required",
    greeting: "Hi {{first_name}}!",
    heading: "We need more proof or details",
    intro: "This is an update on your concern.",
    body: "We cannot proceed with your concern yet. Please send the proof or details requested below, or reply to this email and include your ticket number. Processing time will start after the additional uploads.",
    buttonLabel: "Upload your proof",
    hint: "You may upload a photo, video or PDF (up to 3 MB), or paste a link to a file.",
    closing: "Best regards,\nStudent Support Team",
    footer: FOOTER,
    showDetails: true
  },
  on_process: {
    subject: "Ticket #{{ticket_id}} \u2013 Your concern is now being processed",
    greeting: "Hi {{first_name}}!",
    heading: "Your concern is being processed",
    intro: "This is an update on your concern.",
    body: DEFAULT_TEXT.on_process.body,
    closing: "Best regards,\nStudent Support Team",
    footer: FOOTER,
    showDetails: true
  },
  resolved: {
    subject: "Ticket #{{ticket_id}} \u2013 Your concern has been resolved",
    greeting: "Hi {{first_name}}!",
    heading: "Your concern has been resolved",
    intro: "This is an update on your concern.",
    body: "We are marking this ticket as resolved. If you believe that it has not been fully addressed, please reply to this email and include your ticket number so we can reopen it.",
    attachmentNote: "A picture is attached for your reference.",
    closing: "Best regards,\nStudent Support Team",
    footer: FOOTER,
    showDetails: true
  },
  new_ticket: {
    subject: "[New ticket {{ticket_id}}] {{concern_summary}} - {{student}}",
    heading: "New ticket for your attention",
    intro: "A new student concern needs your attention.",
    buttonLabel: "Open in Google Sheets",
    note: "To update the student, open this ticket in the Student Concerns dashboard, choose the status and write a message if needed.",
    footer: "You are receiving this because at least one concern in this ticket is assigned to you in the \"Concern Categories\" sheet. This is an automated message.",
    showDetails: true
  }
};

/* Which text fields each notice has, and the ones that cannot be empty. */
const TEMPLATE_FIELDS = {
  acknowledgment: ["subject", "greeting", "heading", "intro", "body", "afterTable", "closing", "footer"],
  pending: ["subject", "greeting", "heading", "intro", "body", "closing", "footer"],
  needs_more: ["subject", "greeting", "heading", "intro", "body", "buttonLabel", "hint", "closing", "footer"],
  on_process: ["subject", "greeting", "heading", "intro", "body", "closing", "footer"],
  resolved: ["subject", "greeting", "heading", "intro", "body", "attachmentNote", "closing", "footer"],
  new_ticket: ["subject", "heading", "intro", "buttonLabel", "note", "footer"]
};
const REQUIRED_FIELDS = {
  acknowledgment: ["subject", "greeting", "heading", "intro", "body", "footer"],
  pending: ["subject", "greeting", "heading", "intro", "body", "footer"],
  needs_more: ["subject", "greeting", "heading", "intro", "body", "buttonLabel", "footer"],
  on_process: ["subject", "greeting", "heading", "intro", "body", "footer"],
  resolved: ["subject", "greeting", "heading", "intro", "body", "footer"],
  new_ticket: ["subject", "heading", "intro", "buttonLabel", "footer"]
};

/* Longest accepted text per field. */
const TEXT_FIELDS = {
  subject: 200,
  greeting: 150,
  heading: 200,
  intro: 1500,
  body: 6000,
  afterTable: 1500,
  buttonLabel: 80,
  hint: 300,
  attachmentNote: 300,
  note: 500,
  closing: 300,
  footer: 400
};
const FIELD_KIND = { intro: "textarea", body: "textarea", afterTable: "textarea", closing: "textarea", footer: "textarea", note: "textarea" };
const FIELD_LABELS = {
  subject: "Subject",
  greeting: "Greeting",
  heading: "Heading",
  intro: "Opening",
  body: "Message",
  afterTable: "Text after the table",
  buttonLabel: "Button label",
  hint: "Note under the button",
  attachmentNote: "Note when a picture is attached",
  note: "Note under the button",
  closing: "Sign-off",
  footer: "Footer",
  showDetails: "Ticket details table"
};

/* What {{placeholders}} mean, shown next to the editor. */
const PLACEHOLDERS = [
  ["{{student}}", "Student's full name"],
  ["{{first_name}}", "Student's first name"],
  ["{{ticket_id}}", "Ticket number"],
  ["{{concern}}", "Concern category"],
  ["{{concern_summary}}", "First concern, plus how many more (staff notice)"],
  ["{{program}}", "Program"],
  ["{{submitted}}", "Date and time submitted"],
  ["{{processing_time}}", "Processing time"],
  ["{{target_date}}", "Target date"],
  ["{{status}}", "Current status"],
  ["{{message}}", "Staff's message"],
  ["{{upload_url}}", "Proof upload link (Needs more info)"],
  ["{{sheet_url}}", "Link to the row in the Google Sheet (staff notice)"]
];

/* The editor's form for one notice. */
function fieldsFor(id) {
  if (!DEFAULT_TEMPLATES[id]) throw new Error("Unknown e-mail template.");
  const list = TEMPLATE_FIELDS[id].map(key => ({
    key,
    label: FIELD_LABELS[key],
    kind: FIELD_KIND[key] || "input",
    required: REQUIRED_FIELDS[id].includes(key)
  }));
  list.push({ key: "showDetails", label: FIELD_LABELS.showDetails, kind: "checkbox", required: false });
  return list;
}

/* Returns the clean template, or throws an Error whose message can be shown.
   strict: every field must be valid and the required ones must not be empty.
   Not strict (preview): a missing field falls back to the default. */
function sanitizeTemplate(id, input, options = {}) {
  const base = DEFAULT_TEMPLATES[id];
  if (!base) throw new Error("Unknown e-mail template.");
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("The template must be an object.");

  const strict = options.strict !== false;
  const out = {};
  for (const field of TEMPLATE_FIELDS[id]) {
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
    for (const field of REQUIRED_FIELDS[id]) {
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
  // Strict first. A record written before a field existed keeps its words and
  // gains the default of what is missing; anything else falls back to the default.
  try { return sanitizeTemplate(id, record.template); }
  catch (_) {
    try { return sanitizeTemplate(id, record.template, { strict: false }); }
    catch (_) { return { ...base }; }
  }
}

/* {{name}} -> the ticket's value. A name that is not a placeholder stays as
   typed, so a typo is visible in the preview instead of silently vanishing. */
function fill(value, vars) {
  return String(value === null || value === undefined ? "" : value)
    .replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (match, key) =>
      Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key] === null || vars[key] === undefined ? "" : vars[key]) : match);
}

function paragraphs(value) {
  return String(value || "").split(/\n{2,}/).map(p => p.trim()).filter(Boolean);
}

/* The order of the parts of each notice. */
const SECTIONS = {
  acknowledgment: ["greeting", "heading", "intro", "ticket", "body", "concerns", "afterTable", "concernText", "answers", "details", "closing"],
  pending: ["greeting", "heading", "intro", "ticket", "pill", "body", "message", "concerns", "details", "closing"],
  needs_more: ["greeting", "heading", "intro", "ticket", "pill", "body", "message", "button", "hint", "concerns", "details", "closing"],
  on_process: ["greeting", "heading", "intro", "ticket", "pill", "body", "message", "concerns", "details", "closing"],
  resolved: ["greeting", "heading", "intro", "ticket", "pill", "body", "message", "note", "files", "concerns", "details", "closing"],
  new_ticket: ["heading", "intro", "ticket", "concerns", "concernText", "answers", "details", "button", "note"]
};
const MESSAGE_LABEL = {
  pending: "Message",
  on_process: "Message",
  needs_more: "Message from the Student Support Team",
  resolved: "Message from the Student Support Team"
};
const CONCERNS_LABEL = {
  acknowledgment: "",
  pending: "Concerns covered by this ticket",
  needs_more: "Concerns covered by this ticket",
  on_process: "Concerns covered by this ticket",
  resolved: "Concerns covered by this ticket",
  new_ticket: "Concerns and processing times"
};
/* The same heading for a ticket with a single concern (the form as it is now) */
const CONCERNS_LABEL_ONE = {
  pending: "Your concern",
  needs_more: "Your concern",
  on_process: "Your concern",
  resolved: "Your concern",
  new_ticket: "Concern and processing time"
};
const NO_MESSAGE = "No additional message was provided.";

function studentDetails(ticket, status, id) {
  const rows = [
    ["Ticket number", esc(ticket.ticketId), text(ticket.ticketId)],
    ["Date submitted", esc(niceDateTime(ticket.submitted)), niceDateTime(ticket.submitted)]
  ];
  if (id === "acknowledgment") {
    const pb = programBatch(ticket);
    if (pb) rows.push(["Program / Batch", esc(pb), pb]);
  }
  rows.push(["Current status", pillHtml(status), text(status)]);
  if (id !== "acknowledgment" && text(ticket.statusUpdated)) {
    rows.push(["Last updated", esc(niceDateTime(ticket.statusUpdated)), niceDateTime(ticket.statusUpdated)]);
  }
  return rows;
}

function adminDetails(ticket) {
  const rows = [
    ["Ticket number", text(ticket.ticketId)],
    ["Student", text(ticket.student)],
    ["Email", text(ticket.email)],
    ["Phone", text(ticket.phone)],
    ["Program / Batch", programBatch(ticket)],
    ["Target date", niceDate(ticket.targetDate)],
    ["Submitted", niceDateTime(ticket.submitted)]
  ].filter(([, value]) => value).map(([label, value]) => [label, esc(value), value]);
  const files = (Array.isArray(ticket.attachments) ? ticket.attachments : []).map(text).filter(Boolean);
  if (files.length) {
    rows.push(["Attachment", files.map((url, i) =>
      `<a href="${esc(url)}" style="color:${TEAL};">${files.length > 1 ? "Open attachment " + (i + 1) : "Open attachment"}</a>`
    ).join(" &nbsp; "), files.join(" ")]);
  }
  return rows;
}

function concernSummary(rows) {
  if (!rows.length) return "";
  const subs = subCategoriesOf(rows[0]);
  return rows[0].category + (subs.length ? ` \u203a ${subs[0]}` : "") + (rows.length > 1 ? ` +${rows.length - 1} more` : "");
}

/* Builds { subject, text, html } for one ticket. Every value is escaped here,
   after the placeholders are filled. */
function render(id, ticket, template, extra = {}) {
  const base = DEFAULT_TEMPLATES[id];
  if (!base) throw new Error(`Unknown e-mail template: ${id}`);
  const tpl = template || base;
  const isStaff = id === "new_ticket";
  const status = text(extra.status) || text(ticket.status);
  const rows = Array.isArray(extra.concernRows) ? extra.concernRows : lib.categoryRows(ticket.concerns, null, ticket.subCategories);
  const many = rows.length > 1;
  const answers = (Array.isArray(ticket.answers) ? ticket.answers : [])
    .filter(a => a && text(a.value))
    .map(a => ({ label: text(a.label), value: text(a.value) }));
  const program = text(ticket.program);
  const vars = {
    student: ticket.student,
    first_name: firstName(ticket.student),
    ticket_id: ticket.ticketId,
    concern: ticket.concerns,
    concern_summary: concernSummary(rows),
    program: program || "your program",
    program_batch: programBatch(ticket),
    submitted: niceDateTime(ticket.submitted),
    processing_time: lib.processingLabel(ticket.processingTime) || (rows[0] ? lib.processingLabel(rows[0].processing) : ""),
    target_date: niceDate(ticket.targetDate),
    status,
    message: extra.message || "",
    upload_url: extra.uploadUrl || "",
    sheet_url: extra.sheetUrl || ""
  };

  // "We have logged your submission for {{program}} under ..." reads badly
  // without a program: the clause is dropped instead.
  const introText = program ? tpl.intro : String(tpl.intro || "").replace(/\s+for\s+\{\{\s*program\s*\}\}/gi, "");

  const subject = fill(tpl.subject, vars).trim() || fill(base.subject, vars);
  const greeting = fill(tpl.greeting, vars).trim() || fill(base.greeting, vars);
  const heading = fill(tpl.heading, vars).trim() || fill(base.heading, vars);
  const intro = paragraphs(fill(introText, vars));
  const body = paragraphs(fill(wording(id, "body", tpl.body, many), vars));
  const afterTable = paragraphs(fill(wording(id, "afterTable", tpl.afterTable, many), vars));
  const buttonLabel = fill(tpl.buttonLabel, vars).trim();
  const buttonUrl = isStaff ? vars.sheet_url : vars.upload_url;
  const button = buttonLabel && buttonUrl ? { label: buttonLabel, url: buttonUrl, margin: isStaff ? "22px 0" : "20px 0" } : null;
  const hint = fill(tpl.hint, vars).trim();
  // The stored note speaks of a picture; a document or a linked file gets its own words.
  const linked = (Array.isArray(extra.files) ? extra.files : []).map(text).filter(Boolean);
  const note = isStaff ? fill(tpl.note, vars).trim()
    : extra.hasAttachment ? (extra.picture === false ? "A file is attached for your reference." : fill(tpl.attachmentNote, vars).trim())
    : linked.length ? "The file is too large to attach, so it is shared with you through the link below." : "";
  const closing = fill(tpl.closing, vars).trim();
  const footer = fill(tpl.footer, vars).trim() || fill(base.footer, vars);
  const message = String(extra.message || "").trim();
  const details = tpl.showDetails ? (isStaff ? adminDetails(ticket) : studentDetails(ticket, status, id)) : [];

  const html = [];
  const plain = [];
  const add = (htmlPart, textPart) => {
    if (htmlPart) html.push(htmlPart);
    if (textPart) plain.push(textPart);
  };

  for (const section of SECTIONS[id]) {
    if (section === "greeting") {
      add(greeting ? `<div style="font-size:18px;font-weight:bold;color:${TEAL};margin:0 0 14px;">${esc(greeting)}</div>` : "", greeting);
    } else if (section === "heading") {
      add(heading ? `<div style="font-size:16px;font-weight:bold;color:${TEXT};margin:0 0 12px;">${esc(heading)}</div>` : "", heading);
    } else if (section === "intro") {
      intro.forEach(p => add(
        `<p style="margin:0 0 12px;">${emphasize(esc(p), text(ticket.ticketId), program, id === "acknowledgment").replace(/\n/g, "<br>")}</p>`,
        p
      ));
    } else if (section === "ticket") {
      add(ticketBoxHtml(ticket.ticketId), `Ticket number: ${text(ticket.ticketId)}`);
    } else if (section === "pill") {
      add(status ? `<div style="margin:0 0 14px;">${pillHtml(status)}</div>` : "", status ? `Status: ${status}` : "");
    } else if (section === "body") {
      body.forEach(p => add(paragraphHtml(p), p));
    } else if (section === "message") {
      add(labelHtml(MESSAGE_LABEL[id]), MESSAGE_LABEL[id]);
      if (message) add(boxHtml(message), message);
      else add(`<div style="color:${MUTED};">${NO_MESSAGE}</div>`, NO_MESSAGE);
    } else if (section === "button") {
      add(button ? buttonHtml(button) : "", button ? `${button.label}: ${button.url}` : "");
    } else if (section === "hint") {
      add(hint ? paragraphHtml(hint) : "", hint);
    } else if (section === "note") {
      add(note ? `<div style="font-size:12px;color:${MUTED};">${esc(note)}</div>` : "", note);
    } else if (section === "files") {
      if (!linked.length) continue;
      const label = linked.length > 1 ? "Files" : "File";
      add(
        labelHtml(label) + `<div style="margin:0 0 14px;">${linked.map((url, i) =>
          `<a href="${esc(url)}" style="color:${TEAL};">${linked.length > 1 ? "Open file " + (i + 1) : "Open the file"}</a>`
        ).join(" &nbsp; ")}</div>`,
        `${label}: ${linked.join(" ")}`
      );
    } else if (section === "concerns") {
      if (!rows.length) continue;
      const label = many ? CONCERNS_LABEL[id] : (CONCERNS_LABEL_ONE[id] || CONCERNS_LABEL[id]);
      if (label) add(labelHtml(label), label);
      add(concernsTableHtml(rows, isStaff), rows.map(r => concernLine(r, isStaff)).join("\n"));
    } else if (section === "afterTable") {
      afterTable.forEach(p => add(
        `<p style="margin:0 0 12px;">${emphasize(esc(p), text(ticket.ticketId), "", false).replace(/\n/g, "<br>")}</p>`,
        p
      ));
    } else if (section === "concernText") {
      const description = text(ticket.description);
      if (!description) continue;
      const label = isStaff ? "Concern" : "Your concern (as submitted)";
      add(labelHtml(label) + boxHtml(description), `${label}\n${description}`);
    } else if (section === "answers") {
      if (!answers.length) continue;
      const label = isStaff ? "Details from the form" : "Details you submitted";
      add(
        labelHtml(label) + detailsTableHtml(answers.map(a => [a.label, answerHtml(a.value)])),
        `${label}\n` + answers.map(a => `${a.label}: ${a.value}`).join("\n")
      );
    } else if (section === "details") {
      if (!details.length) continue;
      if (!isStaff) add(labelHtml("Ticket details"), "Ticket details");
      add(detailsTableHtml(details), details.map(([label, , value]) => `${label}: ${value}`).join("\n"));
    } else if (section === "closing") {
      const lines = closing.split("\n").map(l => l.trim()).filter(Boolean);
      const rendered = lines.map((line, i) =>
        i === lines.length - 1 && lines.length > 1 ? `<b>${esc(line)}</b>` : esc(line)
      ).join("<br>");
      add(closing ? `<p style="margin:22px 0 0;color:${TEXT};">${rendered}</p>` : "", closing);
    }
  }

  return { subject, text: [...plain, footer].filter(Boolean).join("\n\n"), html: shell(html.join(""), footer) };
}

const NEEDS_MORE_FALLBACK = "We need more information before we can continue with your concern.";

/* The six notices. `template` overrides the stored text (used by the preview).
   ticket.concernRows, when the caller has them, carries the sheet's own
   processing times and assigned staff. */
async function acknowledgmentMail(ticket, template) {
  return render("acknowledgment", ticket, template || await getTemplate("acknowledgment"), { status: lib.STATUS_PENDING, concernRows: ticket.concernRows });
}

async function pendingMail(ticket, message, template) {
  return render("pending", ticket, template || await getTemplate("pending"), { message, status: lib.STATUS_PENDING, concernRows: ticket.concernRows });
}

async function needsMoreMail(ticket, uploadUrl, template) {
  const message = String(ticket.message || "").trim() || NEEDS_MORE_FALLBACK;
  return render("needs_more", ticket, template || await getTemplate("needs_more"), { message, uploadUrl, status: lib.STATUS_NEEDS_INFO, concernRows: ticket.concernRows });
}

async function onProcessMail(ticket, message, template) {
  return render("on_process", ticket, template || await getTemplate("on_process"), { message, status: lib.STATUS_ON_PROCESS, concernRows: ticket.concernRows });
}

/* options: { picture: false } when the attached file is not a picture,
   { files: [url] } when the file is shared as a link instead of attached */
async function resolvedMail(ticket, hasAttachment, template, options = {}) {
  const opts = options || {};
  const message = String(ticket.message || "").trim();
  return render("resolved", ticket, template || await getTemplate("resolved"), {
    message,
    hasAttachment: !!hasAttachment,
    picture: opts.picture,
    files: Array.isArray(opts.files) ? opts.files : [],
    status: lib.STATUS_RESOLVED,
    concernRows: ticket.concernRows
  });
}

async function newTicketMail(ticket, sheetUrl, template) {
  return render("new_ticket", ticket, template || await getTemplate("new_ticket"), { sheetUrl, concernRows: ticket.concernRows });
}

/* ---------- the office is told when a student replies (a fixed notice) ---------- */

/* Where the notice goes. */
function staffEmail() {
  return String(process.env.CONCERNS_STAFF_EMAIL || "management@actinst.com").trim();
}

function dashboardUrl() {
  const base = String(process.env.CONCERNS_PUBLIC_URL || "").trim().replace(/\/+$/, "");
  return base ? `${base}/dashboard.html#/studentconcerns` : "";
}

/* ticket: as lib.ticketFromRow gives it. info: { files: [url], message, status }
   Returns { to, subject, text, html }, ready for sendMail. */
function staffReplyMail(ticket, info) {
  const t = ticket || {};
  const i = info || {};
  const ticketId = text(t.ticketId);
  const files = (Array.isArray(i.files) ? i.files : []).map(text).filter(Boolean);
  const message = String(i.message || "").trim();
  const status = text(i.status) || text(t.status);
  const student = text(t.student) || "A student";
  const what = files.length && message ? "New proof and message from the student"
    : files.length ? "New proof from the student"
    : "New message from the student";
  const subject = `Ticket #${ticketId} – ${what}`;
  const footer = "This is an automated notice from the ACTI Control Center. Open the ticket in the dashboard to answer the student.";
  const studentRows = [
    ["Student", text(t.student)],
    ["Email", text(t.email)],
    ["Phone", text(t.phone)],
    ["Program / Batch", programBatch(t)]
  ].filter(([, value]) => value);
  const concernRows = [
    ["Concern", text(t.concerns)],
    ["Description", text(t.description)]
  ].filter(([, value]) => value);
  const url = dashboardUrl();

  const html = [];
  const plain = [];
  const add = (htmlPart, textPart) => {
    if (htmlPart) html.push(htmlPart);
    if (textPart) plain.push(textPart);
  };

  add(`<div style="font-size:18px;font-weight:bold;color:${TEAL};margin:0 0 14px;">${esc(student)} sent a reply</div>`, `${student} sent a reply`);
  add(ticketBoxHtml(ticketId), `Ticket number: ${ticketId}`);
  if (status) add(`<div style="margin:0 0 14px;">${pillHtml(status)}</div>`, `Status: ${status}`);
  add(labelHtml("What the student sent"), "What the student sent");
  if (files.length) {
    add(
      detailsTableHtml(files.map((file, n) => [
        files.length > 1 ? `Proof ${n + 1}` : "Proof",
        `<a href="${esc(file)}" style="color:${TEAL};">${esc(file)}</a>`
      ])),
      files.map((file, n) => `${files.length > 1 ? "Proof " + (n + 1) : "Proof"}: ${file}`).join("\n")
    );
  }
  if (message) add(labelHtml("Message") + boxHtml(message), `Message\n${message}`);
  if (studentRows.length) {
    add(
      labelHtml("Student") + detailsTableHtml(studentRows.map(([label, value]) => [
        label,
        label === "Email"
          ? `<a href="mailto:${esc(value)}?subject=${encodeURIComponent("Re: " + ticketId)}" style="color:${TEAL};">${esc(value)}</a>`
          : esc(value)
      ])),
      "Student\n" + studentRows.map(([label, value]) => `${label}: ${value}`).join("\n")
    );
  }
  if (concernRows.length) {
    add(
      labelHtml("Concern") + detailsTableHtml(concernRows.map(([label, value]) => [label, esc(value)])),
      "Concern\n" + concernRows.map(([label, value]) => `${label}: ${value}`).join("\n")
    );
  }
  if (url) add(buttonHtml({ label: "Open the dashboard", url, margin: "22px 0" }), `Open the dashboard: ${url}`);

  return { to: staffEmail(), subject, text: [...plain, footer].join("\n\n"), html: shell(html.join("\n"), footer) };
}

/* The fixed notice that a concern passed its target date.
   ticket: as lib.ticketFromRow gives it. info: { targetDate, daysOverdue, handlers }.
   Returns { subject, text, html }; the caller chooses the recipients. */
function overdueMail(ticket, info) {
  const t = ticket || {};
  const i = info || {};
  const ticketId = text(t.ticketId);
  const days = Math.max(1, Math.round(Number(i.daysOverdue) || 1));
  const handlers = (Array.isArray(i.handlers) ? i.handlers : []).map(text).filter(Boolean);
  const subject = `Ticket #${ticketId} \u2013 Overdue by ${days} day${days === 1 ? "" : "s"}`;
  const footer = "This is an automated notice from the ACTI Control Center. Open the ticket in the dashboard to update it.";
  const detailRows = [
    ["Student", text(t.student)],
    ["Email", text(t.email)],
    ["Phone", text(t.phone)],
    ["Program / Batch", programBatch(t)],
    ["Concern", text(t.concerns)],
    ["Sub-category", (Array.isArray(t.subCategories) ? t.subCategories : []).map(text).filter(Boolean).join(", ")],
    ["Description", text(t.description)],
    ["Target date", niceDate(text(i.targetDate))],
    ["Days overdue", `${days} day${days === 1 ? "" : "s"}`],
    ["Can be handled by", handlers.join(" / ")]
  ].filter(([, value]) => value);
  const status = text(t.status);
  const url = dashboardUrl();

  const html = [];
  const plain = [];
  const add = (htmlPart, textPart) => {
    if (htmlPart) html.push(htmlPart);
    if (textPart) plain.push(textPart);
  };

  add(`<div style="font-size:18px;font-weight:bold;color:${TEAL};margin:0 0 14px;">This concern is overdue</div>`, "This concern is overdue");
  add(paragraphHtml("The target date has passed and the concern is still open."), "The target date has passed and the concern is still open.");
  add(ticketBoxHtml(ticketId), `Ticket number: ${ticketId}`);
  if (status) add(`<div style="margin:0 0 14px;">${pillHtml(status)}</div>`, `Status: ${status}`);
  if (detailRows.length) {
    add(
      labelHtml("Ticket details") + detailsTableHtml(detailRows.map(([label, value]) => [
        label,
        label === "Email"
          ? `<a href="mailto:${esc(value)}?subject=${encodeURIComponent("Re: " + ticketId)}" style="color:${TEAL};">${esc(value)}</a>`
          : esc(value)
      ])),
      "Ticket details\n" + detailRows.map(([label, value]) => `${label}: ${value}`).join("\n")
    );
  }
  if (url) add(buttonHtml({ label: "Open the dashboard", url, margin: "22px 0" }), `Open the dashboard: ${url}`);

  return { subject, text: [...plain, footer].join("\n\n"), html: shell(html.join("\n"), footer) };
}

/* What the editor shows: the same renderer, with a sample ticket shaped like
   an answer of the current form (one concern, a sub-category, extra details). */
const SAMPLE_TICKET = {
  ticketId: "TKT-2026-0001",
  student: "Ana Reyes",
  email: "ana.reyes@example.com",
  phone: "0917 123 4567",
  program: "BSIT",
  batch: "12",
  concerns: "Learning Management System (LMS)",
  subCategories: ["Cannot access quiz"],
  description: "I cannot open the quiz for Module 3.\nReference number: OR-9988",
  answers: [
    { label: "LMS username/Full Name/Email", value: "ana.reyes" },
    { label: "Quiz number/Module/Video", value: "Quiz 3 / Module 3" },
    { label: "Level of Urgency", value: "Urgent" }
  ],
  submitted: "2026-12-03 10:30",
  processingTime: "within 24 hours",
  targetDate: "2026-12-04",
  statusUpdated: "2026-12-03 15:24",
  attachments: ["https://drive.google.com/file/d/abc"]
};
const SAMPLE_EXTRA = {
  acknowledgment: { status: lib.STATUS_PENDING },
  pending: { status: lib.STATUS_PENDING },
  needs_more: {
    status: lib.STATUS_NEEDS_INFO,
    message: "Please upload a clear photo of your registration form.",
    uploadUrl: "https://controlcenter.acti.ph/upload.html?t=TKT-2026-0001&s=sample-signature"
  },
  on_process: { status: lib.STATUS_ON_PROCESS },
  resolved: {
    status: lib.STATUS_RESOLVED,
    message: "Your LMS access is fixed and the certificate is ready for pickup.",
    hasAttachment: true
  },
  new_ticket: {
    sheetUrl: "https://docs.google.com/spreadsheets/d/TESTDOC#gid=532374864&range=A2"
  }
};

function previewMail(id, template) {
  return render(id, SAMPLE_TICKET, template, { ...SAMPLE_EXTRA[id], concernRows: lib.categoryRows(SAMPLE_TICKET.concerns, null, SAMPLE_TICKET.subCategories) });
}

module.exports = {
  MAX_ATTACHMENT_BYTES,
  buildMime,
  sendMail,
  COLLECTION,
  TEMPLATE_IDS,
  DEFAULT_TEMPLATES,
  TEMPLATE_FIELDS,
  REQUIRED_FIELDS,
  TEXT_FIELDS,
  FIELD_LABELS,
  PLACEHOLDERS,
  fieldsFor,
  sanitizeTemplate,
  getTemplate,
  render,
  previewMail,
  acknowledgmentMail,
  pendingMail,
  needsMoreMail,
  onProcessMail,
  resolvedMail,
  newTicketMail,
  staffEmail,
  staffReplyMail,
  overdueMail
};
