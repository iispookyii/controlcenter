/* /api/applications: the Exam and Membership record skeleton.
   It must stay switched off until EXAM_MEMBERSHIP_API=on, must follow the
   module permissions, and must refuse a status jump that the workflow does not
   allow.

   Run with:  node --test tests/*.test.js */

const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");

const ROOT = path.join(__dirname, "..");
const WORK_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cc-applications-test-"));
process.chdir(WORK_DIR);

const FILES = [
  "api/_supabase.js", "api/_store.js", "api/_lib.js", "api/applications.js"
].map(p => path.join(ROOT, p));
const ENV_KEYS = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_TABLE", "EXAM_MEMBERSHIP_API", "VERCEL_ENV"];

const OWNER = "s0";      // actinst.admin@gmail.com — Super Admin
const EXAM_ADMIN = "s1"; // admin with Exam Applications only
const STAFF = "s2";      // plain staff

function load() {
  for (const file of FILES) delete require.cache[require.resolve(file)];
  for (const key of ENV_KEYS) delete process.env[key];
  return {
    store: require(path.join(ROOT, "api/_store.js")),
    handler: require(path.join(ROOT, "api/applications.js"))
  };
}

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

async function call(handler, method, url, sid, body) {
  const payload = body === undefined ? "" : JSON.stringify(body);
  const req = Readable.from([Buffer.from(payload, "utf8")]);
  req.method = method;
  req.url = url;
  req.headers = { cookie: sid ? `cc_sid=${sid}` : "", "content-type": "application/json" };
  const res = makeRes();
  await handler(req, res);
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
}

async function setup({ enabled = true } = {}) {
  const m = load();
  if (enabled) process.env.EXAM_MEMBERSHIP_API = "on";

  await m.store.create("users", { id: "u0", email: "actinst.admin@gmail.com", name: "ACTI Admin", role: "admin", status: "active" });
  await m.store.create("admins", { id: "a0", email: "actinst.admin@gmail.com", name: "ACTI Admin", role: "admin", status: "active", permissions: ["*"] });
  await m.store.create("sessions", { id: OWNER, userId: "u0", email: "actinst.admin@gmail.com", authMethod: "google-oauth" });

  await m.store.create("users", { id: "u1", email: "exam.only@acti.ph", name: "Exam Only", role: "admin", status: "active" });
  await m.store.create("admins", { id: "a1", email: "exam.only@acti.ph", name: "Exam Only", role: "admin", status: "active", permissions: ["examapplications"] });
  await m.store.create("sessions", { id: EXAM_ADMIN, userId: "u1", email: "exam.only@acti.ph", authMethod: "google-oauth" });

  await m.store.create("users", { id: "u2", email: "staff@acti.ph", name: "Staff", role: "staff", status: "active" });
  await m.store.create("employees", { id: "e2", email: "staff@acti.ph", name: "Staff", type: "regular", status: "Active", enrolled: true, joinDate: "2024-01-01" });
  await m.store.create("sessions", { id: STAFF, userId: "u2", email: "staff@acti.ph", authMethod: "google-oauth" });

  return m;
}

const EXAM = {
  type: "exam",
  email: "student@example.invalid",
  program: "NCB",
  batch: "NCB BATCH 99",
  firstName: "Ana",
  middleName: "B",
  lastName: "Cruz",
  eligibility: "National Certified Bookkeeper",
  examDate: "2027-02-15"
};

beforeEach(() => {
  fs.writeFileSync(path.join(WORK_DIR, "db.json"), JSON.stringify({}));
});

test("the route does nothing at all until it is switched on", async () => {
  const m = await setup({ enabled: false });
  const res = await call(m.handler, "GET", "/api/applications?type=exam", OWNER);
  assert.equal(res.status, 501);
  assert.match(res.body.error, /switched off/);
  assert.deepEqual(await m.store.list("applications"), []);

  const write = await call(m.handler, "POST", "/api/applications", OWNER, EXAM);
  assert.equal(write.status, 501);
  assert.deepEqual(await m.store.list("applications"), []);
});

test("a signed-in staff member cannot reach the records", async () => {
  const m = await setup();
  assert.equal((await call(m.handler, "GET", "/api/applications?type=exam", null)).status, 401);
  assert.equal((await call(m.handler, "GET", "/api/applications?type=exam", STAFF)).status, 403);
  assert.equal((await call(m.handler, "POST", "/api/applications", STAFF, EXAM)).status, 403);
});

test("the two modules keep their own permission: Exam only cannot open Membership", async () => {
  const m = await setup();
  const exam = await call(m.handler, "POST", "/api/applications", EXAM_ADMIN, EXAM);
  assert.equal(exam.status, 201);

  const examList = await call(m.handler, "GET", "/api/applications?type=exam", EXAM_ADMIN);
  assert.equal(examList.status, 200);
  assert.equal(examList.body.count, 1);

  const membershipList = await call(m.handler, "GET", "/api/applications?type=membership", EXAM_ADMIN);
  assert.equal(membershipList.status, 403);

  const membershipWrite = await call(m.handler, "POST", "/api/applications", EXAM_ADMIN, {
    ...EXAM, type: "membership", email: "passer@example.invalid"
  });
  assert.equal(membershipWrite.status, 403);
});

test("a saved application keeps only the fields the workflow owns", async () => {
  const m = await setup();
  const res = await call(m.handler, "POST", "/api/applications", OWNER, {
    ...EXAM,
    status: "approved",       // a browser may not choose the status
    injected: "ignore me",
    submittedAt: "1999-01-01"
  });
  assert.equal(res.status, 201);
  const saved = res.body.application;
  assert.equal(saved.status, "submitted");
  assert.equal(saved.prototype, true);
  assert.equal(saved.injected, undefined);
  assert.equal(saved.submittedAt, undefined);
  assert.match(saved.id, /^app_/);
  assert.equal(saved.examDate, "2027-02-15");

  const stored = await m.store.list("applications");
  assert.equal(stored.length, 1);
  assert.equal(stored[0].email, "student@example.invalid");

  const audit = await m.store.list("audit");
  assert.equal(audit[0].action, "application_created");
});

test("a second application for the same student, program and batch is refused", async () => {
  const m = await setup();
  assert.equal((await call(m.handler, "POST", "/api/applications", OWNER, EXAM)).status, 201);
  const again = await call(m.handler, "POST", "/api/applications", OWNER, { ...EXAM, lastName: "CRUZ" });
  assert.equal(again.status, 409);
  assert.equal((await m.store.list("applications")).length, 1);

  /* another program is another application */
  const other = await call(m.handler, "POST", "/api/applications", OWNER, { ...EXAM, program: "CPS", batch: "CPS BATCH 21" });
  assert.equal(other.status, 201);
});

test("what is missing or malformed is named, not guessed", async () => {
  const m = await setup();
  const cases = [
    [{ ...EXAM, type: "nonsense" }, /type must be exam or membership/],
    [{ ...EXAM, email: "  " }, /valid e-mail/],
    [{ ...EXAM, program: "" }, /program is required/],
    [{ ...EXAM, batch: "" }, /batch is required/],
    [{ ...EXAM, firstName: "" }, /firstName and lastName/],
    [{ ...EXAM, lastName: "" }, /firstName and lastName/]
  ];
  for (const [body, pattern] of cases) {
    const res = await call(m.handler, "POST", "/api/applications", OWNER, body);
    assert.equal(res.status, 400);
    assert.match(res.body.error, pattern);
  }
  assert.equal((await m.store.list("applications")).length, 0);
});

test("the status only moves where the workflow allows it", async () => {
  const m = await setup();
  const created = await call(m.handler, "POST", "/api/applications", OWNER, EXAM);
  const id = created.body.application.id;

  assert.equal((await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { status: "approved" })).body.application.status, "approved");

  /* approved is final */
  const back = await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { status: "submitted" });
  assert.equal(back.status, 400);
  assert.match(back.body.error, /approved application cannot become submitted/);
  assert.deepEqual(back.body.allowed, []);

  const second = await call(m.handler, "POST", "/api/applications", OWNER, { ...EXAM, email: "other@example.invalid" });
  const secondId = second.body.application.id;
  const correction = await call(m.handler, "PATCH", `/api/applications/${secondId}`, OWNER, { status: "needs_correction", note: "Middle name is missing" });
  assert.equal(correction.status, 200);
  assert.equal(correction.body.application.note, "Middle name is missing");
  assert.equal(correction.body.application.history.length, 1);
  assert.equal(correction.body.application.history[0].from, "submitted");

  assert.equal((await call(m.handler, "PATCH", `/api/applications/${secondId}`, OWNER, { status: "reopened" })).status, 200);
  assert.equal((await call(m.handler, "PATCH", `/api/applications/${secondId}`, OWNER, { status: "submitted" })).status, 200);

  assert.equal((await call(m.handler, "PATCH", "/api/applications/app_missing", OWNER, { status: "approved" })).status, 404);
  assert.equal((await call(m.handler, "PATCH", `/api/applications/${secondId}`, OWNER, {})).status, 400);
});

test("an approved membership applies the names the student proposed", async () => {
  const m = await setup();
  const created = await call(m.handler, "POST", "/api/applications", OWNER, {
    type: "membership", email: "passer@example.invalid", program: "CFMA", batch: "CFMA BATCH 42",
    firstName: "Ana", lastName: "Crúz", certificateNumber: "CFMA-001"
  });
  assert.equal(created.status, 201);
  const record = created.body.application;
  assert.equal(record.status, "invite_ready");
  assert.equal(record.result, "PASSED");

  const id = record.id;
  await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { status: "submitted" });
  await m.store.update("applications", id, { nameCorrection: { firstName: "Anna", middleName: "B", status: "pending" } });

  const approved = await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { status: "needs_correction" });
  assert.equal(approved.status, 200);
  await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { status: "reopened" });
  await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { status: "submitted" });

  const final = await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { status: "approved", approveNames: true });
  assert.equal(final.status, 200);
  assert.equal(final.body.application.firstName, "Anna");
  assert.equal(final.body.application.nameCorrection.status, "approved");
});

test("one record can be read on its own, and the list is capped", async () => {
  const m = await setup();
  const created = await call(m.handler, "POST", "/api/applications", OWNER, EXAM);
  const id = created.body.application.id;

  const one = await call(m.handler, "GET", `/api/applications/${id}`, OWNER);
  assert.equal(one.status, 200);
  assert.equal(one.body.application.id, id);
  assert.equal(one.body.application.email, "student@example.invalid");

  assert.equal((await call(m.handler, "GET", "/api/applications/app_missing", OWNER)).status, 404);
  assert.equal((await call(m.handler, "GET", `/api/applications/${id}`, null)).status, 401);

  /* an Exam-only admin cannot read a membership record by id either */
  const membership = await call(m.handler, "POST", "/api/applications", OWNER, {
    type: "membership", email: "passer@example.invalid", program: "CFMA", batch: "CFMA BATCH 42", firstName: "P", lastName: "Q"
  });
  assert.equal((await call(m.handler, "GET", `/api/applications/${membership.body.application.id}`, EXAM_ADMIN)).status, 403);

  /* the cap keeps a long list small, and "total" still reports the real size */
  for (let n = 0; n < 4; n++) {
    await call(m.handler, "POST", "/api/applications", OWNER, { ...EXAM, email: `student${n}@example.invalid` });
  }
  const capped = await call(m.handler, "GET", "/api/applications?type=exam&limit=2", OWNER);
  assert.equal(capped.status, 200);
  assert.equal(capped.body.count, 2);
  assert.equal(capped.body.total, 5);
  assert.equal((await call(m.handler, "GET", "/api/applications?type=exam&limit=0", OWNER)).body.count, 5);

  /* the two types never mix */
  const membershipList = await call(m.handler, "GET", "/api/applications?type=membership", OWNER);
  assert.equal(membershipList.body.total, 1);
  assert.ok(membershipList.body.applications.every(row => row.type === "membership"));
});

test("a name correction is asked, then approved or rejected, without touching the verified result", async () => {
  const m = await setup();
  const created = await call(m.handler, "POST", "/api/applications", OWNER, {
    type: "membership", email: "passer@example.invalid", program: "CFMA", batch: "CFMA BATCH 42",
    firstName: "SAMPLE", middleName: "B", lastName: "PASER", certificateNumber: "CFMA-001"
  });
  const id = created.body.application.id;

  /* asking */
  const asked = await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, {
    nameCorrection: { firstName: "SAMPLE", middleName: "B", lastName: "PASER", reason: "wrong spelling" }
  });
  assert.equal(asked.status, 400, "the same name is refused");

  const request = await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, {
    nameCorrection: { firstName: "SAMPLE", middleName: "B", lastName: "PEREZ", reason: "wrong spelling" }
  });
  assert.equal(request.status, 200);
  assert.equal(request.body.application.nameCorrection.status, "pending");
  assert.equal(request.body.application.lastName, "PASER", "asking changes nothing yet");
  assert.equal(request.body.application.status, "invite_ready", "asking does not move the status");
  assert.equal(request.body.application.history.length, 1);

  /* only one at a time */
  assert.equal((await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, {
    nameCorrection: { firstName: "Anna", lastName: "Reyes" }
  })).status, 409);

  /* deciding without a name is not allowed */
  assert.equal((await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { decideCorrection: "approve", nameCorrection: { firstName: "" } })).status, 400);

  const approved = await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { decideCorrection: "approve" });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.application.lastName, "PEREZ", "the proposed name is applied");
  assert.equal(approved.body.application.nameCorrection.status, "approved");
  assert.equal(approved.body.application.result, "PASSED", "the verified result is untouched");
  assert.equal(approved.body.application.certificateNumber, "CFMA-001");

  /* nothing is waiting any more */
  assert.equal((await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { decideCorrection: "reject" })).status, 400);

  /* a rejected request keeps the name on file */
  const second = await call(m.handler, "POST", "/api/applications", OWNER, {
    type: "membership", email: "second@example.invalid", program: "CFMA", batch: "CFMA BATCH 42", firstName: "A", lastName: "B"
  });
  const secondId = second.body.application.id;
  await call(m.handler, "PATCH", `/api/applications/${secondId}`, OWNER, { nameCorrection: { firstName: "C", lastName: "D", reason: "test" } });
  const rejected = await call(m.handler, "PATCH", `/api/applications/${secondId}`, OWNER, { decideCorrection: "reject", note: "no proof" });
  assert.equal(rejected.status, 200);
  assert.equal(rejected.body.application.firstName, "A");
  assert.equal(rejected.body.application.nameCorrection.status, "rejected");
  assert.match(rejected.body.application.history.at(-1).note, /rejected: no proof/);

  /* an approved application cannot take a new request */
  const finalRecord = await call(m.handler, "POST", "/api/applications", OWNER, {
    type: "exam", email: "done@example.invalid", program: "NCB", batch: "NCB BATCH 99", firstName: "X", lastName: "Y"
  });
  const finalId = finalRecord.body.application.id;
  await call(m.handler, "PATCH", `/api/applications/${finalId}`, OWNER, { status: "approved" });
  assert.equal((await call(m.handler, "PATCH", `/api/applications/${finalId}`, OWNER, { nameCorrection: { firstName: "Z", lastName: "W" } })).status, 400);
  assert.equal((await call(m.handler, "PATCH", `/api/applications/${finalId}`, OWNER, {})).status, 400);
});

test("a finished PDF is stored once, with the link kept on the record", async () => {
  const m = await setup();
  const google = require(path.join(ROOT, "api/_google.js"));
  const uploads = [];
  const saved = google.driveUpload;
  google.driveUpload = async ({ folderId, name, mimeType, content }) => {
    uploads.push({ folderId, name, mimeType, size: content.length });
    return { id: "drive_1", name, url: "https://drive.google.com/file/d/drive_1/view" };
  };

  try {
    const created = await call(m.handler, "POST", "/api/applications", OWNER, {
      type: "exam", email: "ana@example.invalid", program: "NCB", batch: "NCB BATCH 99", firstName: "Ana", lastName: "Cruz"
    });
    const id = created.body.application.id;
    const pdf = Buffer.from("%PDF-1.4\n% test\n", "latin1").toString("base64");

    /* storage is off until a folder is chosen */
    const unconfigured = await call(m.handler, "POST", `/api/applications/${id}/pdf`, OWNER, { pdf });
    assert.equal(unconfigured.status, 503);
    assert.match(unconfigured.body.error, /not configured/);
    assert.equal(uploads.length, 0, "nothing was written anywhere");

    process.env.APPLICATIONS_DRIVE_FOLDER_ID = "folder_1";
    assert.equal((await call(m.handler, "POST", `/api/applications/${id}/pdf`, OWNER, { pdf })).body.error, undefined);
    assert.equal(uploads.length, 1);
    assert.equal(uploads[0].folderId, "folder_1");
    assert.equal(uploads[0].mimeType, "application/pdf");
    assert.match(uploads[0].name, /^ACTI-EXAM-.*\.pdf$/);

    const stored = await call(m.handler, "GET", `/api/applications/${id}/pdf`, OWNER);
    assert.equal(stored.status, 200);
    assert.equal(stored.body.pdf.id, "drive_1");
    assert.equal(stored.body.pdf.size, Buffer.byteLength("%PDF-1.4\n% test\n"));

    const record = await call(m.handler, "GET", `/api/applications/${id}`, OWNER);
    assert.equal(record.body.application.pdf.url, "https://drive.google.com/file/d/drive_1/view");
    assert.match(record.body.application.history.at(-1).note, /PDF stored/);

    /* a second upload keeps the first one in the history of files */
    google.driveUpload = async ({ name, content }) => { uploads.push({ name, size: content.length }); return { id: "drive_2", name, url: "https://drive.google.com/file/d/drive_2/view" }; };
    await call(m.handler, "POST", `/api/applications/${id}/pdf`, OWNER, { pdf });
    const updated = await call(m.handler, "GET", `/api/applications/${id}/pdf`, OWNER);
    assert.equal(updated.body.pdf.id, "drive_2");
    assert.equal(updated.body.history[0].id, "drive_1");

    /* what is not a PDF is refused before anything is written */
    const before = uploads.length;
    assert.equal((await call(m.handler, "POST", `/api/applications/${id}/pdf`, OWNER, { pdf: Buffer.from("hello").toString("base64") })).status, 400);
    assert.equal((await call(m.handler, "POST", `/api/applications/${id}/pdf`, OWNER, {})).status, 400);
    assert.equal(uploads.length, before);

    /* permissions and missing records */
    assert.equal((await call(m.handler, "POST", `/api/applications/${id}/pdf`, null, { pdf })).status, 401);
    assert.equal((await call(m.handler, "POST", `/api/applications/app_missing/pdf`, OWNER, { pdf })).status, 404);
    const membership = await call(m.handler, "POST", "/api/applications", OWNER, {
      type: "membership", email: "p@example.invalid", program: "CFMA", batch: "CFMA BATCH 42", firstName: "P", lastName: "Q"
    });
    assert.equal((await call(m.handler, "POST", `/api/applications/${membership.body.application.id}/pdf`, EXAM_ADMIN, { pdf })).status, 403);

    /* no PDF yet for a record that never had one */
    assert.equal((await call(m.handler, "GET", `/api/applications/${membership.body.application.id}/pdf`, OWNER)).status, 404);
  } finally {
    google.driveUpload = saved;
    delete process.env.APPLICATIONS_DRIVE_FOLDER_ID;
  }
});
