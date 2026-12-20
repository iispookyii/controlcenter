/* ==========================================================================
   CONTROL CENTER — the tracking e-mail

   One notice, sent when a membership card is handed to a courier: the institute
   that awarded the designation, the member's name, the courier, the tracking
   number and the address the card is going to. Text and HTML are built here so
   the words can be tested without sending anything.

   The layout follows the Student Concerns notice — ACTI seal, company name, teal
   rule, greeting, the details, the footer — and nothing the office types is ever
   pasted in raw: every value is escaped and the sentence is ours.

   This module never decides to send. api/applications.js sends once, when the
   tracking number is written to the record, and keeps the answer.
   ========================================================================== */

const SEAL = "https://controlcenter.acti.ph/assets/acti-logo.png";
const TEAL = "#0a879e";
const TEXT = "#134f5c";
const MUTED = "#5b7c85";
const FONT = "'Poppins','Avenir Next','Century Gothic','Trebuchet MS',Arial,sans-serif";

const esc = (value) => String(value === null || value === undefined ? "" : value)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const fullName = (record) => [record && record.firstName, record && record.middleName, record && record.lastName]
  .filter(Boolean).join(" ").trim();

const day = (value) => {
  const at = new Date(String(value || ""));
  if (!at || Number.isNaN(at.getTime())) return "";
  return at.toLocaleDateString("en-PH", { timeZone: "Asia/Manila", year: "numeric", month: "long", day: "numeric" });
};

/* Everything the notice says, from the record and nothing else. A missing
   institute or address leaves the line out rather than printing a guess. */
function details(record) {
  const ship = (record && record.shipping) || {};
  const awarding = (record && record.awarding) || {};
  const member = fullName(record) || record.email || "member";
  return {
    member,
    institute: awarding.instituteName || awarding.institute || "",
    designation: awarding.designation || "",
    program: record.program || "",
    programName: awarding.programName || "",
    membershipNumber: record.membershipNumber || "",
    certificateNumber: record.certificateNumber || "",
    courier: ship.courier || "",
    trackingNumber: ship.trackingNumber || "",
    shippedOn: day(ship.shippedAt),
    address: record.shippingAddress || ""
  };
}

function subject(record) {
  const d = details(record);
  return d.trackingNumber
    ? `Your ACTI membership card is on its way · ${d.courier || "courier"} ${d.trackingNumber}`.replace(/\s+/g, " ").trim()
    : "Your ACTI membership card is on its way";
}

function text(record) {
  const d = details(record);
  const lines = [
    `Hello ${d.member},`,
    "",
    `Your membership card has been handed to ${d.courier || "the courier"}${d.trackingNumber ? ` under tracking number ${d.trackingNumber}` : ""}.`
  ];
  if (d.address) lines.push("", `It is going to: ${d.address}`);
  if (d.institute) lines.push("", `Awarded by: ${d.institute}${d.designation ? ` — ${d.designation}` : ""}`);
  if (d.membershipNumber || d.certificateNumber) {
    lines.push("", [d.membershipNumber ? `Membership no. ${d.membershipNumber}` : "", d.certificateNumber ? `Certificate no. ${d.certificateNumber}` : ""]
      .filter(Boolean).join(" · "));
  }
  lines.push(
    "",
    "Keep this tracking number. If the parcel has not arrived after a few days, reply to this message and the office will follow it up with the courier.",
    "",
    "ACTI · Accounting Certification & Training Institute",
    "This message was sent because an application carries this e-mail address."
  );
  return lines.join("\n");
}

function html(record) {
  const d = details(record);
  const rows = [
    ["Courier", d.courier],
    ["Tracking number", d.trackingNumber],
    ["Handed over", d.shippedOn],
    ["Awarded by", [d.institute, d.designation].filter(Boolean).join(" · ")],
    ["Program", [d.program, d.programName].filter(Boolean).join(" · ")],
    ["Membership no.", d.membershipNumber],
    ["Certificate no.", d.certificateNumber],
    ["Delivering to", d.address]
  ].filter(([, value]) => value);

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(subject(record))}</title></head>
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
  <tr><td style="padding:26px;">
    <p style="margin:0 0 12px;font-size:14px;">Hello <b>${esc(d.member)}</b>,</p>
    <p style="margin:0 0 18px;font-size:14px;line-height:1.65;">
      Your membership card has been handed to <b>${esc(d.courier || "the courier")}</b>${d.trackingNumber ? ` under tracking number <b>${esc(d.trackingNumber)}</b>` : ""}.
      Keep the number below; if the parcel has not arrived after a few days, reply to this message and the office will follow it up with the courier.
    </p>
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

module.exports = { subject, text, html, details, fullName };
