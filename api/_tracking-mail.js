/* ==========================================================================
   CONTROL CENTER — the tracking e-mail

   One notice, sent when a membership card is handed to a courier. The words come
   from api/_tracking-template.js (the office's stored template, or the default);
   this file turns them into the letter — ACTI seal, company name, teal rule, the
   details, the footer — and links the track-and-trace page.

   Nothing typed by a staff member becomes markup: the body arrives as plain
   text, is escaped line by line, and only an http(s) address on its own line is
   turned into a link.

   This module never decides to send. api/applications.js sends once, when the
   tracking number is written to the record, and keeps the answer.
   ========================================================================== */

const template = require("./_tracking-template");

const SEAL = "https://controlcenter.acti.ph/assets/acti-logo.png";
const TEAL = "#0a879e";
const TEXT = "#134f5c";
const MUTED = "#5b7c85";
const FONT = "'Poppins','Avenir Next','Century Gothic','Trebuchet MS',Arial,sans-serif";

const esc = template.esc;
const fullName = template.fullName;

const LINK = /^https?:\/\/[^\s<>"']+$/i;

function textFor(record, stored) {
  return template.compose(record, stored);
}

/* The details, in the same order in the plain text and in the letter. A row the
   record has nothing for is left out, never printed empty. */
function detailRows(values) {
  /* What the member needs to follow the parcel and recognise the card when it
     arrives. The institute and the delivery address are deliberately not printed:
     the office asked for a short notice. */
  return [
    ["Courier", values.courier],
    ["Tracking number", values.tracking],
    ["Handed over", values.shipped],
    ["Membership no.", values.membershipNumber],
    ["Certificate no.", values.certificateNumber]
  ].filter((pair) => pair[1]);
}

function subject(record, stored) {
  return textFor(record, stored).subject;
}

function text(record, stored) {
  const composed = textFor(record, stored);
  /* The body usually names the courier and the number already; the plain-text
     block adds only what it has not said, so nothing is repeated twice. */
  const rows = detailRows(composed.values).filter(([label, value]) => !composed.body.includes(value));
  if (!rows.length) return composed.body;
  return `${composed.body}\n\n${rows.map(([label, value]) => `${label}: ${value}`).join("\n")}`;
}

/* A line that is only an address becomes a link; everything else stays text. */
function line(textLine) {
  const value = String(textLine || "");
  const bare = value.trim();
  if (LINK.test(bare)) {
    return `<a href="${esc(bare)}" style="color:${TEAL};font-weight:600;word-break:break-all;">${esc(bare)}</a>`;
  }
  /* "You may track this package here: https://…" keeps its sentence */
  const inline = value.match(/^(.*?)(https?:\/\/[^\s<>"']+)(.*)$/i);
  if (inline) {
    return `${esc(inline[1])}<a href="${esc(inline[2])}" style="color:${TEAL};font-weight:600;word-break:break-all;">${esc(inline[2])}</a>${esc(inline[3])}`;
  }
  return esc(value);
}

function html(record, stored) {
  const composed = textFor(record, stored);
  const values = composed.values;
  const rows = detailRows(values);

  const paragraphs = composed.body.split(/\n{2,}/).map(block => {
    const inner = block.split("\n").map(line).join("<br>");
    return `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;">${inner}</p>`;
  }).join("");

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(composed.subject)}</title></head>
<body style="margin:0;padding:24px 12px;background:#eef4f6;font-family:${FONT};color:${TEXT};">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:14px;overflow:hidden;">
  <tr><td style="padding:22px 26px 18px;border-bottom:3px solid ${TEAL};">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr>
      <td style="width:54px;"><img src="${SEAL}" width="46" height="46" alt="ACTI seal" style="border-radius:50%;display:block;"></td>
      <td style="padding-left:12px;">
        <div style="font-size:15px;font-weight:700;letter-spacing:0.02em;color:${TEXT};">ACTI · Accounting Certification &amp; Training Institute</div>
        <div style="font-size:11px;color:${MUTED};padding-top:2px;">Membership card · courier tracking</div>
      </td>
    </tr></table>
  </td></tr>
  <tr><td style="padding:26px 26px 8px;">${paragraphs}</td></tr>
  <tr><td style="padding:0 26px 24px;">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#f6fbfc;border:1px solid #d5e8ec;border-radius:10px;">
      ${rows.map(([label, value]) => `<tr>
        <td style="padding:9px 16px;font-size:10px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${MUTED};width:44%;">${esc(label)}</td>
        <td style="padding:9px 16px;font-size:13px;font-weight:600;color:${TEXT};">${esc(value)}</td>
      </tr>`).join("")}
    </table>
  </td></tr>
  <tr><td style="padding:16px 26px 22px;border-top:1px solid #e4eef0;font-size:11px;line-height:1.6;color:${MUTED};">
    ACTI · Accounting Certification &amp; Training Institute<br>
    This message was sent once, because an application carries this e-mail address.
  </td></tr>
</table>
</body></html>`;
}

/* What the editor shows: the stored words with a sample record filled in. */
const SAMPLE = {
  firstName: "Ana", middleName: "Maria", lastName: "Cruz",
  email: "ana@example.invalid", program: "CJB", batch: "CJB BATCH 7",
  certificateNumber: "CJB-7", membershipNumber: "NCBI-2026-0017",
  shippingAddress: "123 Rizal St, Dagupan City, Pangasinan",
  awarding: {
    program: "CJB", programName: "Certified Junior Bookkeeper", designation: "Certified Junior Bookkeeper",
    institute: "NCBI", instituteName: "National Certified Bookkeepers Institute, Inc."
  },
  shipping: { courier: "J&T", trackingNumber: "JT0020033361680", shippedAt: "2026-12-21T02:00:00.000Z" }
};

function preview(stored) {
  const composed = textFor(SAMPLE, stored);
  return { subject: composed.subject, text: composed.body, link: composed.values.link };
}

module.exports = { subject, text, html, preview, SAMPLE, LINK, fullName, esc };
