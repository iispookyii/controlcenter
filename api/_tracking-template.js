/* ==========================================================================
   CONTROL CENTER — the tracking e-mail's words

   The office writes this notice itself: a subject and a body with
   {{placeholders}}, stored in the database (collection "membership_templates",
   one row, id "tracking"). Nothing a staff member types becomes markup — the
   body is plain text, and the HTML version is built from it by _tracking-mail.js
   with every value escaped.

   A line whose placeholder had no value is dropped instead of printed half
   finished: "You may track this package here: " never reaches a member. Values
   are never invented either — a record without a tracking number never gets a
   notice at all (see api/applications.js).

   The courier's track-and-trace page is the official J&T one by default and can
   be pointed elsewhere with JNT_TRACK_URL; a "{{tracking}}" inside that value is
   replaced by the number, so the link can open the parcel directly.
   ========================================================================== */

const COLLECTION = "membership_templates";
const ID = "tracking";

const PLACEHOLDERS = [
  { key: "member", about: "the member's full name" },
  { key: "first", about: "first name" },
  { key: "last", about: "last name" },
  { key: "tracking", about: "the tracking number" },
  { key: "courier", about: "the courier (J&T, LBC …)" },
  { key: "link", about: "the courier's track-and-trace page" },
  { key: "courierHelp", about: "one sentence naming where the member follows the parcel up (the courier, not the office)" },
  { key: "courierPhone", about: "the courier's hotline, when it is known" },
  { key: "institute", about: "the institute that awarded the designation" },
  { key: "designation", about: "the designation awarded" },
  { key: "program", about: "the program" },
  { key: "address", about: "where the card is going" },
  { key: "shipped", about: "the date it was handed over" },
  { key: "membershipNumber", about: "the membership number, when there is one" },
  { key: "certificateNumber", about: "the certificate number, when there is one" }
];

/* Who answers a question about a parcel: the courier, not the office. Each entry
   is what the member can actually use, and the sentence in {{courierHelp}} is
   built from it so the office is never the one chasing the parcel. */
const COURIER_CONTACTS = {
  /* Only the numbers that are published by the courier itself are printed; every
     other courier gets its own tracking page and no guesswork. */
  jt: { label: "J&T Express", phone: "(02) 8911-1888", site: "https://www.jtexpress.ph/trajectoryQuery" },
  lbc: { label: "LBC Express", phone: "", site: "https://www.lbcexpress.com/track" },
  "2go": { label: "2GO", phone: "", site: "https://www.2go.com.ph" },
  dhl: { label: "DHL", phone: "", site: "https://www.dhl.com/ph-en/home/tracking.html" }
};

function courierContact(record) {
  const courier = String(((record && record.shipping) || {}).courier || "").trim().toLowerCase();
  const key = courier.replace(/[^a-z0-9]/g, "");
  if (!key) return null;
  if (key === "jt" || key === "jandt" || key === "jtexpress") return COURIER_CONTACTS.jt;
  return COURIER_CONTACTS[key] || null;
}

const DEFAULT_SUBJECT = "Your ACTI certificate and membership ID are on their way · {{courier}} {{tracking}}";

const DEFAULT_BODY = `Hello {{member}},

Your certificate and membership ID have been sent via {{courier}}.

Tracking number: {{tracking}}

You may track this package here: {{link}}

{{courierHelp}}

ACTI · Accounting Certification & Training Institute`;

const MAX_SUBJECT = 200;
const MAX_BODY = 4000;

const esc = (value) => String(value === null || value === undefined ? "" : value)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const fullName = (record) => [record && record.firstName, record && record.middleName, record && record.lastName]
  .filter(Boolean).join(" ").trim();

const day = (value) => {
  const at = new Date(String(value || ""));
  if (!at || Number.isNaN(at.getTime())) return "";
  return at.toLocaleDateString("en-PH", { timeZone: "Asia/Manila", year: "numeric", month: "long", day: "numeric" });
};

/* The official J&T track-and-trace page. The number travels in the query string
   so the page opens on the parcel where the courier supports it, and is printed
   in the message in any case. Other couriers have no link here rather than a
   guessed one. */
function trackLink(record) {
  const ship = (record && record.shipping) || {};
  const tracking = String(ship.trackingNumber || "").trim();
  if (!tracking) return "";
  const contact = courierContact(record);
  /* J&T opens the parcel itself; a courier without a known page gets no link
     rather than a guessed one. */
  if (contact && contact.label === "J&T Express") {
    const base = String(process.env.JNT_TRACK_URL || "https://www.jtexpress.ph/trajectoryQuery?orderNum={{tracking}}").trim();
    return base.includes("{{tracking}}")
      ? base.replace(/\{\{tracking\}\}/g, encodeURIComponent(tracking))
      : base;
  }
  return contact ? contact.site : "";
}

function courierHelpFor(record) {
  const contact = courierContact(record);
  const ship = (record && record.shipping) || {};
  const named = String(ship.courier || "").trim();
  if (contact) {
    const parts = [];
    if (trackLink(record)) parts.push("track it at the link above");
    else parts.push("ask them where it is");
    if (contact.phone) parts.push(`call their hotline ${contact.phone}`);
    return `${contact.label} can tell you where the parcel is${parts.length ? `: ${parts.join(", or ")}` : ""}. Keep this tracking number for them.`;
  }
  return `If the parcel has not moved after a few days, ask ${named || "the courier"} directly — the courier can see every scan, and the tracking number is all they need.`;
}

function valuesFor(record) {
  const ship = (record && record.shipping) || {};
  const awarding = (record && record.awarding) || {};
  return {
    member: fullName(record) || String((record && record.email) || ""),
    first: String((record && record.firstName) || ""),
    last: String((record && record.lastName) || ""),
    tracking: String(ship.trackingNumber || ""),
    /* The sentence has to read even when the courier was not recorded */
    courier: String(ship.courier || "the courier"),
    link: trackLink(record),
    courierPhone: (courierContact(record) || {}).phone || "",
    /* One ready sentence, always complete: the member asks the courier, and the
       office is not the one chasing the parcel. */
    courierHelp: courierHelpFor(record),
    institute: awarding.instituteName || awarding.institute || "",
    designation: awarding.designation || "",
    program: [record && record.program, awarding.programName].filter(Boolean).join(" · "),
    address: String((record && record.shippingAddress) || ""),
    shipped: day(ship.shippedAt),
    membershipNumber: String((record && record.membershipNumber) || ""),
    certificateNumber: String((record && record.certificateNumber) || "")
  };
}

/* A line that only ever held an empty placeholder is dropped, not left with a
   dangling label. Blank runs collapse to one blank line. */
function fill(template, values) {
  const lines = String(template || "").replace(/\r\n?/g, "\n").split("\n").map(line => {
    const used = [];
    const text = line.replace(/\{\{\s*([a-zA-Z]+)\s*\}\}/g, (whole, name) => {
      if (!(name in values)) return whole;
      used.push(values[name]);
      return values[name];
    });
    if (!text.trim() && line.trim()) return null;
    if (used.length && used.every(value => !String(value || "").trim()) && /[:—·-]\s*$/.test(text.trim())) return null;
    return text;
  }).filter(line => line !== null);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function defaults() {
  return { subject: DEFAULT_SUBJECT, body: DEFAULT_BODY };
}

/* What is stored, or the default when nothing sensible is. A stored template
   that would empty the subject is refused at save time, so this stays a guard
   against a bad row, not a validation path. */
function sanitize(template) {
  const subject = String((template && template.subject) || "").replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, MAX_SUBJECT);
  const body = String((template && template.body) || "").replace(/\r\n?/g, "\n").trim().slice(0, MAX_BODY);
  return { subject: subject || DEFAULT_SUBJECT, body: body || DEFAULT_BODY };
}

function validate(template) {
  const cleaned = sanitize(template);
  if (String((template && template.subject) || "").replace(/\s+/g, "") && !cleaned.subject) return { error: "The subject cannot be empty" };
  if (String((template && template.body) || "").replace(/\s+/g, "") === "") return { error: "The body cannot be empty" };
  if (!/\{\{\s*subject\s*\}\}/i.test(cleaned.subject) && !/[a-z0-9]/i.test(cleaned.subject.replace(/\{\{[^}]*\}\}/g, ""))) {
    return { error: "The subject needs some words of its own, not only placeholders" };
  }
  return { ok: true, template: cleaned };
}

/* The notice for one record, from a template (stored or default). */
function compose(record, template) {
  const values = valuesFor(record);
  const source = sanitize(template);
  const subject = fill(source.subject, values).replace(/\s+/g, " ").trim();
  const body = fill(source.body, values);
  return { subject, body, values };
}

module.exports = {
  COLLECTION, COURIER_CONTACTS, courierContact, courierHelpFor, ID, PLACEHOLDERS, DEFAULT_SUBJECT, DEFAULT_BODY, MAX_SUBJECT, MAX_BODY,
  defaults, sanitize, validate, compose, fill, valuesFor, trackLink, fullName, esc
};
