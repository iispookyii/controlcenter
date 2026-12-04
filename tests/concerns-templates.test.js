/* E-mail templates: the default text, the stored text, and the route that
   edits it.  Run with:  node --test tests/*.test.js

   The layout of the e-mails stays in api/_mailer.js; only the words are data.
   These checks pin the words students receive today, the escaping, the
   validation and the access rule of /api/concerns/templates. */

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
  "api/supabase.js", "api/store.js", "api/_lib.js", "api/_google.js",
  "api/_mailer.js", "api/_concerns.js", "api/concerns.js", "api/concerns-templates.js"
].map(p => path.join(ROOT, p));

const TICKET = {
  ticketId: "TKT-2026-0001",
  student: "Juan Dela Cruz",
  concerns: "Certificate",
  submitted: "Dec 3, 2026, 10:00 AM",
  processingTime: "3-6 weeks",
  targetDate: "Dec 31, 2026"
};
const DETAILS = [
  "Ticket ID: TKT-2026-0001",
  "Concern: Certificate",
  "Submitted: Dec 3, 2026, 10:00 AM",
  "Processing time: 3-6 weeks",
  "Target date: Dec 31, 2026"
].join("\n");
const FOOTER = "This is an automated message from ACTI, Inc. Please do not reply to this e-mail.";
const UPLOAD_URL = "https://controlcenter.acti.ph/upload.html?ticket=TKT-2026-0001&token=abc";

function load() {
  for (const file of FILES) delete require.cache[require.resolve(file)];
  return {
    mailer: require(path.join(ROOT, "api/_mailer.js")),
    store: require(path.join(ROOT, "api/store.js")),
    route: require(path.join(ROOT, "api/concerns-templates.js"))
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
  await m.store.create("sessions", { id: "s1", userId: "u0", email: "actinst.admin@gmail.com" });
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

/* ---------- the default text: what students receive today ---------- */

test("the default templates send the three notices", async () => {
  const m = load();

  const ack = await m.mailer.acknowledgmentMail(TICKET);
  assert.equal(ack.subject, "We received your concern (TKT-2026-0001)");
  assert.equal(ack.text, [
    "Hi Juan Dela Cruz!",
    "We received your concern and it is now queued for our staff. Keep your Ticket ID for reference.",
    DETAILS,
    "We will send you another e-mail when there is an update.",
    FOOTER
  ].join("\n\n"));
  assert.match(ack.html, /<h1 style="[^"]*color:#0e90a2;">Hi Juan Dela Cruz!<\/h1>/);
  assert.match(ack.html, /<td style="[^"]*">Ticket ID<\/td>/);
  assert.equal(ack.html.split(FOOTER).length - 1, 1, "the 'do not reply' line is the footer, once");

  const more = await m.mailer.needsMoreMail({ ...TICKET, message: "Send your ID." }, UPLOAD_URL);
  assert.equal(more.subject, "Action needed: more details for TKT-2026-0001");
  assert.equal(more.text, [
    "Hi Juan Dela Cruz!",
    "Send your ID.",
    `Please send the needed proof using this link:\n${UPLOAD_URL}`,
    "You may upload a photo, video or PDF (up to 3 MB), or paste a link to a file. Processing time will start after the additional uploads.",
    DETAILS,
    FOOTER
  ].join("\n\n"));
  assert.match(more.html, /<a href="https:\/\/controlcenter\.acti\.ph\/upload\.html\?ticket=TKT-2026-0001&amp;token=abc"[^>]*>Upload your proof<\/a>/);

  const done = await m.mailer.resolvedMail({ ...TICKET, message: "Ready for pickup." }, true);
  assert.equal(done.subject, "Resolved: TKT-2026-0001");
  assert.equal(done.text, [
    "Hi Juan Dela Cruz!",
    "Your concern has been resolved.",
    "Ready for pickup.",
    "A picture is attached for your reference.",
    DETAILS,
    FOOTER
  ].join("\n\n"));
});

test("without a staff message or a picture there are no empty lines", async () => {
  const m = load();

  const more = await m.mailer.needsMoreMail(TICKET, UPLOAD_URL);
  assert.match(more.text, /We need more information before we can continue with your concern\./);

  const done = await m.mailer.resolvedMail(TICKET, false);
  assert.equal(done.text, [
    "Hi Juan Dela Cruz!",
    "Your concern has been resolved.",
    DETAILS,
    FOOTER
  ].join("\n\n"));
  assert.ok(!/A picture is attached/.test(done.text));
  assert.ok(!/\n{3}/.test(done.text), "no blank block where the message would be");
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
  assert.equal(edited.text.split("\n\n").slice(0, 2).join("\n\n"), "Hi Juan Dela Cruz!\n\nWe got your Certificate request.");

  // a record that could not have been saved through the editor
  await m.store.update("concerns_templates", "acknowledgment", { template: { subject: 5 } });
  const fallback = await m.mailer.acknowledgmentMail(TICKET);
  assert.equal(fallback.subject, "We received your concern (TKT-2026-0001)");
});

test("a database that cannot be reached never stops an e-mail", async () => {
  const m = load();
  const real = m.store.get;
  m.store.get = async () => { throw new Error("Supabase 503: down"); };
  try {
    const ack = await m.mailer.acknowledgmentMail(TICKET);
    assert.equal(ack.subject, "We received your concern (TKT-2026-0001)");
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
  assert.ok(!mail.text.includes("Ticket ID:"));
  assert.ok(!mail.html.includes("Ticket ID</td>"), "no details table, the layout tables stay");
});

/* ---------- validation ---------- */

test("sanitizeTemplate accepts text and rejects what would break an e-mail", () => {
  const m = load();
  const { sanitizeTemplate, DEFAULT_TEMPLATES } = m.mailer;

  assert.throws(() => sanitizeTemplate("nope", {}), /Unknown e-mail template/);
  assert.throws(() => sanitizeTemplate("resolved", "text"), /must be an object/);
  assert.throws(() => sanitizeTemplate("resolved", { ...DEFAULT_TEMPLATES.resolved, subject: "  " }), /Subject cannot be empty/);
  assert.throws(() => sanitizeTemplate("resolved", { ...DEFAULT_TEMPLATES.resolved, body: "" }), /Message cannot be empty/);
  assert.throws(() => sanitizeTemplate("resolved", { ...DEFAULT_TEMPLATES.resolved, greeting: "" }), /Greeting cannot be empty/);
  assert.throws(() => sanitizeTemplate("resolved", { ...DEFAULT_TEMPLATES.resolved, greeting: 7 }), /Greeting must be text/);
  assert.throws(() => sanitizeTemplate("resolved", { ...DEFAULT_TEMPLATES.resolved, subject: 7 }), /Subject must be text/);
  assert.throws(() => sanitizeTemplate("resolved", { ...DEFAULT_TEMPLATES.resolved, showDetails: "yes" }), /must be on or off/);
  assert.throws(() => sanitizeTemplate("resolved", { ...DEFAULT_TEMPLATES.resolved, subject: "x".repeat(201) }), /Subject is too long/);

  // a button only makes sense where there is an upload link; a picture note only where a picture can be attached
  const ack = sanitizeTemplate("acknowledgment", { ...DEFAULT_TEMPLATES.acknowledgment, buttonLabel: "Upload", attachmentNote: "Picture" });
  assert.equal(ack.buttonLabel, "");
  assert.equal(ack.attachmentNote, "");
  const more = sanitizeTemplate("needs_more", { ...DEFAULT_TEMPLATES.needs_more, buttonLabel: "Send it" });
  assert.equal(more.buttonLabel, "Send it");

  // unknown fields are dropped, line endings normalised, edges trimmed
  const clean = sanitizeTemplate("resolved", { ...DEFAULT_TEMPLATES.resolved, body: "  Hello\r\nWorld  ", html: "<b>x</b>" });
  assert.deepEqual(Object.keys(clean).sort(), ["attachmentNote", "body", "buttonLabel", "closing", "footer", "greeting", "hint", "showDetails", "subject"]);
  assert.equal(clean.body, "Hello\nWorld");

  // the preview accepts a half-filled form
  const partial = sanitizeTemplate("resolved", { body: "Only this" }, { strict: false });
  assert.equal(partial.body, "Only this");
  assert.equal(partial.subject, DEFAULT_TEMPLATES.resolved.subject);
  assert.equal(partial.greeting, DEFAULT_TEMPLATES.resolved.greeting);

  // text saved while the template still had a heading keeps its words
  const old = { ...DEFAULT_TEMPLATES.resolved, heading: "Your concern is resolved" };
  delete old.greeting;
  const migrated = sanitizeTemplate("resolved", old);
  assert.equal(migrated.greeting, "Your concern is resolved");
  assert.equal("heading" in migrated, false);
});

test("the header shows the ACTI seal from the public address, in Poppins", async () => {
  const m = load();

  let mail = await m.mailer.acknowledgmentMail(TICKET);
  assert.match(mail.html, /<img src="https:\/\/controlcenter\.acti\.ph\/assets\/acti-logo\.png" alt="ACTI, Inc\." width="136" height="136"/);
  assert.match(mail.html, />ACTI, INC\.<\/div>/);
  assert.match(mail.html, />Accounting Certification &amp; Training Institute<\/div>/);
  assert.match(mail.html, /border-top:2px solid #0e90a2;/);
  assert.match(mail.html, /family=Poppins:wght@400;500;600;700/);
  assert.match(mail.html, /font-family:'Poppins','Segoe UI',Roboto,Helvetica,Arial,sans-serif/);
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
  await m.store.create("sessions", { id: "s8", userId: "u8" });
  const denied = await call(m, "GET", "/api/concerns/templates", undefined, "cc_sid=s8");
  assert.equal(denied.status, 403);

  // the same admin, allowed to open Student Concerns
  await m.store.update("admins", "a8", { permissions: ["studentconcerns"] });
  assert.equal((await call(m, "GET", "/api/concerns/templates", undefined, "cc_sid=s8")).status, 200);

  // a signed-in staff member
  await m.store.create("users", { id: "u9", email: "staff@example.com", name: "Staff", role: "staff", status: "active" });
  await m.store.create("sessions", { id: "s9", userId: "u9" });
  const staff = await call(m, "PUT", "/api/concerns/templates", { id: "resolved", template: m.mailer.DEFAULT_TEMPLATES.resolved }, "cc_sid=s9");
  assert.equal(staff.status, 403);
  assert.equal(await m.store.get("concerns_templates", "resolved"), null, "nothing was saved");
});

test("GET lists the three templates with the default text and the placeholders", async () => {
  const m = load();
  await signIn(m);
  const { status, data } = await call(m, "GET", "/api/concerns/templates");
  assert.equal(status, 200);
  assert.deepEqual(data.templates.map(t => t.id), ["acknowledgment", "needs_more", "resolved"]);
  assert.ok(data.templates.every(t => t.isDefault && t.template.subject && t.template.body));
  assert.deepEqual(entryOf(data, "resolved").template, m.mailer.DEFAULT_TEMPLATES.resolved);
  assert.ok(data.placeholders.some(([token]) => token === "{{student}}"));
  assert.ok(data.placeholders.some(([token]) => token === "{{upload_url}}"));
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
  assert.equal((await m.mailer.needsMoreMail(TICKET, UPLOAD_URL)).subject, "Action needed: more details for TKT-2026-0001");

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
  assert.match(data.preview.text, /Hi Maria Santos,/);
  assert.match(data.preview.text, /Please upload a clear photo/);
  assert.match(data.preview.html, />Send proof<\/a>/);
  assert.equal(await m.store.get("concerns_templates", "needs_more"), null, "a preview is not a save");

  // a half-filled form still previews, with the default for what is missing
  const partial = await call(m, "POST", "/api/concerns/templates/preview", { id: "resolved", template: { body: "Done, {{student}}." } });
  assert.equal(partial.status, 200);
  assert.equal(partial.data.preview.subject, "Resolved: TKT-2026-0001");
  assert.match(partial.data.preview.text, /Done, Maria Santos\./);

  assert.equal((await call(m, "POST", "/api/concerns/templates/preview", { id: "nope", template: base })).status, 400);
  assert.equal((await call(m, "POST", "/api/concerns/templates/preview", { id: "resolved", template: { body: 5 } })).status, 400);
  assert.equal((await call(m, "PATCH", "/api/concerns/templates")).status, 405);
});
