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
const ENV_KEYS = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_TABLE", "EXAM_MEMBERSHIP_API", "VERCEL_ENV", "STUDENT_SESSION_SECRET", "APPLICATIONS_DRIVE_FOLDER_ID"];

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
      type: "membership", email: "other@example.invalid", program: "CFMA", batch: "CFMA BATCH 42",
      firstName: "O", lastName: "R"
    });
    assert.equal((await callToken(m.handler, "PATCH", `/api/applications/${other.body.application.id}`, token, {
      submission: { consent: true, details: { contact: "09000000000" } }
    })).status, 404);
  } finally {
    delete process.env.STUDENT_SESSION_SECRET;
  }
});
