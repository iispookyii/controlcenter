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
const ENV_KEYS = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_TABLE", "EXAM_MEMBERSHIP_API", "VERCEL_ENV", "STUDENT_SESSION_SECRET", "APPLICATIONS_DRIVE_FOLDER_ID", "GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "CRON_SECRET", "APPLICATIONS_SIGNATURE_FOLDER_ID", "APPLICATIONS_PHOTO_FOLDER_ID", "APPLICATIONS_PAYMENT_FOLDER_ID"];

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

/* the student screens send a bearer token, not the staff cookie */
async function callToken(handler, method, url, token, body) {
  const payload = body === undefined ? "" : JSON.stringify(body);
  const req = Readable.from([Buffer.from(payload, "utf8")]);
  req.method = method;
  req.url = url;
  req.headers = { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) };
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

test("a student signs in with the claim code and reaches only their own record", async () => {
  const m = await setup();
  assert.equal((await call(m.handler, "POST", "/api/applications/session", null, { email: "ana@example.invalid", code: "AAAA-BBBB" })).status, 503, "sign-in is off without a secret");

  process.env.STUDENT_SESSION_SECRET = "test-secret-that-is-long-enough";
  try {
    const created = await call(m.handler, "POST", "/api/applications", OWNER, {
      type: "exam", email: "ana@example.invalid", program: "NCB", batch: "NCB BATCH 99",
      firstName: "Ana", middleName: "B", lastName: "Cruz"
    });
    const record = created.body.application;
    assert.match(created.body.claimCode, /^[A-Z0-9]{4}-[A-Z0-9]{4}$/, "staff see the code once");
    assert.equal(record.claimCodeHash, undefined, "the hash is not in the response");
    assert.equal(record.claimSalt, undefined);

    const stored = (await m.store.list("applications")).find(row => row.id === record.id);
    assert.equal(typeof stored.claimCodeHash, "string", "the record keeps only the hash");
    assert.ok(!JSON.stringify(record).includes(created.body.claimCode.replace("-", "")), "the code itself is never stored");

    /* someone else's record, for the cross-record checks */
    const other = await call(m.handler, "POST", "/api/applications", OWNER, {
      type: "exam", email: "other@example.invalid", program: "NCB", batch: "NCB BATCH 99", firstName: "O", lastName: "R"
    });

    assert.equal((await call(m.handler, "POST", "/api/applications/session", null, { email: "ana@example.invalid", code: "AAAA-BBBB" })).status, 401);
    assert.equal((await call(m.handler, "POST", "/api/applications/session", null, { email: "nobody@example.invalid", code: created.body.claimCode })).status, 401);
    assert.equal((await call(m.handler, "POST", "/api/applications/session", null, { email: "ana@example.invalid" })).status, 400);

    const signIn = await call(m.handler, "POST", "/api/applications/session", null, { email: "ANA@example.invalid", code: created.body.claimCode.toLowerCase().replace("-", " ") });
    assert.equal(signIn.status, 200, "the code is read forgivingly");
    const token = signIn.body.token;
    assert.ok(token && token.includes("."));
    assert.equal(signIn.body.applications.length, 1);
    assert.equal(signIn.body.applications[0].email, "ana@example.invalid");

    assert.equal((await callToken(m.handler, "GET", "/api/applications/me", null)).status, 401);
    assert.equal((await callToken(m.handler, "GET", "/api/applications/me", "not-a-token")).status, 401);
    const me = await callToken(m.handler, "GET", "/api/applications/me", token);
    assert.equal(me.status, 200);
    assert.equal(me.body.count, 1);
    assert.equal(me.body.applications[0].id, record.id);

    /* the only thing a student may change */
    const asked = await callToken(m.handler, "PATCH", `/api/applications/${record.id}`, token, {
      nameCorrection: { firstName: "Ana", middleName: "Bee", lastName: "Cruz", reason: "middle name is spelled out" }
    });
    assert.equal(asked.status, 200);
    assert.equal(asked.body.application.nameCorrection.status, "pending");
    assert.equal(asked.body.application.status, "submitted", "the status does not move");
    assert.equal(asked.body.application.claimCodeHash, undefined);
    assert.match((await m.store.get("applications", record.id)).history.at(-1).note, /asked by the student/);

    assert.equal((await callToken(m.handler, "PATCH", `/api/applications/${record.id}`, token, {
      nameCorrection: { firstName: "A", lastName: "B" }
    })).status, 409, "one request at a time");

    /* everything else is refused, even on their own record */
    for (const body of [{ status: "approved" }, { decideCorrection: "approve" }, { reissueClaimCode: true }, { note: "hi", nameCorrection: { firstName: "A", middleName: "B", lastName: "C" } }]) {
      assert.equal((await callToken(m.handler, "PATCH", `/api/applications/${record.id}`, token, body)).status, 403, JSON.stringify(body));
    }
    assert.equal((await callToken(m.handler, "PATCH", `/api/applications/${other.body.application.id}`, token, {
      nameCorrection: { firstName: "O", middleName: "X", lastName: "R" }
    })).status, 404, "another student's record is not even visible");

    /* a staff route still refuses a student token */
    assert.equal((await callToken(m.handler, "GET", "/api/applications?type=exam", token)).status, 401);
    assert.equal((await callToken(m.handler, "GET", `/api/applications/${record.id}`, token)).status, 401);
    assert.equal((await callToken(m.handler, "GET", `/api/applications/${record.id}/pdf`, token)).status, 401);

    /* staff reissue a code; the old slip stops working */
    const reissued = await call(m.handler, "PATCH", `/api/applications/${record.id}`, OWNER, { reissueClaimCode: true });
    assert.equal(reissued.status, 200);
    assert.match(reissued.body.claimCode, /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    assert.equal(reissued.body.application.claimCodeHash, undefined);
    assert.equal((await call(m.handler, "POST", "/api/applications/session", null, { email: "ana@example.invalid", code: created.body.claimCode })).status, 401);
    assert.equal((await call(m.handler, "POST", "/api/applications/session", null, { email: "ana@example.invalid", code: reissued.body.claimCode })).status, 200);

    /* guesses are counted per e-mail and then stopped */
    for (let i = 0; i < 8; i++) {
      await call(m.handler, "POST", "/api/applications/session", null, { email: "ana@example.invalid", code: "ZZZZ-ZZZZ" });
    }
    const lockedOut = await call(m.handler, "POST", "/api/applications/session", null, { email: "ana@example.invalid", code: reissued.body.claimCode });
    assert.equal(lockedOut.status, 429);
    assert.match(lockedOut.body.detail, /claim code/);
  } finally {
    delete process.env.STUDENT_SESSION_SECRET;
  }
});

test("each module can write its PDF into its own Drive folder", async () => {
  const m = await setup();
  const google = require(path.join(ROOT, "api/_google.js"));
  const uploads = [];
  const saved = google.driveUpload;
  google.driveUpload = async ({ folderId, name }) => {
    uploads.push({ folderId, name });
    return { id: "drive_" + uploads.length, name, url: "https://drive.google.com/file/d/drive_" + uploads.length + "/view" };
  };
  const pdf = Buffer.from("%PDF-1.4\n% test\n", "latin1").toString("base64");

  try {
    const exam = (await call(m.handler, "POST", "/api/applications", OWNER, {
      type: "exam", email: "ana@example.invalid", program: "NCB", batch: "NCB BATCH 99", firstName: "Ana", lastName: "Cruz"
    })).body.application;
    const membership = (await call(m.handler, "POST", "/api/applications", OWNER, {
      type: "membership", email: "p@example.invalid", program: "CFMA", batch: "CFMA BATCH 42", firstName: "P", lastName: "Q"
    })).body.application;

    /* only the exam folder is set: membership says exactly which variable it needs */
    process.env.APPLICATIONS_EXAM_FOLDER_ID = "folder_exam";
    assert.equal((await call(m.handler, "POST", `/api/applications/${exam.id}/pdf`, OWNER, { pdf })).status, 200);
    const refused = await call(m.handler, "POST", `/api/applications/${membership.id}/pdf`, OWNER, { pdf });
    assert.equal(refused.status, 503);
    assert.match(refused.body.detail, /APPLICATIONS_MEMBERSHIP_FOLDER_ID/);
    assert.equal((await call(m.handler, "GET", `/api/applications/${membership.id}/pdf`, OWNER)).status, 404);

    /* both folders: each record lands in its own */
    process.env.APPLICATIONS_MEMBERSHIP_FOLDER_ID = "folder_membership";
    assert.equal((await call(m.handler, "POST", `/api/applications/${membership.id}/pdf`, OWNER, { pdf })).status, 200);
    assert.deepEqual(uploads.map(row => row.folderId), ["folder_exam", "folder_membership"]);
    assert.match(uploads[0].name, /^ACTI-EXAM-/);
    assert.match(uploads[1].name, /^ACTI-MEMBERSHIP-/);

    /* one shared folder still works for both */
    delete process.env.APPLICATIONS_EXAM_FOLDER_ID;
    delete process.env.APPLICATIONS_MEMBERSHIP_FOLDER_ID;
    process.env.APPLICATIONS_DRIVE_FOLDER_ID = "folder_shared";
    assert.equal((await call(m.handler, "POST", `/api/applications/${exam.id}/pdf`, OWNER, { pdf })).status, 200);
    assert.equal((await call(m.handler, "POST", `/api/applications/${membership.id}/pdf`, OWNER, { pdf })).status, 200);
    assert.deepEqual(uploads.slice(2).map(row => row.folderId), ["folder_shared", "folder_shared"]);

    /* nothing configured at all */
    delete process.env.APPLICATIONS_DRIVE_FOLDER_ID;
    const off = await call(m.handler, "POST", `/api/applications/${exam.id}/pdf`, OWNER, { pdf });
    assert.equal(off.status, 503);
    assert.match(off.body.detail, /APPLICATIONS_EXAM_FOLDER_ID/);
    assert.equal(m.handler.anyPdfFolder(), false);
  } finally {
    google.driveUpload = saved;
    delete process.env.APPLICATIONS_EXAM_FOLDER_ID;
    delete process.env.APPLICATIONS_MEMBERSHIP_FOLDER_ID;
    delete process.env.APPLICATIONS_DRIVE_FOLDER_ID;
  }
});

test("a student submits their own details, with the consent they ticked", async () => {
  const m = await setup();
  process.env.STUDENT_SESSION_SECRET = "test-secret-that-is-long-enough";
  try {
    /* the form only opens once the office released the result, so a saved
       Phase 2 batch comes first (see the closed-form test below) */
    await m.store.create("blogger_existing_results", {
      id: "batch-cfma-42",
      scope: { program: "CFMA", batch: "CFMA BATCH 42" },
      students: [
        { line: 4, email: "maria@example.invalid", fullName: "Maria Santos", program: "CFMA", batch: "CFMA BATCH 42", result: "PASSED", certNumber: "CFMA-2026-0007", status: "ready" }
      ]
    });

    /* membership starts at invite_ready, so submitting is the student's move */
    const created = await call(m.handler, "POST", "/api/applications", OWNER, {
      type: "membership", email: "maria@example.invalid", program: "CFMA", batch: "CFMA BATCH 42",
      firstName: "Maria", lastName: "Santos"
    });
    assert.equal(created.status, 201);
    const record = created.body.application;
    assert.equal(record.status, "invite_ready");

    const signIn = await call(m.handler, "POST", "/api/applications/session", null, {
      email: "maria@example.invalid", code: created.body.claimCode
    });
    assert.equal(signIn.status, 200);
    const token = signIn.body.token;

    /* the receipt is already in Drive: the office's proof of payment */
    await m.store.update("applications", record.id, {
      files: { payment: { id: "drive_pay_1", name: "receipt.pdf", url: "https://drive.google.com/file/d/drive_pay_1/view", uploadedAt: new Date().toISOString() } }
    });

    /* the tick-box is not enough on its own: the sentence is stored with it */
    assert.equal((await callToken(m.handler, "PATCH", `/api/applications/${record.id}`, token, {
      submission: { details: { contact: "09171234567" } }
    })).status, 400, "no consent means no submission");
    assert.equal((await m.store.get("applications", record.id)).status, "invite_ready", "nothing was written");

    /* a field the office owns cannot be slipped in through the details */
    const locked = await callToken(m.handler, "PATCH", `/api/applications/${record.id}`, token, {
      submission: { consent: true, details: { eligibility: "Certified Management Accountant" } }
    });
    assert.equal(locked.status, 403);
    assert.match(locked.body.error, /eligibility/);
    assert.equal((await m.store.get("applications", record.id)).eligibility, undefined);

    const submitted = await callToken(m.handler, "PATCH", `/api/applications/${record.id}`, token, {
      submission: {
        consent: true,
        details: {
          contact: "09171234567", homeAddress: "12 Sample Street", dateOfBirth: "1998-04-18",
          gender: "Female", civilStatus: "Single", school: "Sample College", schoolAddress: "Sample Campus",
          course: "BS Accountancy", yearGraduated: "2020", shippingAddress: "12 Sample Street"
        }
      }
    });
    assert.equal(submitted.status, 200);
    const answered = submitted.body.application;
    assert.equal(answered.status, "submitted", "the student's move is the transition");
    assert.equal(answered.contact, "09171234567");
    assert.equal(answered.school, "Sample College");
    assert.equal(answered.consent.by, "maria@example.invalid");
    assert.match(answered.consent.text, /used on my Membership ID/, "the exact wording is kept");
    assert.ok(Date.parse(answered.consent.at) > 0, "and when it was given");
    assert.equal(answered.submittedBy, "maria@example.invalid");
    assert.equal(answered.claimCodeHash, undefined);

    const stored = await m.store.get("applications", record.id);
    assert.equal(stored.consent.text, answered.consent.text);
    assert.match(stored.history.at(-1).note, /submitted by the student with consent/);
    assert.equal(stored.history.at(-1).by, "maria@example.invalid");

    /* the office can still move it on, and a finished record is not re-submittable */
    assert.equal((await call(m.handler, "PATCH", `/api/applications/${record.id}`, OWNER, { status: "approved" })).status, 200);
    assert.equal((await callToken(m.handler, "PATCH", `/api/applications/${record.id}`, token, {
      submission: { consent: true, details: { contact: "09999999999" } }
    })).status, 409);

    /* and never somebody else's record, even with a valid token */
    const other = await call(m.handler, "POST", "/api/applications", OWNER, {
      type: "exam", email: "other@example.invalid", program: "CFMA", batch: "CFMA BATCH 42",
      firstName: "O", lastName: "R"
    });
    assert.equal((await callToken(m.handler, "PATCH", `/api/applications/${other.body.application.id}`, token, {
      submission: { consent: true, details: { contact: "09000000000" } }
    })).status, 404);
  } finally {
    delete process.env.STUDENT_SESSION_SECRET;
  }
});

test("a membership record comes from a saved Phase 2 batch, and reuses the exam profile", async () => {
  const m = await setup();

  /* a Phase 2 batch: one passer with a certificate number, one failed row */
  await m.store.create("blogger_existing_results", {
    id: "batch-cfma-42",
    scope: { program: "CFMA", batch: "CFMA BATCH 42" },
    students: [
      { line: 4, email: "maria@example.invalid", fullName: "Maria Santos", program: "CFMA", batch: "CFMA BATCH 42", result: "PASSED", grade: "91.00%", certNumber: "CFMA-2026-0007", status: "ready" },
      { line: 5, email: "failed@example.invalid", fullName: "Failed Student", program: "CFMA", batch: "CFMA BATCH 42", result: "FAILED", grade: "62.00%", certNumber: "", status: "ready" }
    ]
  });

  /* a FAILED row cannot become a membership record at all */
  const refused = await call(m.handler, "POST", "/api/applications", OWNER, {
    type: "membership", email: "failed@example.invalid", program: "CFMA", batch: "CFMA BATCH 42",
    firstName: "Failed", lastName: "Student", certificateNumber: "MADE-UP-001"
  });
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /not a PASSED result/);

  /* the passer's certificate number comes from Phase 2, not from the body */
  const created = await call(m.handler, "POST", "/api/applications", OWNER, {
    type: "membership", email: "maria@example.invalid", program: "CFMA", batch: "CFMA BATCH 42",
    firstName: "Maria", lastName: "Santos", certificateNumber: "SOMETHING-ELSE"
  });
  assert.equal(created.status, 201);
  const record = created.body.application;
  assert.equal(record.result, "PASSED");
  assert.equal(record.certificateNumber, "CFMA-2026-0007", "Phase 2 wins over the request body");
  assert.equal(record.resultSource.source, "phase2");
  assert.equal(record.resultSource.batch, "batch-cfma-42");
  assert.equal(record.resultSource.line, 4);

  /* the exam record the student filled in is the source of the profile */
  const exam = await call(m.handler, "POST", "/api/applications", OWNER, {
    type: "exam", email: "maria@example.invalid", program: "CFMA", batch: "CFMA BATCH 42",
    firstName: "Maria", lastName: "Santos", contact: "09171234567", homeAddress: "12 Sample Street",
    school: "Sample College", eligibility: "Certified Management Accountant"
  });
  assert.equal(exam.status, 201);

  const reused = await call(m.handler, "PATCH", `/api/applications/${record.id}`, OWNER, { reuseProfile: true });
  assert.equal(reused.status, 200);
  assert.deepEqual(reused.body.copied.sort(), ["contact", "homeAddress", "school"]);
  assert.equal(reused.body.application.contact, "09171234567");
  assert.equal(reused.body.application.school, "Sample College");
  assert.equal(reused.body.application.eligibility, undefined, "the verified eligibility is not copied over");
  assert.match((await m.store.get("applications", record.id)).history.at(-1).note, /profile reused from the exam record/);

  /* nothing left to copy: the second call says so instead of writing again */
  const again = await call(m.handler, "PATCH", `/api/applications/${record.id}`, OWNER, { reuseProfile: true });
  assert.equal(again.status, 409);
  assert.match(again.body.error, /already has every profile field/);

  /* a program and batch with no saved Phase 2 batch is recorded as unverified,
     so the staff screen can say so instead of pretending the result is checked */
  const loose = await call(m.handler, "POST", "/api/applications", OWNER, {
    type: "membership", email: "elsewhere@example.invalid", program: "CPS", batch: "CPS BATCH 21",
    firstName: "E", lastName: "Lsewhere"
  });
  assert.equal(loose.status, 201);
  assert.equal(loose.body.application.resultSource.source, "unverified");

  /* and an exam record never carries a Phase 2 claim */
  assert.equal(exam.body.application.resultSource, undefined);
});

test("a signature, a 2x2 photo and a proof of payment each land in their own subfolder", async () => {
  const m = await setup();
  const api = require(path.join(ROOT, "api/applications.js"));
  const google = require(path.join(ROOT, "api/_google.js"));
  const uploads = [];
  const saved = google.driveUpload;
  google.driveUpload = async ({ folderId, name, mimeType }) => {
    uploads.push({ folderId, name, mimeType });
    return { id: "drive_" + uploads.length, name, url: "https://drive.google.com/file/d/drive_" + uploads.length + "/view" };
  };

  const png = Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), Buffer.from("photo bytes")]).toString("base64");
  const jpeg = Buffer.concat([Buffer.from("\xff\xd8\xff", "latin1"), Buffer.from("jpeg bytes")]).toString("base64");
  const pdf = Buffer.from("%PDF-1.4\\n% test\\n", "latin1").toString("base64");

  try {
    process.env.APPLICATIONS_EXAM_FOLDER_ID = "folder_exam";
    process.env.APPLICATIONS_MEMBERSHIP_FOLDER_ID = "folder_membership";

    const exam = (await call(m.handler, "POST", "/api/applications", OWNER, {
      type: "exam", email: "sig@example.invalid", program: "NCB", batch: "NCB BATCH 99", firstName: "Sig", lastName: "Nature"
    })).body.application;
    const membership = (await call(m.handler, "POST", "/api/applications", OWNER, {
      type: "membership", email: "pay@example.invalid", program: "CFMA", batch: "CFMA BATCH 42", firstName: "Pay", lastName: "Ment"
    })).body.application;

    /* the signature, sent as a PDF */
    const signature = await call(m.handler, "POST", `/api/applications/${exam.id}/pdf`, OWNER, { kind: "signature", file: pdf });
    assert.equal(signature.status, 200);
    assert.equal(signature.body.kind, "signature");
    /* the 2x2 photo, sent as a PNG */
    const photo = await call(m.handler, "POST", `/api/applications/${exam.id}/pdf`, OWNER, { kind: "photo", file: png });
    assert.equal(photo.status, 200);
    /* and a JPEG is fine too, into the same photo folder */
    assert.equal((await call(m.handler, "POST", `/api/applications/${exam.id}/pdf`, OWNER, { kind: "photo", file: jpeg })).status, 200);

    assert.deepEqual(uploads.map(row => row.folderId), [
      api.SUBFOLDERS.signatures, api.SUBFOLDERS.photos, api.SUBFOLDERS.photos
    ]);
    assert.equal(uploads[0].mimeType, "application/pdf");
    assert.equal(uploads[1].mimeType, "image/png");
    assert.equal(uploads[2].mimeType, "image/jpeg");
    assert.match(uploads[0].name, /^ACTI-EXAM-SIGNATURE-.*\.pdf$/);
    assert.match(uploads[1].name, /^ACTI-EXAM-PHOTO-.*\.png$/);

    const kept = (await call(m.handler, "GET", `/api/applications/${exam.id}`, OWNER)).body.application;
    assert.equal(kept.files.signature.id, "drive_1");
    assert.equal(kept.files.photo.id, "drive_3", "the second photo replaces the first");
    assert.equal(kept.pdf, undefined, "a signature is not the record PDF");
    assert.match(kept.history.at(-1).note, /photo stored/);

    /* proof of payment belongs to membership only */
    assert.equal((await call(m.handler, "POST", `/api/applications/${exam.id}/pdf`, OWNER, { kind: "payment", file: png })).status, 400);
    assert.equal((await call(m.handler, "POST", `/api/applications/${membership.id}/pdf`, OWNER, { kind: "signature", file: pdf })).status, 400);
    const paid = await call(m.handler, "POST", `/api/applications/${membership.id}/pdf`, OWNER, { kind: "payment", file: jpeg });
    assert.equal(paid.status, 200);
    assert.equal(uploads.at(-1).folderId, api.SUBFOLDERS.payments);

    /* a file that is not a PDF, a JPEG or a PNG is refused */
    const junk = Buffer.from("this is not an image").toString("base64");
    assert.equal((await call(m.handler, "POST", `/api/applications/${exam.id}/pdf`, OWNER, { kind: "photo", file: junk })).status, 400);
    /* and so is one over the size limit */
    const big = Buffer.concat([Buffer.from("\x89PNG", "latin1"), Buffer.alloc(1024 * 1024 + 8)]).toString("base64");
    const tooBig = await call(m.handler, "POST", `/api/applications/${exam.id}/pdf`, OWNER, { kind: "photo", file: big });
    assert.equal(tooBig.status, 400);
    assert.match(tooBig.body.error, /larger than 1024 KB/);
    /* an unknown kind is refused rather than guessed */
    assert.equal((await call(m.handler, "POST", `/api/applications/${exam.id}/pdf`, OWNER, { kind: "selfie", file: png })).status, 400);
  } finally {
    delete process.env.APPLICATIONS_EXAM_FOLDER_ID;
    delete process.env.APPLICATIONS_MEMBERSHIP_FOLDER_ID;
    google.driveUpload = saved;
  }
});

test("a signed-in student sends their own signature and 2x2 photo, and nothing else", async () => {
  const m = await setup();
  const api = require(path.join(ROOT, "api/applications.js"));
  const google = require(path.join(ROOT, "api/_google.js"));
  const uploads = [];
  const savedUpload = google.driveUpload;
  google.driveUpload = async ({ folderId, name, mimeType }) => {
    uploads.push({ folderId, name, mimeType });
    return { id: "drive_" + uploads.length, name, url: "https://drive.google.com/file/d/drive_" + uploads.length + "/view" };
  };
  process.env.STUDENT_SESSION_SECRET = "test-secret-that-is-long-enough";
  process.env.APPLICATIONS_EXAM_FOLDER_ID = "folder_exam";

  const png = Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), Buffer.from("photo")]).toString("base64");

  try {
    const created = await call(m.handler, "POST", "/api/applications", OWNER, {
      type: "exam", email: "sig@example.invalid", program: "NCB", batch: "NCB BATCH 99", firstName: "Sig", lastName: "Nature"
    });
    const record = created.body.application;
    const token = (await call(m.handler, "POST", "/api/applications/session", null, {
      email: "sig@example.invalid", code: created.body.claimCode
    })).body.token;

    /* an env var moves a subfolder without a code change */
    process.env.APPLICATIONS_PHOTO_FOLDER_ID = "folder_photo_override";
    assert.equal((await callToken(m.handler, "PATCH", `/api/applications/${record.id}`, token, { documents: { photo: png } })).status, 200);
    assert.equal(uploads.at(-1).folderId, "folder_photo_override");
    delete process.env.APPLICATIONS_PHOTO_FOLDER_ID;
    uploads.length = 0;

    const sent = await callToken(m.handler, "PATCH", `/api/applications/${record.id}`, token, {
      documents: { signature: png, photo: png }
    });
    assert.equal(sent.status, 200);
    assert.deepEqual(sent.body.kinds.sort(), ["photo", "signature"]);
    assert.deepEqual(uploads.map(row => row.folderId), [api.SUBFOLDERS.signatures, api.SUBFOLDERS.photos]);
    assert.equal(uploads[0].mimeType, "image/png");

    const stored = await m.store.get("applications", record.id);
    assert.equal(stored.files.signature.id, "drive_1");
    assert.equal(stored.files.photo.id, "drive_2");
    assert.equal(stored.files.signature.uploadedBy, "sig@example.invalid");
    assert.match(stored.history.at(-1).note, /photo sent by the student/);
    assert.equal(stored.status, "submitted", "sending a document is not a status change");

    /* the office owns the record; a student's document session cannot pretend otherwise */
    assert.equal((await callToken(m.handler, "PATCH", `/api/applications/${record.id}`, token, { documents: { payment: png } })).status, 403);
    assert.equal((await callToken(m.handler, "PATCH", `/api/applications/${record.id}`, token, { documents: { signature: "not a file" } })).status, 400);
    assert.equal((await callToken(m.handler, "PATCH", `/api/applications/${record.id}`, token, { documents: {} })).status, 400);
    assert.equal((await callToken(m.handler, "PATCH", `/api/applications/${record.id}`, token, {
      documents: { photo: png }, submission: { consent: true, details: { contact: "09170000000" } }
    })).status, 400, "one thing at a time");
    assert.equal((await callToken(m.handler, "PATCH", `/api/applications/${record.id}`, token, {
      documents: { photo: png }, status: "approved"
    })).status, 403);
  } finally {
    delete process.env.STUDENT_SESSION_SECRET;
    delete process.env.APPLICATIONS_EXAM_FOLDER_ID;
    google.driveUpload = savedUpload;
  }
});

test("the consent sentence covers the signature only, and is the approved one", () => {
  const api = require(path.join(ROOT, "api/applications.js"));
  assert.equal(api.CONSENT_TEXT, "I agree that the signature I submit may be used on my Membership ID if I pass the exam.");
  /* the 2x2 photo is not part of the consent: no clause about it, either way */
  assert.doesNotMatch(api.CONSENT_TEXT, /photo/i);
  assert.doesNotMatch(api.CONSENT_TEXT, /public/i);
  /* the staff preview form shows the same words */
  const applications = fs.readFileSync(path.join(ROOT, "js/applications.js"), "utf8");
  assert.ok(applications.includes(api.CONSENT_TEXT), "the demo form and the API share one sentence");
});

test("the student page asks the server which sign-in it may offer", async () => {
  const m = await setup();
  /* off by default: no session secret, so no Google sign-in and no claim code */
  const off = await call(m.handler, "GET", "/api/applications/session", null);
  assert.equal(off.status, 200);
  assert.equal(off.body.googleSignIn, false);
  assert.equal(off.body.claimCode, false);

  /* the claim code alone needs the session secret; Google needs the client too */
  process.env.STUDENT_SESSION_SECRET = "test-secret-that-is-long-enough";
  const codeOnly = await call(m.handler, "GET", "/api/applications/session", null);
  assert.equal(codeOnly.body.claimCode, true);
  assert.equal(codeOnly.body.googleSignIn, false);

  process.env.GOOGLE_OAUTH_CLIENT_ID = "client-id";
  process.env.GOOGLE_OAUTH_CLIENT_SECRET = "client-secret";
  process.env.CRON_SECRET = "state-secret";
  const both = await call(m.handler, "GET", "/api/applications/session", null);
  assert.equal(both.body.googleSignIn, true);
  assert.equal(both.body.claimCode, true);

  /* nothing in the answer is a secret */
  assert.doesNotMatch(JSON.stringify(both.body), /client-secret|state-secret|test-secret/);

  delete process.env.GOOGLE_OAUTH_CLIENT_ID;
  delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  delete process.env.CRON_SECRET;
  delete process.env.STUDENT_SESSION_SECRET;
});

test("one list answer carries a full batch, and leaves the per-record history out", async () => {
  const m = await setup();
  /* 250 saved records: more than the old 200 cap, still one answer */
  for (let i = 0; i < 250; i++) {
    await m.store.create("applications", {
      id: "app_bulk_" + i, type: "exam", email: `bulk${i}@example.invalid`,
      program: "CFMA", batch: "CFMA BATCH 42", firstName: "Bulk", lastName: String(i),
      status: "submitted", history: [{ at: "2026-12-20T09:00:00.000Z", from: "", to: "submitted", note: "saved" }]
    });
  }

  const all = await call(m.handler, "GET", "/api/applications?type=exam", OWNER);
  assert.equal(all.status, 200);
  assert.equal(all.body.total, 250);
  assert.equal(all.body.count, 250, "the default answer is a whole batch");
  assert.equal(all.body.limit, 500);
  assert.equal(all.body.applications[0].history, undefined, "a list row does not carry the history");
  assert.equal(all.body.applications[0].historyCount, 1);
  assert.equal(all.body.applications[0].claimCodeHash, undefined, "nor the claim hash");

  /* the record itself still has everything */
  const one = await call(m.handler, "GET", "/api/applications/app_bulk_0", OWNER);
  assert.equal(one.body.application.history.length, 1);

  /* a caller may ask for fewer, and never for more than the ceiling */
  const few = await call(m.handler, "GET", "/api/applications?type=exam&limit=5", OWNER);
  assert.equal(few.body.count, 5);
  assert.equal(few.body.total, 250);
  const greedy = await call(m.handler, "GET", "/api/applications?type=exam&limit=99999", OWNER);
  assert.equal(greedy.body.limit, 500);
  assert.equal(greedy.body.count, 250);

  /* membership keeps its own list */
  const membership = await call(m.handler, "GET", "/api/applications?type=membership", OWNER);
  assert.equal(membership.body.total, 0);
});

test("the awarding institute comes from the same table as the result e-mail, with a seal", () => {
  const awarding = require(path.join(ROOT, "api/_awarding.js"));
  const pairs = { NCB: "NCBI", CJB: "NCBI", CFMA: "IAT", CFRS: "IAT", CPS: "IAT", CFAS: "IAT", CTP: "IBPTP", CBLP: "IBPTP", CSA: "ACIAS", CIAS: "ACIAS", CAS: "CAIP" };
  for (const [program, institute] of Object.entries(pairs)) {
    const award = awarding.forProgram(program);
    assert.ok(award, `${program} needs an awarding institute`);
    assert.equal(award.institute, institute, `${program} is awarded by ${institute}`);
    assert.match(award.instituteName, /Inc\.|Philippines/, "the full name is the one the letter uses");
    assert.ok(award.seal, `${program} needs a seal`);
    assert.ok(fs.existsSync(path.join(ROOT, award.seal)), `${award.seal} must be in the repository`);
  }
  /* a program this office does not award is not given one */
  assert.equal(awarding.forProgram("XYZ"), null);
  assert.equal(awarding.list().length, 5, "five institutes, one seal each");
});

test("the session answer carries the seals, and every record its awarding institute", async () => {
  const m = await setup();
  const session = await call(m.handler, "GET", "/api/applications/session", null, null);
  assert.equal(session.status, 200);
  assert.equal(session.body.awarding.length, 5);
  assert.ok(session.body.awarding.every(row => row.key && row.seal && row.name));

  const created = await call(m.handler, "POST", "/api/applications", OWNER, {
    type: "exam", email: "seal@example.invalid", program: "CJB", batch: "CJB BATCH 01", firstName: "S", lastName: "Eal"
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.application.awarding.institute, "NCBI");
  assert.equal(created.body.application.awarding.seal, "assets/institutes/ncbi.png");

  const listed = await call(m.handler, "GET", "/api/applications?type=exam", OWNER, null);
  assert.equal(listed.body.applications[0].awarding.instituteName, "National Certified Bookkeepers Institute, Inc. (NCBI)");
});

test("a membership form stays closed until the result is released and the receipt is stored", async () => {
  const m = await setup();
  process.env.STUDENT_SESSION_SECRET = "test-secret-that-is-long-enough";
  try {
    /* no saved Phase 2 batch: the record exists, but the form must not open */
    const loose = await call(m.handler, "POST", "/api/applications", OWNER, {
      type: "membership", email: "loose@example.invalid", program: "CPS", batch: "CPS BATCH 21",
      firstName: "L", lastName: "Oose"
    });
    assert.equal(loose.status, 201);
    assert.equal(loose.body.application.resultSource.source, "unverified");

    const signIn = await call(m.handler, "POST", "/api/applications/session", null, {
      email: "loose@example.invalid", code: loose.body.claimCode
    });
    assert.equal(signIn.status, 200);
    const token = signIn.body.token;

    const closed = await callToken(m.handler, "PATCH", `/api/applications/${loose.body.application.id}`, token, {
      submission: { consent: true, details: { contact: "09170000000" } }
    });
    assert.equal(closed.status, 409);
    assert.match(closed.body.error, /has not been released yet/);
    assert.equal((await m.store.get("applications", loose.body.application.id)).status, "invite_ready", "nothing was written");

    /* the office releases it: a saved Phase 2 batch, then the receipt */
    await m.store.create("blogger_existing_results", {
      id: "batch-cps-21",
      scope: { program: "CPS", batch: "CPS BATCH 21" },
      students: [
        { line: 3, email: "loose@example.invalid", fullName: "L Oose", program: "CPS", batch: "CPS BATCH 21", result: "PASSED", certNumber: "CPS-2026-0001", status: "ready" },
        { line: 4, email: "released@example.invalid", fullName: "R Eleased", program: "CPS", batch: "CPS BATCH 21", result: "PASSED", certNumber: "CPS-2026-0002", status: "ready" },
        { line: 5, email: "noreceipt@example.invalid", fullName: "N Oreceipt", program: "CPS", batch: "CPS BATCH 21", result: "PASSED", certNumber: "CPS-2026-0003", status: "ready" }
      ]
    });
    const released = await call(m.handler, "POST", "/api/applications", OWNER, {
      type: "membership", email: "released@example.invalid", program: "CPS", batch: "CPS BATCH 21",
      firstName: "R", lastName: "Eleased"
    });
    /* made after the batch: the released result is what opens the form */
    assert.equal(released.body.application.resultSource.source, "phase2");
    assert.equal(released.body.application.certificateNumber, "CPS-2026-0002");

    const noReceipt = await call(m.handler, "POST", "/api/applications", OWNER, {
      type: "membership", email: "noreceipt@example.invalid", program: "CPS", batch: "CPS BATCH 21",
      firstName: "N", lastName: "Oreceipt"
    });
    const token2 = (await call(m.handler, "POST", "/api/applications/session", null, {
      email: "noreceipt@example.invalid", code: noReceipt.body.claimCode
    })).body.token;
    const refused = await callToken(m.handler, "PATCH", `/api/applications/${noReceipt.body.application.id}`, token2, {
      submission: { consent: true, details: { contact: "09170000001" } }
    });
    assert.equal(refused.status, 409);
    assert.match(refused.body.error, /proof of payment first/);

    /* with the receipt stored, the same submission is accepted */
    await m.store.update("applications", noReceipt.body.application.id, {
      files: { payment: { id: "drive_pay_2", name: "receipt.pdf", uploadedAt: new Date().toISOString() } }
    });
    const accepted = await callToken(m.handler, "PATCH", `/api/applications/${noReceipt.body.application.id}`, token2, {
      submission: { consent: true, details: { contact: "09170000001" } }
    });
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.application.status, "submitted");
  } finally {
    delete process.env.STUDENT_SESSION_SECRET;
  }
});

test("an approved card is shipped with its courier and tracking number, and cannot move again", async () => {
  const m = await setup();
  const created = await call(m.handler, "POST", "/api/applications", OWNER, {
    type: "membership", email: "shipme@example.invalid", program: "CJB", batch: "CJB BATCH 7",
    firstName: "Ana", lastName: "Cruz", certificateNumber: "CJB-7"
  });
  assert.equal(created.status, 201);
  const types = require(path.join(__dirname, "..", "api/applications.js")).TYPES;
  assert.ok(types.membership.statuses.includes("shipped"));
  const id = created.body.application.id;
  await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { status: "submitted" });
  await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { status: "approved" });

  /* nothing leaves the office without a courier or a tracking number */
  const bare = await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { status: "shipped" });
  assert.equal(bare.status, 400);
  assert.match(bare.body.error, /courier or the tracking number/);

  const wrongCourier = await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { shipping: { courier: "Pigeon Post", trackingNumber: "X1" } });
  assert.equal(wrongCourier.status, 400);
  assert.match(wrongCourier.body.error, /Unknown courier/);

  const shipped = await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { status: "shipped", shipping: { courier: "J&T", trackingNumber: "JT0012345678" } });
  assert.equal(shipped.status, 200);
  assert.equal(shipped.body.application.status, "shipped");
  assert.equal(shipped.body.application.shipping.courier, "J&T");
  assert.equal(shipped.body.application.shipping.trackingNumber, "JT0012345678");
  assert.ok(shipped.body.application.shipping.shippedAt);
  assert.equal(shipped.body.application.history.at(-1).to, "shipped");

  /* the tracking went out: a note on the record, never an e-mail from here */
  const sent = await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { shipping: { courier: "J&T", trackingNumber: "JT0012345678", trackingEmailed: true } });
  assert.equal(sent.status, 200);
  assert.equal(sent.body.application.status, "shipped");
  assert.ok(sent.body.application.shipping.emailedAt);
  assert.match(sent.body.application.history.at(-1).note, /tracking sent/);

  /* shipped is the end of the line */
  const back = await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { status: "approved" });
  assert.equal(back.status, 400);
  assert.deepEqual(back.body.allowed, []);

  /* an exam application has no card, so it can never be shipped */
  const exam = await call(m.handler, "POST", "/api/applications", OWNER, { ...EXAM, email: "examonly@example.invalid" });
  const examId = exam.body.application.id;
  await call(m.handler, "PATCH", `/api/applications/${examId}`, OWNER, { status: "approved" });
  const examShip = await call(m.handler, "PATCH", `/api/applications/${examId}`, OWNER, { status: "shipped", shipping: { courier: "J&T", trackingNumber: "X" } });
  assert.equal(examShip.status, 400);
  assert.match(examShip.body.error, /Only a membership card is shipped/);
  assert.deepEqual((await call(m.handler, "PATCH", `/api/applications/${examId}`, OWNER, { status: "submitted" })).body.allowed, [],
    "an approved exam shows no way forward");
});

test("a card that is not approved yet cannot be shipped", async () => {
  const m = await setup();
  const created = await call(m.handler, "POST", "/api/applications", OWNER, {
    type: "membership", email: "early@example.invalid", program: "CJB", batch: "CJB BATCH 7",
    firstName: "Ben", lastName: "Reyes", certificateNumber: "CJB-8"
  });
  const id = created.body.application.id;
  const res = await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { shipping: { courier: "J&T", trackingNumber: "JT9" } });
  assert.equal(res.status, 409);
  assert.match(res.body.error, /not approved yet/);
});

test("the tracking e-mail goes out once, and its result is reported honestly", async () => {
  const m = await setup();
  const created = await call(m.handler, "POST", "/api/applications", OWNER, {
    type: "membership", email: "mailme@example.invalid", program: "CJB", batch: "CJB BATCH 9",
    firstName: "Ana", lastName: "Cruz", certificateNumber: "CJB-9"
  });
  const id = created.body.application.id;
  await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { status: "submitted" });
  await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { status: "approved" });

  /* No Gmail is connected in this test, so the send is refused — and the answer
     says so instead of pretending. The tracking itself is written anyway. */
  const shipped = await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, {
    status: "shipped", shipping: { courier: "J&T", trackingNumber: "JT55" }
  });
  assert.equal(shipped.status, 200);
  assert.equal(shipped.body.application.status, "shipped");
  assert.equal(shipped.body.application.shipping.trackingNumber, "JT55");
  assert.equal(shipped.body.emailed.ok, false);
  assert.equal(shipped.body.emailed.to, "mailme@example.invalid");
  assert.ok(shipped.body.emailed.error, "the reason travels with the answer");
  assert.equal(shipped.body.application.shipping.emailedAt, undefined, "nothing claims to be sent");
  assert.match(shipped.body.application.shipping.emailError, /not connected|E-mail/i);
  assert.match(shipped.body.application.history.at(-1).note, /tracking e-mail failed/);

  /* asking again sends again; asking on an exam record never does */
  const again = await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { sendTracking: true });
  assert.equal(again.status, 200);
  assert.equal(again.body.emailed.ok, false);

  const exam = await call(m.handler, "POST", "/api/applications", OWNER, { ...EXAM, email: "nomail@example.invalid" });
  const examAgain = await call(m.handler, "PATCH", `/api/applications/${exam.body.application.id}`, OWNER, { sendTracking: true });
  assert.equal(examAgain.status, 200);
  assert.equal(examAgain.body.emailed, undefined, "an exam record has no tracking to send");
});

test("the tracking e-mail's words are the office's own, saved and read back", async () => {
  const m = await setup();

  /* the default is the wording the office asked for: the number, then the
     track-and-trace page */
  const initial = await call(m.handler, "GET", "/api/applications/tracking-template", OWNER, null);
  assert.equal(initial.status, 200);
  assert.match(initial.body.subject, /\{\{tracking\}\}/);
  assert.match(initial.body.body, /You may track this package here: \{\{link\}\}/);
  assert.ok(initial.body.placeholders.some(item => item.key === "tracking"));
  assert.match(initial.body.preview.text, /jtexpress\.ph\/trajectoryQuery\?orderNum=JT0020033361680/,
    "the preview shows the real track-and-trace link");

  /* the office changes it; the change survives and is what the next send reads */
  const saved = await call(m.handler, "PUT", "/api/applications/tracking-template", OWNER, {
    subject: "Your card · {{tracking}}",
    body: "Hi {{member}}.\n\nTrack it here: {{link}}"
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.subject, "Your card · {{tracking}}");
  assert.match(saved.body.preview.subject, /Your card · JT0020033361680/);
  assert.match(saved.body.preview.text, /Track it here: https:\/\/www\.jtexpress\.ph/);

  const again = await call(m.handler, "GET", "/api/applications/tracking-template", OWNER, null);
  assert.equal(again.body.subject, "Your card · {{tracking}}", "it was stored, not just echoed");

  /* an empty template is refused rather than mailed */
  const empty = await call(m.handler, "PUT", "/api/applications/tracking-template", OWNER, { subject: "  ", body: " " });
  assert.equal(empty.status, 400);
  assert.match(empty.body.error, /cannot be empty/);
});

test("the institute's membership number is recorded once the card exists", async () => {
  const m = await setup();
  const created = await call(m.handler, "POST", "/api/applications", OWNER, {
    type: "membership", email: "number@example.invalid", program: "NCB", batch: "NCB BATCH 99",
    firstName: "Ana", lastName: "Cruz", certificateNumber: "NCB-77"
  });
  const record = created.body.application;
  const id = record.id;

  /* the awarding institute's own account travels with the record */
  assert.equal(record.awarding.institute, "NCBI");
  assert.equal(record.awarding.bank.accountNumber, "2000 5657 3398");
  assert.equal(record.awarding.fee, 350);

  /* no card yet, so no number */
  const early = await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { membershipNumber: "NCBI-2026-0017" });
  assert.equal(early.status, 409);
  assert.match(early.body.error, /no card yet/);

  await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { status: "submitted" });
  await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { status: "approved" });
  const recorded = await call(m.handler, "PATCH", `/api/applications/${id}`, OWNER, { membershipNumber: "NCBI-2026-0017" });
  assert.equal(recorded.status, 200);
  assert.equal(recorded.body.application.membershipNumber, "NCBI-2026-0017");
  assert.match(recorded.body.application.history.at(-1).note, /membership no\. recorded: NCBI-2026-0017/);

  /* an exam application has no membership number */
  const exam = await call(m.handler, "POST", "/api/applications", OWNER, { ...EXAM, email: "notmember@example.invalid" });
  const examNumber = await call(m.handler, "PATCH", `/api/applications/${exam.body.application.id}`, OWNER, { membershipNumber: "X-1" });
  assert.equal(examNumber.status, 400);
  assert.match(examNumber.body.error, /Only a membership card/);
});

test("the exam list decides the program and batch a membership is made for", async () => {
  const m = await setup();
  const exam = await call(m.handler, "POST", "/api/applications", OWNER, {
    ...EXAM, email: "listed@example.invalid", program: "CFMA", batch: "CFMA BATCH 42"
  });
  assert.equal(exam.status, 201);

  /* a membership for another program is refused, and says what the list holds */
  const wrong = await call(m.handler, "POST", "/api/applications", OWNER, {
    type: "membership", email: "listed@example.invalid", program: "NCB", batch: "NCB BATCH 99",
    firstName: "Ana", lastName: "Cruz"
  });
  assert.equal(wrong.status, 409);
  assert.match(wrong.body.error, /not on the student's exam application/);
  assert.match(wrong.body.detail, /CFMA · CFMA BATCH 42/);

  /* the batch on the exam list is the one refused when it is not the one asked for */
  const otherBatch = await call(m.handler, "POST", "/api/applications", OWNER, {
    type: "membership", email: "listed@example.invalid", program: "CFMA", batch: "CFMA BATCH 41",
    firstName: "Ana", lastName: "Cruz"
  });
  assert.equal(otherBatch.status, 409);

  /* the pair on the list is accepted, and the record names the exam application */
  const right = await call(m.handler, "POST", "/api/applications", OWNER, {
    type: "membership", email: "listed@example.invalid", program: "CFMA", batch: "CFMA BATCH 42",
    firstName: "Ana", lastName: "Cruz"
  });
  assert.equal(right.status, 201);
  const record = right.body.application;
  assert.equal(record.program, "CFMA");
  assert.equal(record.batch, "CFMA BATCH 42");
  assert.equal(record.batchSource.source, "exam-list");
  assert.equal(record.batchSource.applicationId, exam.body.application.id);
  assert.equal(record.result, "PASSED");

  /* a student with no exam application is marked, not silently treated as listed */
  const unlisted = await call(m.handler, "POST", "/api/applications", OWNER, {
    type: "membership", email: "nolist@example.invalid", program: "CFMA", batch: "CFMA BATCH 42",
    firstName: "Ben", lastName: "Diaz"
  });
  assert.equal(unlisted.status, 201);
  assert.equal(unlisted.body.application.batchSource.source, "phase2");
  assert.match(unlisted.body.application.batchSource.note, /No exam application for this student/);
});

test("the exam-list provenance is readable on the page, and absent when there is none", () => {
  const applications = require(path.join(ROOT, "js/applications.js"));
  assert.match(applications.batchChip({ batchSource: { source: "exam-list", applicationId: "app_1" } }), /exam list/);
  assert.match(applications.batchChip({ batchSource: { source: "phase2", note: "No exam application for this student" } }), /no exam list/);
  assert.equal(applications.batchChip({}), "");
  assert.equal(applications.batchChip(null), "");
});
