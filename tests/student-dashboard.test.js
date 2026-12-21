/* /student — the page a student opens on their own.

   It must sign in with the claim code, show only that student's records, allow
   only a name correction, and never claim to be connected to production.
   The markup is rendered as a string, so these tests read the page the same way
   a browser would show it, without a browser.

   Run with:  node --test tests/*.test.js */

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const student = require(path.join(ROOT, "js/studentDashboard.js"));
const read = file => fs.readFileSync(path.join(ROOT, file), "utf8");

const RECORD = {
  id: "app_61", type: "exam", email: "ana@example.invalid", program: "NCB", batch: "NCB BATCH 99",
  firstName: "Ana", middleName: "B", lastName: "Cruz", status: "needs_correction",
  examDate: "2027-02-15", createdAt: "2026-12-19T09:30:00.000Z",
  history: [
    { at: "2026-12-19T09:30:00.000Z", from: "", to: "submitted", note: "saved", by: "staff@acti.ph" },
    { at: "2026-12-20T09:00:00.000Z", from: "submitted", to: "needs_correction", note: "middle name is wrong", by: "staff@acti.ph" }
  ]
};

const SESSION = {
  token: "tok_1", email: "ana@example.invalid", expiresAt: "2026-12-20T18:00:00.000Z",
  applications: [RECORD]
};

test("the student page asks for the claim code, and says what it is", () => {
  const html = student.page(null);
  assert.match(html, /Student portal/);
  assert.match(html, /Claim code/);
  assert.match(html, /data-form="signin"/);
  assert.match(html, /ABCD-EFGH/, "the shape of the code is shown");
  assert.match(html, /There is no password/);
  assert.match(html, /Prototype only/);
  assert.match(html, /not connected to production/);
  assert.doesNotMatch(html, /Download my application/, "nothing to download before signing in");
});

test("a signed-in student sees their record, the locked result and the history", () => {
  const html = student.page(SESSION);
  assert.match(html, /ana@example\.invalid/);
  assert.match(html, /Ana B Cruz/);
  assert.match(html, /NCB BATCH 99/);
  assert.match(html, /Needs correction/);
  assert.match(html, /15 February 2027/, "the exam date is written the way a person reads it");
  assert.match(html, /LOCKED/);
  assert.match(html, /middle name is wrong/);
  assert.match(html, /data-action="signout"/);
  assert.match(html, /Download my application \(PDF\)/);
  assert.match(html, /name correction|Name correction/i);
  assert.doesNotMatch(html, /Claim code/, "no sign-in form once signed in");
});

test("only the states a student may act on show a correction form", () => {
  const open = student.correctionForm({ ...RECORD, status: "submitted" });
  assert.match(open, /data-form="correction"/);
  assert.match(open, /Send correction request/);

  const pending = student.correctionForm({
    ...RECORD,
    nameCorrection: { firstName: "Ana", middleName: "Bee", lastName: "Cruz", status: "pending" }
  });
  assert.match(pending, /waiting for the office/);
  assert.match(pending, /Ana Bee Cruz/);
  assert.doesNotMatch(pending, /data-form="correction"/, "one request at a time");

  for (const status of ["approved", "rejected"]) {
    const closed = student.correctionForm({ ...RECORD, status });
    assert.match(closed, /application is closed/);
    assert.doesNotMatch(closed, /data-form="correction"/);
  }
});

test("a membership record shows its verified result and certificate, not an exam date", () => {
  const html = student.recordCard({
    id: "app_62", type: "membership", program: "CFMA", batch: "CFMA BATCH 42",
    firstName: "P", lastName: "Q", status: "invite_ready", result: "PASSED",
    certificateNumber: "CFMA-001"
  });
  assert.match(html, /Membership application/);
  assert.match(html, /Verified result/);
  assert.match(html, /PASSED/);
  assert.match(html, /CFMA-001/);
  assert.doesNotMatch(html, /Exam date/);
});

test("whatever the API sends is escaped before it becomes markup", () => {
  const html = student.recordCard({
    ...RECORD,
    firstName: '<img src=x onerror="alert(1)">',
    history: [{ at: "2026-12-20T09:00:00.000Z", to: "submitted", note: "<script>bad()</script>" }]
  });
  assert.doesNotMatch(html, /<img src=x/);
  assert.doesNotMatch(html, /<script>bad\(\)<\/script>/);
  assert.match(html, /&lt;img src=x/);
  assert.equal(student.escapeHtml(`"><b>'&`), "&quot;&gt;&lt;b&gt;&#39;&amp;");
});

test("statuses and dates are worded for a student, not for the database", () => {
  assert.equal(student.statusLabel("invite_ready"), "Invite ready");
  assert.equal(student.statusLabel("needs_correction"), "Needs correction");
  assert.equal(student.statusLabel(""), "—");
  assert.equal(student.statusClass("approved"), "success");
  assert.equal(student.statusClass("needs_correction"), "warning");
  assert.equal(student.statusClass("submitted"), "pending");
  assert.equal(student.formatDate("2027-02-15"), "15 February 2027");
  assert.equal(student.formatDate("whenever"), "whenever");
  assert.equal(student.formatMoment("2026-12-20T09:00:00.000Z"), "2026-12-20 09:00");
  assert.equal(student.fullName({ firstName: "A", middleName: "", lastName: "B" }), "A B");
});

test("a failure is explained, and a switched-off prototype says so", () => {
  const make = (status, message) => Object.assign(new Error(message), { status });
  assert.match(student.failureText(make(501, "prototype off")), /switched off in this deployment/);
  assert.match(student.failureText(make(401, "That e-mail and code do not match a saved application")), /do not match/);
  assert.match(student.failureText(make(429, "Too many wrong codes for this e-mail")), /Too many wrong codes/);
  assert.match(student.failureText(make(409, "A correction is already waiting for a decision")), /already waiting/);
  assert.match(student.failureText(Object.assign(new TypeError("fetch failed"), {})), /could not be reached/);
});

test("the token lives in sessionStorage and ends with the tab", async () => {
  const bag = new Map();
  globalThis.sessionStorage = {
    getItem: key => (bag.has(key) ? bag.get(key) : null),
    setItem: (key, value) => bag.set(key, String(value)),
    removeItem: key => bag.delete(key)
  };
  try {
    assert.equal(student.readSession(), null);
    student.writeSession({ token: "tok_1", email: "ana@example.invalid" });
    assert.equal(bag.size, 1);
    assert.equal(student.readSession().token, "tok_1");
    student.writeSession({ token: "old", expiresAt: "2000-01-01T00:00:00.000Z" });
    assert.equal(student.readSession(), null, "an expired session is not used");
    student.writeSession(null);
    assert.equal(bag.size, 0);
  } finally {
    student.writeSession(null);
    delete globalThis.sessionStorage;
  }
});

test("the page talks to the three student endpoints and nothing else", async () => {
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ url, method: (options && options.method) || "GET", headers: (options && options.headers) || {} });
    return { ok: true, status: 200, json: async () => ({ ok: true, token: "tok_2", email: "ana@example.invalid", applications: [RECORD] }) };
  };
  try {
    const res = await student.request("/api/applications/session", { method: "POST", body: JSON.stringify({ email: "a", code: "b" }) });
    assert.equal(res.token, "tok_2");
    assert.equal(calls[0].url, "/api/applications/session");
    assert.equal(calls[0].method, "POST");
    assert.equal(calls[0].headers["Content-Type"], "application/json");
  } finally {
    globalThis.fetch = realFetch;
  }

  /* an error carries the status, so the page can explain it */
  globalThis.fetch = async () => ({ ok: false, status: 401, json: async () => ({ error: "That e-mail and code do not match a saved application" }) });
  try {
    await assert.rejects(() => student.request("/api/applications/session", { method: "POST" }), error => {
      assert.equal(error.status, 401);
      assert.match(error.message, /do not match/);
      return true;
    });
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("the page ships with its own styles and loads the writer before the module", () => {
  const page = read("student.html");
  assert.match(page, /css\/student\.css/);
  assert.match(page, /css\/applications\.css/);
  assert.match(page, /js\/studentDashboard\.js/);
  assert.ok(page.indexOf("js/pdf.js") < page.indexOf("js/applications.js"), "the PDF writer comes first");
  assert.ok(page.indexOf("js/applications.js") < page.indexOf("js/studentDashboard.js"));
  assert.doesNotMatch(page, /fonts\.googleapis\.com/, "Poppins stays bundled");

  const css = read("css/student.css");
  for (const name of ["student-shell", "student-head", "student-form", "student-facts", "student-history", "student-alert", "student-session-line", "student-foot", "student-lock", "student-count", "student-subhead", "student-actions", "student-hint", "student-body"]) {
    assert.ok(css.includes(`.${name}`), `${name} has a rule`);
  }

  const vercel = JSON.parse(read("vercel.json"));
  const route = vercel.routes.find(entry => entry.src === "/student");
  assert.deepEqual(route, { src: "/student", dest: "/student.html" });
  assert.ok(vercel.routes.some(entry => entry.src === "/api/applications(.*)"), "the API route is still there");
});

test("the PDF of a record comes from the same writer the staff screens use", () => {
  const applications = require(path.join(ROOT, "js/applications.js"));
  const real = globalThis.ACTIApplications;
  globalThis.ACTIApplications = applications;
  try {
    const made = student.downloadPdf(RECORD);
    assert.ok(made.bytes instanceof Uint8Array);
    assert.equal(Buffer.from(made.bytes).toString("latin1").slice(0, 8), "%PDF-1.4");
    assert.equal(made.name, "ACTI-EXAM-app_61.pdf");
  } finally {
    if (real === undefined) delete globalThis.ACTIApplications;
    else globalThis.ACTIApplications = real;
  }

  globalThis.ACTIApplications = undefined;
  assert.throws(() => student.downloadPdf(RECORD), /PDF writer is not loaded/);
  if (real === undefined) delete globalThis.ACTIApplications;
  else globalThis.ACTIApplications = real;
});

test("?sample=1 shows the layout with fictional records and nothing that can be sent", () => {
  const html = student.page(student.SAMPLE, null, { sample: true });
  assert.match(html, /Sample data\./);
  assert.match(html, /fictional records/);
  assert.match(html, /Sample layout — this is not your record/);
  assert.match(html, /sample\.student@example\.invalid/);
  assert.match(html, /NCB BATCH 99/);
  assert.match(html, /CFMA-SAMPLE-001/);
  assert.match(html, /Sample session/);
  assert.doesNotMatch(html, /data-form="correction"/, "no form in sample mode");
  assert.doesNotMatch(html, /data-action="download-pdf"/);
  assert.doesNotMatch(html, /data-action="signout"/);
  assert.doesNotMatch(html, /data-form="signin"/);

  assert.equal(student.isSample("1"), true);
  assert.equal(student.isSample("yes"), true);
  assert.equal(student.isSample(null), false);
  assert.equal(student.isSample("0"), false);

  /* the real page is unchanged */
  const real = student.page({ token: "t", email: "a@example.invalid", applications: [RECORD] });
  assert.match(real, /data-form="correction"/);
  assert.doesNotMatch(real, /Sample data\./);
});

test("mount renders the sample when the page is opened with ?sample=1", () => {
  const el = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  const real = globalThis.location;
  globalThis.location = { search: "?sample=1" };
  try {
    student.mount(el, {});
    assert.match(el.innerHTML, /Sample data\./);
  } finally {
    if (real === undefined) delete globalThis.location;
    else globalThis.location = real;
  }
});

test("a student fills in their own details, with the consent sentence the server stores", () => {
  const api = require(path.join(ROOT, "api/applications.js"));

  /* the page's ten fields are exactly the ten the server accepts */
  assert.deepEqual([...student.DETAIL_NAMES].sort(), [...api.STUDENT_EDITABLE].sort());

  const invite = {
    id: "app_m1", type: "membership", email: "ana@example.invalid", program: "CFMA", batch: "CFMA BATCH 42",
    firstName: "Ana", lastName: "Cruz", status: "invite_ready", result: "PASSED", certificateNumber: "CFMA-2026-0001",
    resultSource: { source: "phase2", batch: "batch-cfma-42", line: 4 },
    homeAddress: "12 Sample Street", school: "Sample College", history: []
  };

  const form = student.detailsForm(invite, { consentText: api.CONSENT_TEXT });
  assert.match(form, /data-form="submission"/);
  for (const name of api.STUDENT_EDITABLE) assert.match(form, new RegExp(`name="${name}"`), name);
  assert.match(form, /type="checkbox" name="consent" required/);
  assert.match(form, new RegExp(api.CONSENT_TEXT.slice(0, 40).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(form, /12 Sample Street/, "what the office already has is filled in");
  assert.match(form, /Submit my details/);
  /* nothing the office keeps is asked for here */
  for (const locked of ["result", "certificateNumber", "program", "batch", "email"]) {
    assert.doesNotMatch(form, new RegExp(`name="${locked}"`));
  }

  /* the sentence is escaped, whichever way it is worded */
  const risky = student.detailsForm(invite, { consentText: "I agree <script>alert(1)</script>" });
  assert.doesNotMatch(risky, /<script>/);
  assert.match(risky, /&lt;script&gt;/);

  /* a submitted record says when, and still offers the form again */
  const sent = student.detailsForm({ ...invite, status: "submitted", consent: { at: "2026-12-20T10:00:00.000Z", text: api.CONSENT_TEXT } }, { consentText: api.CONSENT_TEXT });
  assert.match(sent, /details were submitted on 2026-12-20 10:00/);
  assert.match(sent, /data-form="submission"/);

  /* closed and waiting states say so instead of showing a form that would 409 */
  for (const status of ["approved", "rejected"]) {
    const closed = student.detailsForm({ ...invite, status }, { consentText: api.CONSENT_TEXT });
    assert.doesNotMatch(closed, /data-form="submission"/);
    assert.match(closed, /closed/);
  }
  const waiting = student.detailsForm({ ...invite, status: "needs_correction" }, { consentText: api.CONSENT_TEXT });
  assert.doesNotMatch(waiting, /data-form="submission"/);
  assert.match(waiting, /reopen/);

  /* the documents: a signature and a 2x2 photo for an exam, the payment proof
     for a membership, and a line that says which one is still missing */
  const examForm = student.detailsForm({ ...invite, type: "exam", status: "submitted", files: { signature: { uploadedAt: "2026-12-20T10:00:00.000Z" } } }, { consentText: api.CONSENT_TEXT });
  assert.match(examForm, /name="file-signature"/);
  assert.match(examForm, /name="file-photo"/);
  assert.doesNotMatch(examForm, /name="file-payment"/);
  assert.match(examForm, /Your signature \(photo or scan\): <b>sent 2026-12-20 10:00/);
  assert.match(examForm, /Your 2x2 photo: <b>not sent yet/);
  assert.match(student.detailsForm(invite, {}) , /name="file-payment"/);
  assert.match(student.detailsForm(invite, {}), /₱350/);
  assert.doesNotMatch(student.detailsForm(invite, {}), /name="file-signature"/);
  /* a document is never drawn as a link to Drive: the page cannot read it back */
  assert.doesNotMatch(examForm, /drive\.google\.com/);

  /* the whole page carries the sentence the API sent with the session */
  const html = student.page({ ...SESSION, applications: [invite], consentText: api.CONSENT_TEXT });
  assert.match(html, /Submit my details/);
  assert.ok(html.includes(api.CONSENT_TEXT));
  assert.doesNotMatch(html, /is connected to production/);
});

test("sign in goes through Google first, and says why when it refuses", () => {
  const google = student.signInPanel(null, { google: true, claimCode: true });
  assert.match(google, /href="\/api\/google\/student\?next=\/student\.html"/);
  assert.match(google, /Sign in with Google/);
  assert.match(google, /Sign in with the claim code/, "the code stays as the fallback");
  assert.match(google, /data-form="signin"/);
  assert.match(google, /Only an account that already has an Exam or Membership application can sign in/);

  /* a deployment without the Google client draws only the code form */
  const codeOnly = student.signInPanel(null, { google: false, claimCode: true });
  assert.doesNotMatch(codeOnly, /api\/google\/student/);
  assert.match(codeOnly, /Sign in with the claim code/);

  /* every reason the server can send has a sentence, and none is a dead end */
  for (const reason of ["no_record", "unverified", "denied", "failed", "not_configured", "unavailable"]) {
    const text = student.AUTH_ERRORS[reason];
    assert.ok(text && text.length > 20, reason);
    const page = student.page(null, { ok: false, text }, { signIn: { google: true, claimCode: true } });
    assert.ok(page.includes(student.escapeHtml(text)), reason);
  }
  assert.match(student.AUTH_ERRORS.no_record, /Ask the office to save your application/);

  /* the token is only read from the fragment, and only when it looks like one */
  assert.equal(student.tokenFromHash("#token=abc.def"), "abc.def");
  assert.equal(student.tokenFromHash("token=abc.def"), "abc.def");
  assert.equal(student.tokenFromHash("#token=not-a-token"), "");
  assert.equal(student.tokenFromHash(""), "");
  assert.equal(student.tokenFromHash("#nothing=1"), "");
});

test("a document field offers an Upload button, not the browser's own chooser", () => {
  const html = student.page({
    ...SESSION,
    applications: [{ ...RECORD, status: "submitted" }],
    consentText: "I agree that the signature I submit may be used on my Membership ID if I pass the exam."
  });
  assert.match(html, /class="student-file-btn" aria-hidden="true">Upload</);
  assert.match(html, /data-file-name="signature"/);
  assert.match(html, /data-file-label="signature">No file chosen</);
  assert.match(html, /name="file-signature" accept="application\/pdf,image\/jpeg,image\/png"/, "the input is still inside the label, so the button opens the picker");
  assert.equal((html.match(/data-file-name=/g) || []).length, 2, "exam records take a signature and a 2x2 photo");
});

test("the new sheet and upload pieces are styled", () => {
  const appCss = read("css/applications.css");
  for (const rule of [".appx-sheet-head", ".appx-sheet-logo", ".appx-sheet-section", ".appx-sheet-grid", ".appx-sheet-field", ".appx-sheet-decide", ".appx-sheet-final", ".appx-sheet-message", ".appx-hero", ".appx-hero-seal", ".appx-institutes", ".appx-institutes-item", ".appx-status-cards", ".appx-status-card", ".appx-institute-seal"]) {
    assert.ok(appCss.includes(rule), `${rule} needs a rule`);
  }
  const studentCss = read("css/student.css");
  for (const rule of [".student-file-control", ".student-file-btn", ".student-file-name"]) {
    assert.ok(studentCss.includes(rule), `${rule} needs a rule`);
  }
});

test("a membership form stays closed until the result is released", () => {
  const closed = student.page({
    ...SESSION,
    applications: [{ ...RECORD, type: "membership", status: "invite_ready", result: "PASSED", resultSource: { source: "unverified" } }],
    consentText: "I agree that the signature I submit may be used on my Membership ID if I pass the exam."
  });
  assert.match(closed, /has not been released yet/);
  assert.doesNotMatch(closed, /data-form="submission"/, "no form to fill in");

  const open = student.page({
    ...SESSION,
    applications: [{ ...RECORD, type: "membership", status: "invite_ready", result: "PASSED", resultSource: { source: "phase2", batch: "b1", line: 4 } }],
    consentText: "I agree that the signature I submit may be used on my Membership ID if I pass the exam."
  });
  assert.match(open, /data-form="submission"/);
  assert.doesNotMatch(open, /has not been released yet/);
});

test("a membership record names the institute that awards it", () => {
  const html = student.page({
    ...SESSION,
    applications: [{
      ...RECORD, type: "membership", status: "invite_ready", program: "CJB", result: "PASSED",
      resultSource: { source: "phase2", batch: "b1", line: 4 },
      awarding: { institute: "NCBI", instituteName: "National Certified Bookkeepers Institute, Inc. (NCBI)", seal: "assets/institutes/ncbi.png" }
    }],
    consentText: "consent"
  });
  assert.match(html, /Awarded by/);
  assert.match(html, /National Certified Bookkeepers Institute, Inc\./);
  assert.match(html, /assets\/institutes\/ncbi\.png/);
});

test("the membership form says which institute to pay, from that institute's own row", () => {
  const base = {
    id: "app_pay", type: "membership", email: "ana@example.invalid", status: "invite_ready",
    resultSource: { source: "phase2" }, firstName: "Ana", lastName: "Cruz", program: "NCB", batch: "NCB BATCH 99"
  };
  const awarding = require(path.join(__dirname, "..", "api/_awarding.js"));

  const ncb = student.paymentPanel({ ...base, awarding: awarding.forProgram("NCB") });
  assert.match(ncb, /Where to pay the ₱350/);
  assert.match(ncb, /National Certified Bookkeepers Institute Inc\. or NCBI/, "the payee is the institute");
  assert.match(ncb, /2000 5657 3398/);
  assert.match(ncb, /EastWest/);
  assert.doesNotMatch(ncb, /ACTI account/);

  /* a different program pays a different institute */
  const cfma = student.paymentPanel({ ...base, program: "CFMA", awarding: awarding.forProgram("CFMA") });
  assert.match(cfma, /Institute of Accounting Technologists/);
  assert.match(cfma, /2000 5750 7143/);

  /* an exam application has nothing to pay here, and a program with no bank row
     shows no panel rather than an invented account */
  assert.equal(student.paymentPanel({ ...base, type: "exam", awarding: awarding.forProgram("NCB") }), "");
  assert.equal(student.paymentPanel({ ...base, awarding: { institute: "X", bank: {} } }), "");

  /* the account is on the record the page reads, so the student sees it */
  const form = student.detailsForm({ ...base, awarding: awarding.forProgram("NCB") }, { consentText: "I agree." });
  assert.match(form, /2000 5657 3398/);
});

test("the student sees their membership number once the institute issues it", () => {
  const record = {
    id: "app_num", type: "membership", email: "ana@example.invalid", status: "approved",
    resultSource: { source: "phase2" }, firstName: "Ana", lastName: "Cruz",
    program: "NCB", batch: "NCB BATCH 99", certificateNumber: "NCB-77"
  };
  assert.doesNotMatch(student.recordCard(record), /Membership no\./, "nothing to show before it is issued");
  const card = student.recordCard({ ...record, membershipNumber: "NCBI-2026-0017" });
  assert.match(card, /Membership no\./);
  assert.match(card, /NCBI-2026-0017/);
});
