/* E-mail templates: the default text, the stored text, and the route that
   edits it.  Run with:  node --test tests/*.test.js

   The layout of the e-mails stays in api/_mailer.js; only the words are data.
   These checks pin the words students and staff receive today, the category
   table, the escaping, the validation and the access rule of
   /api/concerns/templates. */

const { test, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");

const ROOT = path.join(__dirname, "..");

/* The store writes db.json into the working directory: keep that out of the repo */
const WORK_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cc-templates-test-"));
process.chdir(WORK_DIR);

const FILES = [
  "api/_supabase.js", "api/_store.js", "api/_lib.js", "api/_google.js",
  "api/_mailer.js", "api/_concerns.js", "api/concerns.js", "api/_concerns-templates.js"
].map(p => path.join(ROOT, p));

const TICKET = {
  ticketId: "TKT-2026-0001",
  student: "Juan Dela Cruz",
  concerns: "Certificate",
  submitted: "Dec 3, 2026, 10:00 AM",
  processingTime: "3-6 weeks",
  targetDate: "Dec 31, 2026"
};
const FOOTER = "This is an automated message from the Student Support Team. Please keep your ticket number for reference. To follow up, reply to this email and include your ticket number.";
const STAFF_FOOTER = "You are receiving this because at least one concern in this ticket is assigned to you in the \"Concern Categories\" sheet. This is an automated message.";
const UPLOAD_URL = "https://controlcenter.acti.ph/upload.html?ticket=TKT-2026-0001&token=abc";
const SHEET_URL = "https://docs.google.com/spreadsheets/d/DOC/edit#gid=0&range=A2";

function load() {
  for (const file of FILES) delete require.cache[require.resolve(file)];
  return {
    mailer: require(path.join(ROOT, "api/_mailer.js")),
    lib: require(path.join(ROOT, "api/_concerns.js")),
    store: require(path.join(ROOT, "api/_store.js")),
    route: require(path.join(ROOT, "api/_concerns-templates.js"))
  };
}

beforeEach(() => {
  // every test starts with a fresh database (the store keeps db.json in WORK_DIR)
  fs.rmSync(path.join(WORK_DIR, "db.json"), { force: true });
  delete process.env.CONCERNS_LOGO_URL;
  process.env.CONCERNS_PUBLIC_URL = "https://controlcenter.acti.ph";
});

after(() => {
  try { fs.rmSync(WORK_DIR, { recursive: true, force: true }); } catch (_) { /* leave it to the OS */ }
});

function makeRes() {
  const res = { statusCode: 200, headers: {}, body: "", ended: false };
  res.setHeader = (name, value) => { res.headers[String(name).toLowerCase()] = value; };
  res.writeHead = (code, headers) => { res.statusCode = code; Object.assign(res.headers, headers || {}); };
  res.end = (chunk) => {
    if (chunk !== undefined && chunk !== null) res.body += Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
    res.ended = true;
  };
  return res;
}

/* A signed-in super admin (u0 = actinst.admin@gmail.com is in the seed) */
async function signIn(m) {
  await m.store.create("sessions", { id: "s1", userId: "u0", email: "actinst.admin@gmail.com", authMethod: "google-oauth" });
}

async function call(m, method, url, body, cookie = "cc_sid=s1") {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body), "utf8")]);
  req.method = method;
  req.url = url;
  req.headers = { cookie, host: "controlcenter.acti.ph" };
  const res = makeRes();
  await m.route(req, res);
  return { status: res.statusCode, data: res.body ? JSON.parse(res.body) : null };
}

const entryOf = (data, id) => data.templates.find(t => t.id === id);

/* ---------- the default text: what students and staff receive today ---------- */

test("the default templates send the six notices", async () => {
  const m = load();

  const ack = await m.mailer.acknowledgmentMail(TICKET);
  assert.equal(ack.subject, "Student Concern Received \u2013 Ticket #TKT-2026-0001");
  assert.equal(ack.text, [
    "Hi Juan!",
    "We received your concern",
    "Thank you for reaching out to us. We have logged your submission under Ticket #TKT-2026-0001.",
    "Ticket number: TKT-2026-0001",
    "Please expect an update based on the processing time below:",
    "Certificate \u2014 3-6 weeks",
    "Please keep Ticket #TKT-2026-0001 in the subject line if you need to reply with additional details.",
    "Ticket details",
    ["Ticket number: TKT-2026-0001", "Date submitted: Dec 3, 2026, 10:00 AM", "Current status: Pending"].join("\n"),
    "Best regards,\nStudent Support Team",
    FOOTER
  ].join("\n\n"));
  assert.match(ack.html, /<div style="font-size:18px;font-weight:bold;color:#0a879e;margin:0 0 14px;">Hi Juan!<\/div>/);
  assert.match(ack.html, /<div style="font-size:11px;color:#076172;letter-spacing:1px;">TICKET NUMBER<\/div>/);
  assert.match(ack.html, /<td style="[^"]*">Ticket number<\/td>/);
  assert.match(ack.html, /<b>3-6 weeks<\/b>/);
  assert.match(ack.html, /Best regards,<br><b>Student Support Team<\/b>/);
  assert.equal(ack.html.split(FOOTER).length - 1, 1, "the footer is there, once");

  const pending = await m.mailer.pendingMail(TICKET, "");
  assert.equal(pending.subject, "Ticket #TKT-2026-0001 \u2013 Your concern is pending review");
  assert.match(pending.text, /^Hi Juan!\n\nYour concern is pending review\n\nThis is an update on your concern\.\n\nTicket number: TKT-2026-0001\n\nStatus: Pending/);
  assert.match(pending.text, /Message\n\nNo additional message was provided\./);
  assert.match(pending.html, /background:#fef3c7;color:#92400e;font-weight:bold;font-size:13px;">Pending<\/span>/);

  const more = await m.mailer.needsMoreMail({ ...TICKET, message: "Send your ID." }, UPLOAD_URL);
  assert.equal(more.subject, "Ticket #TKT-2026-0001 \u2013 Action needed: more details required");
  assert.equal(more.text, [
    "Hi Juan!",
    "We need more proof or details",
    "This is an update on your concern.",
    "Ticket number: TKT-2026-0001",
    "Status: Needs More Proof/Details",
    "We cannot proceed with your concern yet. Please send the proof or details requested below, or reply to this email and include your ticket number. Processing time will start after the additional uploads.",
    "Message from the Student Support Team",
    "Send your ID.",
    `Upload your proof: ${UPLOAD_URL}`,
    "You may upload a photo, video or PDF (up to 3 MB), or paste a link to a file.",
    "Your concern",
    "Certificate \u2014 3-6 weeks",
    "Ticket details",
    ["Ticket number: TKT-2026-0001", "Date submitted: Dec 3, 2026, 10:00 AM", "Current status: Needs More Proof/Details"].join("\n"),
    "Best regards,\nStudent Support Team",
    FOOTER
  ].join("\n\n"));
  assert.match(more.html, /<a href="https:\/\/controlcenter\.acti\.ph\/upload\.html\?ticket=TKT-2026-0001&amp;token=abc"[^>]*>Upload your proof<\/a>/);
  assert.match(more.html, /background:#ffedd5;color:#9a3412;font-weight:bold;font-size:13px;">Needs More Proof\/Details<\/span>/);

  const working = await m.mailer.onProcessMail(TICKET, "Your LMS access is fixed.");
  assert.equal(working.subject, "Ticket #TKT-2026-0001 \u2013 Your concern is now being processed");
  assert.match(working.text, /Status: On-Process[\s\S]*Message\n\nYour LMS access is fixed\./);
  assert.match(working.html, /background:#ddeef1;color:#076172;font-weight:bold;font-size:13px;">On-Process<\/span>/);

  const done = await m.mailer.resolvedMail({ ...TICKET, message: "Ready for pickup." }, true);
  assert.equal(done.subject, "Ticket #TKT-2026-0001 \u2013 Your concern has been resolved");
  assert.match(done.text, /Status: Resolved[\s\S]*Message from the Student Support Team\n\nReady for pickup\.\n\nA picture is attached for your reference\./);
  assert.match(done.html, /background:#dcfce7;color:#166534;font-weight:bold;font-size:13px;">Resolved<\/span>/);

  const staff = await m.mailer.newTicketMail(TICKET, SHEET_URL);
  assert.equal(staff.subject, "[New ticket TKT-2026-0001] Certificate - Juan Dela Cruz");
  assert.equal(staff.text, [
    "New ticket for your attention",
    "A new student concern needs your attention.",
    "Ticket number: TKT-2026-0001",
    "Concern and processing time",
    "Certificate \u2014 3-6 weeks \u2014 assigned to Mon / Eds / Abi",
    ["Ticket number: TKT-2026-0001", "Student: Juan Dela Cruz", "Target date: Dec 31, 2026", "Submitted: Dec 3, 2026, 10:00 AM"].join("\n"),
    `Open in Google Sheets: ${SHEET_URL}`,
    "To update the student, open this ticket in the Student Concerns dashboard, choose the status and write a message if needed.",
    STAFF_FOOTER
  ].join("\n\n"));
  assert.ok(!staff.text.includes("Hi Juan"), "the staff notice has no greeting");
  assert.match(staff.html, /<th style="text-align:left;padding:8px 12px;color:#076172;">Assigned admin<\/th>/);
  assert.match(staff.html, />Mon \/ Eds \/ Abi<\/td>/);
});

test("a notice without a staff message or a picture has no empty block", async () => {
  const m = load();

  const more = await m.mailer.needsMoreMail(TICKET, UPLOAD_URL);
  assert.match(more.text, /Message from the Student Support Team\n\nWe need more information before we can continue with your concern\./);

  const done = await m.mailer.resolvedMail(TICKET, false);
  assert.match(done.text, /Message from the Student Support Team\n\nNo additional message was provided\./);
  assert.ok(!/A picture is attached/.test(done.text));
  assert.ok(!/\n{3}/.test(done.text), "no blank block where the message would be");

  // without a program the sentence does not say "for your program"
  const ack = await m.mailer.acknowledgmentMail(TICKET);
  assert.match(ack.text, /We have logged your submission under Ticket #TKT-2026-0001\./);
  assert.ok(!ack.html.includes("your program"));
});

/* ---------- the category table ---------- */

test("every concern carries its processing time and the staff assigned to it", () => {
  const m = load();
  const table = [
    ["Enrollment", "within 24 hours", "Abi / Sarah / Eds / Sir Jun"],
    ["Payments and Account Balances", "2-3 days", "Sir Jun / Abi / Sarah / Eds"],
    ["Group Chat Access and Concerns", "within 24 hours", "Ten / Mon / Eds"],
    ["Learning Management System (LMS)", "within 24 hours", "Ten / Sarah / Eds / Sir Jun"],
    ["Google Meet (GMeet)- related", "within 24 hours", "Ten / Abi / Sarah"],
    ["Classes and Examinations", "within 48 hours", "Ten / Mon / Sarah"],
    ["Certificate Requests and Concerns", "3-6 weeks", "Mon / Eds / Abi"],
    ["Student ID Requests and Concerns", "3-6 weeks", "Isa / Mon / Sarah"],
    ["Renewal", "3-6 weeks", "Mon / Eds / Abi"],
    ["Tracking No. and Courier Concerns", "within 48 hours", "Sarah / Abi / Mon / Isa"],
    ["Other Concerns", "within 48 hours", "Anj / Pat / Ma'am Cham"]
  ];
  for (const [category, processing, handlers] of table) {
    const rows = m.lib.categoryRows(category);
    assert.equal(rows.length, 1, category);
    assert.equal(rows[0].category, category);
    assert.equal(rows[0].processing, processing, category);
    assert.equal(rows[0].handlers.join(" / "), handlers, category);
  }

  // a ticket with several concerns: one row each, longest SLA wins for the ticket
  const many = m.lib.categoryRows("Learning Management System (LMS), Certificate Requests and Concerns");
  assert.deepEqual(many.map(r => r.processing), ["within 24 hours", "3-6 weeks"]);
  assert.deepEqual(m.lib.slaFor("Learning Management System (LMS), Certificate Requests and Concerns", {}), { processing: "3-6 weeks", days: 30 });
  assert.deepEqual(m.lib.categoryRows(""), []);

  // the sheet's own tab wins over the built-in table
  const sheet = { sla: { enrollment: { processing: "24 hours", days: 2 } }, handlers: { enrollment: ["Ana"] } };
  assert.deepEqual(m.lib.categoryRows("Enrollment", sheet), [
    { category: "Enrollment", processing: "24 hours", days: 2, handlers: ["Ana"] }
  ]);
  // the form asks for one concern per ticket: its sub-categories belong to that row
  const withSubs = m.lib.categoryRows("Learning Management System (LMS)", null, ["Cannot access quiz", " Video not loading "]);
  assert.deepEqual(withSubs[0].subCategories, ["Cannot access quiz", "Video not loading"]);
  assert.equal(m.lib.categoryRows("Learning Management System (LMS), Renewal", null, ["Cannot access quiz"])[0].subCategories, undefined);
  // and its shorthand is written the way the approved table reads
  assert.equal(m.lib.processingLabel("24 hours"), "within 24 hours");
  assert.equal(m.lib.processingLabel("48 hours"), "within 48 hours");
  assert.equal(m.lib.processingLabel("3-6 weeks"), "3-6 weeks");
});

test("the concerns table of a notice lists every concern of the ticket", async () => {
  const m = load();
  const ticket = { ...TICKET, concerns: "Learning Management System (LMS), Certificate Requests and Concerns" };
  const mail = await m.mailer.acknowledgmentMail(ticket);
  assert.match(mail.text, /Learning Management System \(LMS\) \u2014 within 24 hours\nCertificate Requests and Concerns \u2014 3-6 weeks/);
  assert.match(mail.html, /<td style="[^"]*">Learning Management System \(LMS\)<\/td><td style="[^"]*"><b>within 24 hours<\/b><\/td>/);
  assert.match(mail.html, /<td style="[^"]*">Certificate Requests and Concerns<\/td><td style="[^"]*"><b>3-6 weeks<\/b><\/td>/);
  // students are not told which staff member handles a concern
  assert.ok(!mail.html.includes("Ten / Sarah"));

  const staff = await m.mailer.newTicketMail(ticket, SHEET_URL);
  assert.equal(staff.subject, "[New ticket TKT-2026-0001] Learning Management System (LMS) +1 more - Juan Dela Cruz");
  assert.match(staff.text, /Learning Management System \(LMS\) \u2014 within 24 hours \u2014 assigned to Ten \/ Sarah \/ Eds \/ Sir Jun\nCertificate Requests and Concerns \u2014 3-6 weeks \u2014 assigned to Mon \/ Eds \/ Abi/);
  // several concerns keep the plural headings
  assert.match(staff.text, /Concerns and processing times/);
  assert.match((await m.mailer.pendingMail(ticket, "")).text, /Concerns covered by this ticket/);
});

test("a notice shows the sub-categories and the other answers of the form", async () => {
  const m = load();
  const ticket = {
    ...TICKET,
    concerns: "Learning Management System (LMS)",
    subCategories: ["Cannot access quiz", "Video not loading"],
    description: "I cannot open the quiz.",
    answers: [
      { label: "LMS username/Full Name/Email", value: "juan.delacruz" },
      { label: "Level of Urgency", value: "Urgent" },
      { label: "Facebook Link, Number, And Address", value: "https://facebook.com/juan" }
    ]
  };

  const ack = await m.mailer.acknowledgmentMail(ticket);
  assert.match(ack.text, /Learning Management System \(LMS\) \u203a Cannot access quiz, Video not loading \u2014 within 24 hours/);
  assert.match(ack.text, /Your concern \(as submitted\)\nI cannot open the quiz\./);
  assert.match(ack.text, /Details you submitted\nLMS username\/Full Name\/Email: juan\.delacruz\nLevel of Urgency: Urgent\nFacebook Link, Number, And Address: https:\/\/facebook\.com\/juan/);
  assert.match(ack.html, /Learning Management System \(LMS\)<div style="color:#64748b;font-size:13px;">\u203a Cannot access quiz<\/div>/);
  assert.match(ack.html, /<a href="https:\/\/facebook\.com\/juan" style="color:#0a879e;">https:\/\/facebook\.com\/juan<\/a>/);

  const staff = await m.mailer.newTicketMail(ticket, SHEET_URL);
  assert.equal(staff.subject, "[New ticket TKT-2026-0001] Learning Management System (LMS) \u203a Cannot access quiz - Juan Dela Cruz");
  assert.match(staff.text, /Learning Management System \(LMS\) \u203a Cannot access quiz, Video not loading \u2014 within 24 hours \u2014 assigned to Ten \/ Sarah \/ Eds \/ Sir Jun/);
  assert.match(staff.text, /Concern\nI cannot open the quiz\.\n\nDetails from the form\n/);
  assert.ok(staff.text.indexOf("Details from the form") < staff.text.indexOf("Ticket number: TKT-2026-0001\nStudent:"), "what was submitted comes before the ticket details");

  // every status notice names the sub-category; only the first repeats the answers
  const pending = await m.mailer.pendingMail(ticket, "");
  assert.match(pending.text, /Learning Management System \(LMS\) \u203a Cannot access quiz, Video not loading \u2014 within 24 hours/);
  assert.ok(!pending.text.includes("Details you submitted"));

  // nothing to show: no empty block
  const plain = await m.mailer.acknowledgmentMail(TICKET);
  assert.ok(!plain.text.includes("Details you submitted"));
  assert.ok(!plain.text.includes("\u203a"));
});

test("the default wording follows the number of concerns; typed words are kept", async () => {
  const m = load();
  const two = { ...TICKET, concerns: "Learning Management System (LMS), Certificate Requests and Concerns" };

  const one = await m.mailer.acknowledgmentMail(TICKET);
  assert.match(one.text, /Please expect an update based on the processing time below:/);
  assert.match(one.text, /Please keep Ticket #TKT-2026-0001 in the subject line/);
  const both = await m.mailer.acknowledgmentMail(two);
  assert.match(both.text, /Because different requests are handled by different teams, please expect updates based on the processing times below:/);
  assert.match(both.text, /You may receive separate updates as each concern is resolved\./);

  assert.match((await m.mailer.pendingMail(TICKET, "")).text, /within the processing time listed below\./);
  assert.match((await m.mailer.pendingMail(two, "")).text, /within the processing times listed below\./);
  assert.match((await m.mailer.onProcessMail(TICKET, "")).text, /We will update you again as soon as it is resolved\./);
  assert.match((await m.mailer.onProcessMail(two, "")).text, /If only some of your concerns are finished/);

  // stored text that still holds the earlier default has not been edited
  await m.store.create("concerns_templates", {
    id: "acknowledgment",
    template: {
      ...m.mailer.DEFAULT_TEMPLATES.acknowledgment,
      body: "Because different requests are handled by different teams, please expect updates based on the processing times below:"
    }
  });
  assert.match((await m.mailer.acknowledgmentMail(TICKET)).text, /Please expect an update based on the processing time below:/);

  // words typed in the editor are used as they are
  await m.store.update("concerns_templates", "acknowledgment", {
    template: { ...m.mailer.DEFAULT_TEMPLATES.acknowledgment, body: "Our team will reply soon." }
  });
  const custom = await m.mailer.acknowledgmentMail(two);
  assert.match(custom.text, /Our team will reply soon\./);
  assert.ok(!custom.text.includes("processing times below"));
});

/* ---------- the stored text ---------- */

test("stored text replaces the default; a broken record falls back to it", async () => {
  const m = load();
  await m.store.create("concerns_templates", {
    id: "acknowledgment",
    template: {
      ...m.mailer.DEFAULT_TEMPLATES.acknowledgment,
      subject: "Ticket {{ticket_id}} received",
      body: "We got your {{concern}} request."
    }
  });

  const edited = await m.mailer.acknowledgmentMail(TICKET);
  assert.equal(edited.subject, "Ticket TKT-2026-0001 received");
  assert.equal(edited.text.split("\n\n").slice(0, 2).join("\n\n"), "Hi Juan!\n\nWe received your concern");
  assert.match(edited.text, /We got your Certificate request\./);

  // a record that could not have been saved through the editor
  await m.store.update("concerns_templates", "acknowledgment", { template: { subject: 5 } });
  const fallback = await m.mailer.acknowledgmentMail(TICKET);
  assert.equal(fallback.subject, "Student Concern Received \u2013 Ticket #TKT-2026-0001");
});

test("text saved by the older editor keeps its words and gains the new fields", async () => {
  const m = load();
  await m.store.create("concerns_templates", {
    id: "resolved",
    template: {
      subject: "Resolved: {{ticket_id}}",
      greeting: "Your concern is resolved",
      body: "We are done with your {{concern}} request.",
      closing: "Thank you",
      footer: "Do not reply.",
      showDetails: true
    }
  });

  const mail = await m.mailer.resolvedMail({ ...TICKET, message: "Ready." }, false);
  assert.equal(mail.subject, "Resolved: TKT-2026-0001");
  assert.equal(mail.text.split("\n\n").slice(0, 3).join("\n\n"), "Your concern is resolved\n\nYour concern has been resolved\n\nThis is an update on your concern.");
  assert.match(mail.text, /We are done with your Certificate request\./);
  assert.match(mail.text, /Thank you\n\nDo not reply\.$/);
});

test("a database that cannot be reached never stops an e-mail", async () => {
  const m = load();
  const real = m.store.get;
  m.store.get = async () => { throw new Error("Supabase 503: down"); };
  try {
    const ack = await m.mailer.acknowledgmentMail(TICKET);
    assert.equal(ack.subject, "Student Concern Received \u2013 Ticket #TKT-2026-0001");
  } finally {
    m.store.get = real;
  }
});

test("typed text cannot inject HTML, and an unknown placeholder stays visible", async () => {
  const m = load();
  const template = {
    ...m.mailer.DEFAULT_TEMPLATES.acknowledgment,
    body: "Hi {{student}},\n\n<script>alert(1)</script> & <b>bold</b> {{unknown}}"
  };
  const mail = await m.mailer.acknowledgmentMail({ ...TICKET, student: '<img src=x onerror=alert(1)>' }, template);

  assert.ok(!mail.html.includes("<script>"), "no script tag reaches the e-mail");
  assert.equal(mail.html.split(FOOTER).length - 1, 1);
  assert.ok(!mail.html.includes("<img src=x"), "no image tag from the student's name");
  assert.equal(mail.html.split("<img").length - 1, 1, "the only image is the seal in the header");
  assert.ok(mail.html.includes("&lt;script&gt;alert(1)&lt;/script&gt; &amp; &lt;b&gt;bold&lt;/b&gt; {{unknown}}"));
  assert.ok(mail.text.includes('<img src=x onerror=alert(1)>'), "the plain-text part keeps the name as typed");
});

test("the details table can be switched off", async () => {
  const m = load();
  const mail = await m.mailer.acknowledgmentMail(TICKET, { ...m.mailer.DEFAULT_TEMPLATES.acknowledgment, showDetails: false });
  assert.ok(!mail.text.includes("Date submitted:"));
  assert.ok(!mail.html.includes("Date submitted</td>"), "no details table, the layout tables stay");
  assert.match(mail.text, /Ticket number: TKT-2026-0001/, "the ticket number box stays");
});

/* ---------- validation ---------- */

test("sanitizeTemplate accepts text and rejects what would break an e-mail", () => {
  const m = load();
  const { sanitizeTemplate, DEFAULT_TEMPLATES } = m.mailer;

  assert.throws(() => sanitizeTemplate("nope", {}), /Unknown e-mail template/);
  assert.throws(() => sanitizeTemplate("resolved", "text"), /must be an object/);
  assert.throws(() => sanitizeTemplate("resolved", { ...DEFAULT_TEMPLATES.resolved, subject: "  " }), /Subject cannot be empty/);
  assert.throws(() => sanitizeTemplate("resolved", { ...DEFAULT_TEMPLATES.resolved, body: "" }), /Message cannot be empty/);
  assert.throws(() => sanitizeTemplate("resolved", { ...DEFAULT_TEMPLATES.resolved, heading: "" }), /Heading cannot be empty/);
  assert.throws(() => sanitizeTemplate("resolved", { ...DEFAULT_TEMPLATES.resolved, intro: "" }), /Opening cannot be empty/);
  assert.throws(() => sanitizeTemplate("resolved", { ...DEFAULT_TEMPLATES.resolved, greeting: "" }), /Greeting cannot be empty/);
  assert.throws(() => sanitizeTemplate("resolved", { ...DEFAULT_TEMPLATES.resolved, greeting: 7 }), /Greeting must be text/);
  assert.throws(() => sanitizeTemplate("resolved", { ...DEFAULT_TEMPLATES.resolved, subject: 7 }), /Subject must be text/);
  assert.throws(() => sanitizeTemplate("resolved", { ...DEFAULT_TEMPLATES.resolved, showDetails: "yes" }), /must be on or off/);
  assert.throws(() => sanitizeTemplate("resolved", { ...DEFAULT_TEMPLATES.resolved, subject: "x".repeat(201) }), /Subject is too long/);

  // a button only makes sense where there is a link; a picture note only where a picture can be attached
  const ack = sanitizeTemplate("acknowledgment", { ...DEFAULT_TEMPLATES.acknowledgment, buttonLabel: "Upload", attachmentNote: "Picture" });
  assert.equal(ack.buttonLabel, undefined);
  assert.equal(ack.attachmentNote, undefined);
  const more = sanitizeTemplate("needs_more", { ...DEFAULT_TEMPLATES.needs_more, buttonLabel: "Send it" });
  assert.equal(more.buttonLabel, "Send it");
  const staff = sanitizeTemplate("new_ticket", { ...DEFAULT_TEMPLATES.new_ticket, greeting: "Hi" });
  assert.equal(staff.greeting, undefined, "the staff notice has no greeting");
  assert.throws(() => sanitizeTemplate("new_ticket", { ...DEFAULT_TEMPLATES.new_ticket, buttonLabel: "" }), /Button label cannot be empty/);

  // unknown fields are dropped, line endings normalised, edges trimmed
  const clean = sanitizeTemplate("resolved", { ...DEFAULT_TEMPLATES.resolved, body: "  Hello\r\nWorld  ", html: "<b>x</b>" });
  assert.deepEqual(Object.keys(clean).sort(), ["attachmentNote", "body", "closing", "footer", "greeting", "heading", "intro", "showDetails", "subject"]);
  assert.equal(clean.body, "Hello\nWorld");

  // the preview accepts a half-filled form
  const partial = sanitizeTemplate("resolved", { body: "Only this" }, { strict: false });
  assert.equal(partial.body, "Only this");
  assert.equal(partial.subject, DEFAULT_TEMPLATES.resolved.subject);
  assert.equal(partial.greeting, DEFAULT_TEMPLATES.resolved.greeting);
  assert.equal(partial.heading, DEFAULT_TEMPLATES.resolved.heading);
});

test("the header shows the ACTI seal from the public address, in Poppins", async () => {
  const m = load();

  let mail = await m.mailer.acknowledgmentMail(TICKET);
  assert.match(mail.html, /<img src="https:\/\/controlcenter\.acti\.ph\/assets\/acti-logo\.png" alt="ACTI, INC\." width="120"/);
  assert.match(mail.html, /<div style="font-size:22px;font-weight:bold;letter-spacing:1px;color:#0a879e;">ACTI, INC\.<\/div>/);
  assert.match(mail.html, />Accounting Certification &amp; Training Institute<\/div>/);
  assert.match(mail.html, /border-top:2px solid #0a879e;margin:18px 0 22px;/);
  assert.match(mail.html, /family=Poppins:wght@400;600;700/);
  assert.match(mail.html, /font-family:'Poppins','Avenir Next','Century Gothic','Trebuchet MS',Arial,sans-serif/);
  assert.ok(mail.html.length < 20 * 1024, "far below the size where Gmail clips a message");

  // no public address: the seal would never load, so the header is text only
  delete process.env.CONCERNS_PUBLIC_URL;
  mail = await m.mailer.acknowledgmentMail(TICKET);
  assert.ok(!mail.html.includes("<img"));
  assert.match(mail.html, />ACTI, INC\.<\/div>/);

  process.env.CONCERNS_LOGO_URL = "https://cdn.example.com/seal.png";
  mail = await m.mailer.acknowledgmentMail(TICKET);
  assert.match(mail.html, /<img src="https:\/\/cdn\.example\.com\/seal\.png"/);
});

/* ---------- the route ---------- */

test("templates need a session and Student Concerns access", async () => {
  const m = load();
  assert.equal((await call(m, "GET", "/api/concerns/templates", undefined, "")).status, 401);

  await signIn(m);
  assert.equal((await call(m, "GET", "/api/concerns/templates")).status, 200);

  // an admin whose permissions do not include Student Concerns
  await m.store.create("users", { id: "u8", email: "other@gmail.com", name: "Other", role: "admin", status: "active" });
  await m.store.create("admins", { id: "a8", email: "other@gmail.com", name: "Other", permissions: ["dashboard"] });
  await m.store.create("sessions", { id: "s8", userId: "u8" , authMethod: "google-oauth" });
  const denied = await call(m, "GET", "/api/concerns/templates", undefined, "cc_sid=s8");
  assert.equal(denied.status, 403);

  // the same admin, allowed to open Student Concerns
  await m.store.update("admins", "a8", { permissions: ["studentconcerns"] });
  assert.equal((await call(m, "GET", "/api/concerns/templates", undefined, "cc_sid=s8")).status, 200);

  // a signed-in staff member
  await m.store.create("users", { id: "u9", email: "staff@example.com", name: "Staff", role: "staff", status: "active" });
  await m.store.create("employees", { id: "e9", email: "staff@example.com", name: "Staff", type: "staff", status: "Regular", enrolled: true });
  await m.store.create("sessions", { id: "s9", userId: "u9" , authMethod: "google-oauth" });
  const staff = await call(m, "PUT", "/api/concerns/templates", { id: "resolved", template: m.mailer.DEFAULT_TEMPLATES.resolved }, "cc_sid=s9");
  assert.equal(staff.status, 403);
  assert.equal(await m.store.get("concerns_templates", "resolved"), null, "nothing was saved");
});

test("GET lists the six templates with the default text, their fields and the placeholders", async () => {
  const m = load();
  await signIn(m);
  const { status, data } = await call(m, "GET", "/api/concerns/templates");
  assert.equal(status, 200);
  assert.deepEqual(data.templates.map(t => t.id), ["acknowledgment", "pending", "needs_more", "on_process", "resolved", "new_ticket"]);
  assert.deepEqual(data.templates.map(t => t.label), ["Received", "Pending", "Needs more info", "On-Process", "Resolved", "Staff notice"]);
  assert.ok(data.templates.every(t => t.isDefault && t.template.subject && (t.template.body || t.template.intro)));
  assert.deepEqual(entryOf(data, "resolved").template, m.mailer.DEFAULT_TEMPLATES.resolved);
  assert.deepEqual(entryOf(data, "resolved").fields.map(f => f.key), ["subject", "greeting", "heading", "intro", "body", "attachmentNote", "closing", "footer", "showDetails"]);
  assert.deepEqual(entryOf(data, "resolved").fields.filter(f => f.required).map(f => f.key), ["subject", "greeting", "heading", "intro", "body", "footer"]);
  assert.deepEqual(entryOf(data, "new_ticket").fields.map(f => f.key), ["subject", "heading", "intro", "buttonLabel", "note", "footer", "showDetails"]);
  assert.ok(data.placeholders.some(([token]) => token === "{{student}}"));
  assert.ok(data.placeholders.some(([token]) => token === "{{first_name}}"));
  assert.ok(data.placeholders.some(([token]) => token === "{{upload_url}}"));
  assert.ok(data.placeholders.some(([token]) => token === "{{sheet_url}}"));
});

test("PUT saves the text, the next e-mail uses it, and the change is audited", async () => {
  const m = load();
  await signIn(m);
  const template = {
    ...m.mailer.DEFAULT_TEMPLATES.resolved,
    subject: "Ticket {{ticket_id}} is closed",
    body: "Hi {{student}},\n\nYour {{concern}} concern is done."
  };
  const saved = await call(m, "PUT", "/api/concerns/templates", { id: "resolved", template });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.template.isDefault, false);
  assert.equal(saved.data.template.updatedBy, "actinst.admin@gmail.com");
  assert.match(saved.data.template.updatedAt, /^\d{4}-\d{2}-\d{2}T/);

  const listed = await call(m, "GET", "/api/concerns/templates");
  assert.equal(entryOf(listed.data, "resolved").template.subject, "Ticket {{ticket_id}} is closed");
  assert.equal(entryOf(listed.data, "acknowledgment").isDefault, true, "the other templates are untouched");

  const mail = await m.mailer.resolvedMail(TICKET, false);
  assert.equal(mail.subject, "Ticket TKT-2026-0001 is closed");
  assert.match(mail.text, /Your Certificate concern is done\./);

  const audit = await m.store.list("audit");
  assert.ok(audit.some(a => a.action === "concern_template_saved" && a.target === "resolved"));
});

test("PUT refuses what the editor would refuse, and saves nothing", async () => {
  const m = load();
  await signIn(m);
  const base = m.mailer.DEFAULT_TEMPLATES.acknowledgment;

  assert.equal((await call(m, "PUT", "/api/concerns/templates", { id: "nope", template: base })).status, 400);
  const empty = await call(m, "PUT", "/api/concerns/templates", { id: "acknowledgment", template: { ...base, subject: "" } });
  assert.equal(empty.status, 400);
  assert.match(empty.data.error, /Subject cannot be empty/);
  const noHeading = await call(m, "PUT", "/api/concerns/templates", { id: "acknowledgment", template: { ...base, heading: "" } });
  assert.equal(noHeading.status, 400);
  assert.match(noHeading.data.error, /Heading cannot be empty/);
  const long = await call(m, "PUT", "/api/concerns/templates", { id: "acknowledgment", template: { ...base, body: "x".repeat(6001) } });
  assert.equal(long.status, 400);
  assert.match(long.data.error, /Message is too long/);

  assert.equal(await m.store.get("concerns_templates", "acknowledgment"), null);
  assert.equal(await m.store.get("concerns_templates", "nope"), null);
});

test("DELETE brings the default text back, and is safe to repeat", async () => {
  const m = load();
  await signIn(m);
  const base = m.mailer.DEFAULT_TEMPLATES.needs_more;
  await call(m, "PUT", "/api/concerns/templates", { id: "needs_more", template: { ...base, subject: "Edited" } });
  assert.equal((await m.mailer.needsMoreMail(TICKET, UPLOAD_URL)).subject, "Edited");

  const first = await call(m, "DELETE", "/api/concerns/templates?id=needs_more");
  assert.equal(first.status, 200);
  assert.equal(first.data.template.isDefault, true);
  assert.equal(first.data.template.template.subject, base.subject);
  assert.equal((await m.mailer.needsMoreMail(TICKET, UPLOAD_URL)).subject, "Ticket #TKT-2026-0001 \u2013 Action needed: more details required");

  assert.equal((await call(m, "DELETE", "/api/concerns/templates?id=needs_more")).status, 200);
  assert.equal((await call(m, "DELETE", "/api/concerns/templates?id=nope")).status, 400);
});

test("the preview renders the typed text with a sample ticket and saves nothing", async () => {
  const m = load();
  await signIn(m);
  const base = m.mailer.DEFAULT_TEMPLATES.needs_more;
  const { status, data } = await call(m, "POST", "/api/concerns/templates/preview", {
    id: "needs_more",
    template: { ...base, subject: "Proof for {{ticket_id}}", body: "Hi {{student}},\n\n{{message}}", buttonLabel: "Send proof" }
  });
  assert.equal(status, 200);
  assert.equal(data.preview.subject, "Proof for TKT-2026-0001");
  assert.match(data.preview.text, /Hi Ana Reyes,/);
  assert.match(data.preview.text, /Please upload a clear photo/);
  assert.match(data.preview.html, />Send proof<\/a>/);
  assert.equal(await m.store.get("concerns_templates", "needs_more"), null, "a preview is not a save");

  // the staff notice previews with the assigned admins and the sheet link
  const staff = await call(m, "POST", "/api/concerns/templates/preview", { id: "new_ticket", template: m.mailer.DEFAULT_TEMPLATES.new_ticket });
  assert.equal(staff.status, 200);
  assert.equal(staff.data.preview.subject, "[New ticket TKT-2026-0001] Learning Management System (LMS) \u203a Cannot access quiz - Ana Reyes");
  assert.match(staff.data.preview.html, />Open in Google Sheets<\/a>/);

  // a half-filled form still previews, with the default for what is missing
  const partial = await call(m, "POST", "/api/concerns/templates/preview", { id: "resolved", template: { body: "Done, {{student}}." } });
  assert.equal(partial.status, 200);
  assert.equal(partial.data.preview.subject, "Ticket #TKT-2026-0001 \u2013 Your concern has been resolved");
  assert.match(partial.data.preview.text, /Done, Ana Reyes\./);

  assert.equal((await call(m, "POST", "/api/concerns/templates/preview", { id: "nope", template: base })).status, 400);
  assert.equal((await call(m, "POST", "/api/concerns/templates/preview", { id: "resolved", template: { body: 5 } })).status, 400);
  assert.equal((await call(m, "PATCH", "/api/concerns/templates")).status, 405);
});
