const test = require("node:test");
const assert = require("node:assert/strict");
const applications = require("../js/applications.js");

test("exam roster imports supported fields and flags duplicate identities per program and batch", () => {
  const rows = applications.mapExamRoster([
    applications.EXAM_HEADERS,
    ["candidate@example.invalid", "CFMA", "First", "M", "Last", "CMA", "Home address", "1998-04-18", "Not specified", "Not specified", "College", "School address", "Course", "2020", "09000000000", "Shipping address", "CFMA BATCH 42", "2027-02-15"],
    ["candidate@example.invalid", "CFMA", "First", "M", "Last", "CMA", "Home address", "1998-04-18", "Not specified", "Not specified", "College", "School address", "Course", "2020", "09000000000", "Shipping address", "CFMA BATCH 42", "2027-02-15"]
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].email, "candidate@example.invalid");
  assert.equal(rows[0].homeAddress, "Home address");
  assert.equal(rows[0].dateOfBirth, "1998-04-18");
  assert.equal(rows[0].eligibility, "CMA");
  assert.match(rows[1].rowError, /Duplicate/);
  assert.equal(applications.EXAM_HEADERS.some(header => /photo/i.test(header)), false);
});

test("exam roster requires email, program, names, eligibility, and batch", () => {
  assert.throws(() => applications.mapExamRoster([
    ["Email Address", "First Name"],
    ["person@example.invalid", "First"]
  ]), /Missing required columns/);
});

test("CSV parser preserves quoted commas, escaped quotes, and embedded newlines", () => {
  assert.deepEqual(applications.parseCsv('Name,Address,Note\r\n"Doe, Jane","12 Main St","Said ""hello"""\r\n"New\nLine",A,B'), [
    ["Name", "Address", "Note"],
    ["Doe, Jane", "12 Main St", 'Said "hello"'],
    ["New\nLine", "A", "B"]
  ]);
});

test("membership demo imports only Phase 2 passers and preserves locked source status", () => {
  const rows = applications.sampleMembershipPreview();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].email, "actinst.admin@gmail.com");
  assert.ok(rows.every(row => row.result === "PASSED" && row.status === "Invite ready"));
});

test("Exam and Membership pages offer Admin dashboard and Student view with the demo identity", () => {
  function stubRoot() {
    const listeners = [];
    return {
      innerHTML: "",
      querySelector(selector) { return null; },
      querySelectorAll(selector) {
        if (selector !== "[data-view]") return [];
        return [{
          addEventListener(event, callback) { if (event === "click") listeners.push(callback); },
          getAttribute(name) { return name === "data-view" ? "student" : ""; }
        }];
      },
      showStudent() { listeners.at(-1)(); }
    };
  }

  const examRoot = stubRoot();
  applications.renderExam(examRoot);
  assert.match(examRoot.innerHTML, /Admin dashboard/);
  assert.match(examRoot.innerHTML, /Student view/);
  examRoot.showStudent();
  assert.match(examRoot.innerHTML, /STUDENT PREVIEW/);
  assert.match(examRoot.innerHTML, /actinst\.admin@gmail\.com/);
  assert.match(examRoot.innerHTML, /View sample exam PDF/);

  const membershipRoot = stubRoot();
  applications.renderMembership(membershipRoot);
  assert.match(membershipRoot.innerHTML, /Admin dashboard/);
  assert.match(membershipRoot.innerHTML, /Student view/);
  assert.match(membershipRoot.innerHTML, /actinst\.admin@gmail\.com/);
  membershipRoot.showStudent();
  assert.match(membershipRoot.innerHTML, /PASSED · PHASE 2/);
  assert.match(membershipRoot.innerHTML, /View sample Membership PDF/);
});

test("an Excel date cell becomes a readable date instead of a serial number", () => {
  assert.equal(applications.excelSerialToIso(46433), "2027-02-15");
  assert.equal(applications.excelSerialToIso("2027-02-15"), "2027-02-15");
  assert.equal(applications.excelSerialToIso(""), "");
  assert.equal(applications.excelSerialToIso("123456"), "123456");
  assert.equal(applications.formatIsoDate("2027-02-15"), "15 February 2027");
  assert.equal(applications.formatIsoDate("Feb 2027"), "Feb 2027");

  const rows = applications.mapExamRoster([
    applications.EXAM_HEADERS,
    ["candidate@example.invalid", "NCB", "First", "M", "Last", "NCB", "Home", 31872, "Not specified", "Not specified", "College", "School", "Course", "2020", "09000000000", "Shipping", "NCB BATCH 99", 46433]
  ]);
  assert.equal(rows[0].dateOfBirth, "1987-04-05");
  assert.equal(rows[0].examDate, "2027-02-15");
});

test("an imported roster drives the stats, the student view, and the application list", () => {
  function stubRoot() {
    const handlers = [];
    const buttons = { "[data-view]": ["admin", "student"], "[data-tab]": ["roster", "applications"] };
    return {
      innerHTML: "",
      querySelector() { return null; },
      querySelectorAll(selector) {
        const values = buttons[selector];
        if (!values) return [];
        const attribute = selector === "[data-view]" ? "data-view" : "data-tab";
        return values.map(view => ({
          getAttribute(name) { return name === attribute ? view : null; },
          addEventListener(event, callback) { if (event === "click") handlers.push({ view, callback }); }
        }));
      },
      click(view) { handlers.findLast(item => item.view === view).callback(); }
    };
  }

  applications.setExamRoster(applications.mapExamRoster([
    applications.EXAM_HEADERS,
    ["good@example.invalid", "NCB", "Ana", "B", "Cruz", "NCB", "Home", "1998-04-18", "Female", "Single", "College", "School", "Course", "2020", "09000000000", "Shipping", "NCB BATCH 99", "2027-02-15"],
    ["not-an-email", "NCB", "Bad", "", "Row", "NCB", "Home", "1998-04-18", "Female", "Single", "College", "School", "Course", "2020", "09000000000", "Shipping", "NCB BATCH 99", "2027-02-15"]
  ]));

  const examRoot = stubRoot();
  applications.renderExam(examRoot);
  /* the view switch is module state, so start this check on the admin dashboard */
  examRoot.click("admin");
  assert.match(examRoot.innerHTML, /NCB BATCH 99/);
  assert.match(examRoot.innerHTML, /Roster entries<\/span><b>2</);
  assert.match(examRoot.innerHTML, /No application<\/span><b>2</);
  assert.match(examRoot.innerHTML, /appx-row-error">Invalid email/);

  examRoot.click("applications");
  assert.match(examRoot.innerHTML, /No submission yet/);

  examRoot.click("student");
  assert.match(examRoot.innerHTML, /ELIGIBLE · NCB/);
  assert.match(examRoot.innerHTML, /15 February 2027/);
  assert.doesNotMatch(examRoot.innerHTML, /CFMA/);

  applications.setExamRoster([]);
  const demoRoot = stubRoot();
  applications.renderExam(demoRoot);
  demoRoot.click("admin");
  demoRoot.click("roster");
  assert.match(demoRoot.innerHTML, /CFMA BATCH 42/);
});

test("the prototype ships a real stylesheet: every class is styled and Poppins is bundled", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  const js = read("js/applications.js");
  const css = read("css/applications.css");

  const used = new Set();
  for (const match of js.matchAll(/class="([^"$]*)"/g)) {
    for (const name of match[1].split(/\s+/)) {
      if (name.startsWith("appx-") || name === "lock-tag" || name === "span-2") used.add(name);
    }
  }
  const unstyled = [...used].filter(name => !css.includes(`.${name}`));
  assert.deepEqual(unstyled, [], `classes with no rule in css/applications.css: ${unstyled.join(", ")}`);

  for (const weight of [400, 500, 600, 700]) {
    assert.match(css, new RegExp(`font-weight: ${weight};`));
    assert.ok(fs.existsSync(path.join(__dirname, "..", "assets", "fonts", `poppins-latin-${weight}.woff2`)));
  }
  assert.match(css, /@font-face/);
  assert.match(css, /assets\/fonts\/poppins-latin-400\.woff2|\.\.\/assets\/fonts\/poppins-latin-400\.woff2/);

  const page = read("preview/exam-membership.html");
  assert.match(page, /applications\.css/);
  assert.match(page, /applications\.js/);
});

test("a workbook whose first tab is empty still imports from the tab with data", () => {
  assert.equal(applications.sheetPathFor("/xl/worksheets/sheet2.xml"), "xl/worksheets/sheet2.xml");
  assert.equal(applications.sheetPathFor("../worksheets/sheet3.xml"), "xl/worksheets/sheet3.xml");
  assert.equal(applications.sheetPathFor("worksheets/sheet1.xml"), "xl/worksheets/sheet1.xml");
  assert.equal(applications.sheetPathFor(""), "");

  const cover = [["ACTI EXAM LIST"], []];
  const roster = [applications.EXAM_HEADERS, ["a@example.invalid", "NCB", "A", "", "B", "NCB", "Home", "1998-04-18", "Not specified", "Not specified", "College", "School", "Course", "2020", "09", "Shipping", "NCB BATCH 99", "2027-02-15"]];
  assert.deepEqual(applications.firstSheetWithData([cover, roster]), cover);
  assert.deepEqual(applications.firstSheetWithData([[[]]]), []);

  /* the tab with the roster headings is the one read, even after a cover tab */
  assert.ok(applications.rosterSheetScore(roster) >= 3);
  assert.equal(applications.rosterSheetScore(cover), 0);
  assert.deepEqual(applications.pickRosterSheet([cover, roster]), roster);
  assert.deepEqual(applications.pickRosterSheet([cover]), cover);
});

test("the demo identity can be reseeded for a review without touching the browser data", () => {
  assert.equal(applications.setDemoEmail("not-an-email"), false);
  assert.equal(applications.setDemoEmail("  Reviewer@Example.invalid "), true);
  assert.deepEqual(applications.sampleMembershipPreview().map(row => row.email).sort(), ["passer.two@example.invalid", "reviewer@example.invalid"]);

  function stubRoot() {
    return { innerHTML: "", querySelector() { return null; }, querySelectorAll() { return []; } };
  }
  const examRoot = stubRoot();
  applications.renderExam(examRoot);
  assert.match(examRoot.innerHTML, /reviewer@example\.invalid/);

  /* back to the address this prototype was agreed with */
  assert.equal(applications.setDemoEmail("actinst.admin@gmail.com"), true);
  assert.ok(applications.sampleMembershipPreview().some(row => row.email === "actinst.admin@gmail.com"));
});

test("a membership name correction is proposed by the student and decided by staff", () => {
  const passer = {
    email: "passer@example.invalid", firstName: "SAMPLE", middleName: "B", lastName: "PASER",
    program: "NCB", batch: "NCB BATCH 99", result: "PASSED", certificateNumber: "DEMO-NCB-002", status: "Invite ready"
  };

  /* the verified result is never changed by the request */
  assert.equal(applications.proposeCorrection(passer, { firstName: "", lastName: "PASER" }).ok, false);
  assert.equal(applications.proposeCorrection(passer, { firstName: "SAMPLE", middleName: "B", lastName: "PASER" }).ok, false);
  assert.equal(passer.result, "PASSED");

  const asked = applications.proposeCorrection(passer, { firstName: "SAMPLE", middleName: "B", lastName: "PEREZ", reason: "wrong spelling" });
  assert.equal(asked.ok, true);
  assert.equal(passer.correction.status, "pending");
  assert.equal(passer.firstName, "SAMPLE", "asking does not change the name yet");

  /* one request at a time */
  assert.equal(applications.proposeCorrection(passer, { firstName: "Anna", lastName: "PEREZ" }).ok, false);

  const approved = applications.decideCorrection(passer, "approve");
  assert.equal(approved.ok, true);
  assert.equal(passer.lastName, "PEREZ", "the proposal is applied on approval");
  assert.equal(passer.correction.status, "approved");
  assert.equal(passer.result, "PASSED", "the verified result stays locked");
  assert.equal(applications.decideCorrection(passer, "approve").ok, false, "nothing is waiting any more");

  const rejected = { ...passer, correction: { firstName: "X", lastName: "Y", status: "pending" } };
  applications.decideCorrection(rejected, "reject");
  assert.equal(rejected.correction.status, "rejected");
  assert.equal(rejected.firstName, passer.firstName);
});

test("the membership Student view offers the correction form and the queue decides it", () => {
  function stubRoot() {
    const handlers = [];
    const values = { firstName: "ACTI", middleName: "", lastName: "ADMIN DEMOS", reason: "extra letter in the last name" };
    const buttons = { "[data-view]": ["admin", "student"], "[data-tab]": ["passers", "membershipApps", "membershipPdf"] };
    const actions = ["propose-correction", "correction-approve", "correction-reject"];
    return {
      innerHTML: "",
      querySelector() { return null; },
      querySelectorAll(selector) {
        if (buttons[selector]) {
          const attribute = selector === "[data-view]" ? "data-view" : "data-tab";
          return buttons[selector].map(view => ({
            getAttribute(name) { return name === attribute ? view : null; },
            addEventListener(event, callback) { if (event === "click") handlers.push({ kind: view, callback }); }
          }));
        }
        if (selector === "[data-correction]") {
          return Object.keys(values).map(key => ({ getAttribute: () => key, value: values[key] }));
        }
        if (selector === "[data-action]") {
          return actions.map(action => ({
            getAttribute(name) { return name === "data-action" ? action : name === "data-email" ? "actinst.admin@gmail.com" : null; },
            addEventListener(event, callback) { if (event === "click") handlers.push({ kind: action, callback }); }
          }));
        }
        return [];
      },
      click(kind) { handlers.findLast(item => item.kind === kind).callback(); }
    };
  }

  /* a clean demo passer */
  applications.setDemoEmail("actinst.admin@gmail.com");

  const root = stubRoot();
  applications.renderMembership(root);
  root.click("student");
  assert.match(root.innerHTML, /Name correction/);
  assert.match(root.innerHTML, /Send to staff \(demo\)/);
  assert.doesNotMatch(root.innerHTML, /PENDING REVIEW/);

  root.click("propose-correction");
  assert.match(root.innerHTML, /PENDING REVIEW/);
  assert.match(root.innerHTML, /ADMIN DEMOS/);
  assert.match(root.innerHTML, /extra letter in the last name/);

  root.click("admin");
  root.click("membershipApps");
  assert.match(root.innerHTML, /Name corrections/);
  assert.match(root.innerHTML, /Approve/);
  assert.match(root.innerHTML, /Reject/);
  assert.match(root.innerHTML, /ADMIN DEMO/);

  root.click("correction-approve");
  assert.match(root.innerHTML, /APPROVED/);
  assert.doesNotMatch(root.innerHTML, /Reject/);

  /* the demo passer is left as it was for the next test */
  applications.setDemoEmail("actinst.admin@gmail.com");
});

test("the screens say whether the saved records are readable, and stay on demo data when they are not", async () => {
  function stubRoot() {
    return { innerHTML: "", querySelector() { return null; }, querySelectorAll() { return []; } };
  }
  const examRoot = () => {
    const root = stubRoot();
    applications.renderExam(root);
    return root;
  };

  /* no client at all: the standalone preview page */
  applications.setRecordApi(null);
  await applications.refreshSaved(true);
  assert.equal(applications.savedState().state, "off");
  const standalone = examRoot();
  assert.match(standalone.innerHTML, /records API is switched off/);

  /* the route answers 501 while EXAM_MEMBERSHIP_API is unset */
  const switchedOff = { applications() { const error = new Error("switched off"); error.status = 501; return Promise.reject(error); } };
  applications.setRecordApi(switchedOff);
  await applications.refreshSaved(true);
  assert.equal(applications.savedState().state, "off");

  /* signed in, API on, nothing saved yet */
  const empty = { applications: type => Promise.resolve({ ok: true, type, count: 0, applications: [] }) };
  applications.setRecordApi(empty);
  await applications.refreshSaved(true);
  assert.equal(applications.savedState().state, "on");
  const emptyRoot = examRoot();
  assert.match(emptyRoot.innerHTML, /No exam record saved yet/);

  /* signed in, API on, one exam record and one membership record */
  const records = {
    applications(type) {
      const row = type === "exam"
        ? { id: "app_1", type: "exam", email: "ana@example.invalid", program: "NCB", batch: "NCB BATCH 99", firstName: "Ana", lastName: "Cruz", status: "submitted", updatedAt: "2026-12-20T09:00:00.000Z" }
        : { id: "app_2", type: "membership", email: "ben@example.invalid", program: "CFMA", batch: "CFMA BATCH 42", firstName: "Ben", lastName: "Reyes", status: "invite_ready" };
      return Promise.resolve({ ok: true, type, count: 1, applications: [row] });
    }
  };
  applications.setRecordApi(records);
  await applications.refreshSaved(true);
  assert.deepEqual(applications.savedState().counts, { exam: 1, membership: 1 });

  const withRecord = examRoot();
  assert.match(withRecord.innerHTML, /Saved exam records/);
  assert.match(withRecord.innerHTML, /1 SAVED/);
  assert.match(withRecord.innerHTML, /Ana Cruz/);
  assert.match(withRecord.innerHTML, /app_1/);

  const membershipRoot = stubRoot();
  applications.renderMembership(membershipRoot);
  assert.match(membershipRoot.innerHTML, /No membership record saved yet|Saved membership records/);

  /* a failure that is not "switched off" is named, not hidden */
  applications.setRecordApi({ applications() { return Promise.reject(new Error("Not signed in")); } });
  await applications.refreshSaved(true);
  assert.equal(applications.savedState().state, "error");
  const failed = examRoot();
  assert.match(failed.innerHTML, /Saved records could not be read: Not signed in/);

  applications.setRecordApi(null);
  await applications.refreshSaved(true);
});

test("the dashboard draws the page, reads the saved records, then draws again", async () => {
  function stubRoot() {
    return { innerHTML: "", querySelector() { return null; }, querySelectorAll() { return []; } };
  }

  const records = {
    calls: 0,
    applications(type) {
      this.calls++;
      const row = { id: "app_9", type, email: "ana@example.invalid", program: "NCB", batch: "NCB BATCH 99", firstName: "Ana", lastName: "Cruz", status: "submitted" };
      return Promise.resolve({ ok: true, type, count: 1, applications: [row] });
    }
  };

  const root = stubRoot();
  const state = await applications.mountWithRecords("exam", root, records);
  assert.equal(records.calls, 2, "both types are read once");
  assert.equal(state.state, "on");
  assert.equal(state.counts.exam, 1);
  assert.match(root.innerHTML, /Saved exam records/);
  assert.match(root.innerHTML, /Ana Cruz/);

  const membershipRoot = stubRoot();
  await applications.mountWithRecords("membership", membershipRoot, records);
  assert.match(membershipRoot.innerHTML, /Saved membership records|No membership record saved yet/);

  /* a deployment with the route switched off still draws the prototype */
  const offRoot = stubRoot();
  const off = await applications.mountWithRecords("exam", offRoot, {
    applications() { const error = new Error("switched off"); error.status = 501; return Promise.reject(error); }
  });
  assert.equal(off.state, "off");
  assert.match(offRoot.innerHTML, /records API is switched off/);
  assert.match(offRoot.innerHTML, /Exam roster/);

  applications.setRecordApi(null);
});

test("a roster row is turned into the payload the records API accepts", () => {
  const examRow = {
    email: "ana@example.invalid", program: "NCB", batch: "NCB BATCH 99",
    firstName: "Ana", middleName: "B", lastName: "Cruz",
    eligibility: "National Certified Bookkeeper", examDate: "2027-02-15",
    homeAddress: "Home", dateOfBirth: "1998-04-18", school: "College",
    schoolAddress: "School", course: "Course", yearGraduated: "2020",
    contact: "0900", shippingAddress: "Shipping", gender: "Female", civilStatus: "Single",
    status: "No application", rowError: undefined
  };
  const exam = applications.applicationPayload("exam", examRow);
  assert.equal(exam.email, "ana@example.invalid");
  assert.equal(exam.examDate, "2027-02-15");
  assert.equal(exam.eligibility, "National Certified Bookkeeper");
  assert.equal(exam.status, undefined, "the workflow owns the status");
  assert.equal(exam.rowError, undefined, "a browser-only field never reaches the server");

  const membership = applications.applicationPayload("membership", {
    email: "passer@example.invalid", program: "CFMA", batch: "CFMA BATCH 42",
    firstName: "P", lastName: "Q", certificateNumber: "CFMA-001", homeAddress: "not sent"
  });
  assert.equal(membership.certificateNumber, "CFMA-001");
  assert.equal(membership.homeAddress, undefined, "membership sends no profile fields");
  assert.equal(applications.applicationPayload("exam", null), null);
});

test("saving and moving a record report the server answer, including a duplicate", async () => {
  const sent = [];
  const client = {
    applications: () => Promise.resolve({ ok: true, applications: [] }),
    createApplication(payload) {
      sent.push({ kind: "create", payload });
      if (payload.email === "dupe@example.invalid") {
        const error = new Error("An application for this student, program and batch already exists");
        error.status = 409;
        return Promise.reject(error);
      }
      return Promise.resolve({ ok: true, application: { id: "app_1", ...payload, status: "submitted" } });
    },
    setApplicationStatus(id, status, options) {
      sent.push({ kind: "patch", id, status, options });
      if (status === "approved" && id === "app_locked") {
        const error = new Error("A approved application cannot become approved");
        error.status = 400;
        return Promise.reject(error);
      }
      return Promise.resolve({ ok: true, application: { id, status } });
    }
  };

  applications.setRecordApi(client);
  const payload = applications.applicationPayload("exam", { email: "ana@example.invalid", program: "NCB", batch: "NCB BATCH 99", firstName: "Ana", lastName: "Cruz" });

  const saved = await applications.saveApplication("exam", payload);
  assert.equal(saved.ok, true);
  assert.equal(sent[0].payload.type, "exam");

  const duplicate = await applications.saveApplication("exam", { ...payload, email: "dupe@example.invalid" });
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.status, 409);
  assert.match(duplicate.error, /already exists/);

  const moved = await applications.changeApplicationStatus("app_1", "needs_correction", "Middle name missing");
  assert.equal(moved.ok, true);
  assert.deepEqual(sent.at(-1), { kind: "patch", id: "app_1", status: "needs_correction", options: { note: "Middle name missing" } });

  const refused = await applications.changeApplicationStatus("app_locked", "approved");
  assert.equal(refused.ok, false);
  assert.match(refused.error, /cannot become/);

  /* switched off: no request is even attempted */
  applications.setRecordApi(null);
  const off = await applications.saveApplication("exam", payload);
  assert.equal(off.ok, false);
  assert.match(off.error, /switched off/);
  assert.equal((await applications.changeApplicationStatus("app_1", "approved")).ok, false);
});

test("the saved record sheet shows the whole history", () => {
  const sheet = applications.historySheet({
    id: "app_7", type: "membership", status: "needs_correction", email: "p@example.invalid",
    firstName: "Ana", lastName: "Cruz", program: "CFMA", batch: "CFMA BATCH 42",
    result: "PASSED", certificateNumber: "CFMA-001", note: "Middle name is missing",
    history: [
      { at: "2026-12-20T09:00:00.000Z", from: "submitted", to: "needs_correction", note: "Middle name is missing", by: "staff@acti.ph" }
    ]
  });
  assert.match(sheet, /MEMBERSHIP APPLICATION/);
  assert.match(sheet, /app_7/);
  assert.match(sheet, /needs correction/);
  assert.match(sheet, /Middle name is missing/);
  assert.match(sheet, /staff@acti\.ph/);
  assert.match(sheet, /PASSED/);

  const empty = applications.historySheet({ id: "app_8", type: "exam", status: "submitted", firstName: "Ben", lastName: "Reyes" });
  assert.match(empty, /No change yet/);
});

test("the actions only appear when the records API is reachable", async () => {
  function stubRoot() {
    return { innerHTML: "", querySelector() { return null; }, querySelectorAll() { return []; } };
  }
  const rows = [{
    id: "app_5", type: "exam", email: "ana@example.invalid", program: "NCB", batch: "NCB BATCH 99",
    firstName: "Ana", lastName: "Cruz", status: "submitted"
  }];
  const client = { applications: type => Promise.resolve({ ok: true, type, applications: type === "exam" ? rows : [] }) };

  const onRoot = stubRoot();
  await applications.mountWithRecords("exam", onRoot, client);
  assert.match(onRoot.innerHTML, /data-action="saved-status" data-id="app_5" data-next="needs_correction"/);
  assert.match(onRoot.innerHTML, /data-next="approved"/);
  assert.match(onRoot.innerHTML, /data-action="saved-history" data-id="app_5"/);
  assert.match(onRoot.innerHTML, /data-action="save-application"/, "the roster can save a row too");

  const offRoot = stubRoot();
  await applications.mountWithRecords("exam", offRoot, {
    applications() { const error = new Error("switched off"); error.status = 501; return Promise.reject(error); }
  });
  assert.doesNotMatch(offRoot.innerHTML, /data-action="saved-status"/);
  assert.match(offRoot.innerHTML, /API off/);

  applications.setRecordApi(null);
});

test("a correction is asked and decided through the records API", async () => {
  const calls = [];
  const client = {
    applications: type => Promise.resolve({ ok: true, type, applications: [] }),
    askApplicationCorrection(id, values) {
      calls.push({ kind: "ask", id, values });
      if (values.lastName === "DUP") { const e = new Error("A correction is already waiting for a decision"); e.status = 409; return Promise.reject(e); }
      return Promise.resolve({ ok: true, application: { id, nameCorrection: { ...values, status: "pending" } } });
    },
    decideApplicationCorrection(id, decision, note) {
      calls.push({ kind: "decide", id, decision, note });
      return Promise.resolve({ ok: true, application: { id, nameCorrection: { status: decision === "approve" ? "approved" : "rejected" } } });
    }
  };
  applications.setRecordApi(client);

  const asked = await applications.askCorrectionRecord("app_1", { firstName: "A", lastName: "B", reason: "typo" });
  assert.equal(asked.ok, true);
  assert.deepEqual(calls.at(-1), { kind: "ask", id: "app_1", values: { firstName: "A", lastName: "B", reason: "typo" } });

  const duplicate = await applications.askCorrectionRecord("app_1", { firstName: "A", lastName: "DUP" });
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.status, 409);

  const decided = await applications.decideCorrectionRecord("app_1", "approve", "checked the ID");
  assert.equal(decided.ok, true);
  assert.deepEqual(calls.at(-1), { kind: "decide", id: "app_1", decision: "approve", note: "checked the ID" });

  applications.setRecordApi(null);
  const off = await applications.askCorrectionRecord("app_1", { firstName: "A", lastName: "B" });
  assert.equal(off.ok, false);
  assert.match(off.error, /switched off/);
});

test("a saved membership record shows the correction waiting and the staff decision", async () => {
  function stubRoot() {
    return { innerHTML: "", querySelector() { return null; }, querySelectorAll() { return []; } };
  }
  const pending = {
    id: "app_m1", type: "membership", email: "actinst.admin@gmail.com", program: "CFMA",
    batch: "CFMA BATCH 42", firstName: "ACTI", lastName: "ADMIN DEMO", status: "invite_ready",
    nameCorrection: { firstName: "ACTI", middleName: "", lastName: "ADMIN DEMOS", reason: "extra letter", status: "pending" }
  };
  const root = stubRoot();
  await applications.mountWithRecords("membership", root, {
    applications: type => Promise.resolve({ ok: true, type, applications: type === "membership" ? [pending] : [] })
  });
  assert.match(root.innerHTML, /Name correction<\/th>/);
  assert.match(root.innerHTML, /PENDING/);
  assert.match(root.innerHTML, /data-action="saved-correction" data-id="app_m1" data-decision="approve"/);
  assert.match(root.innerHTML, /data-decision="reject"/);
  assert.match(root.innerHTML, /ADMIN DEMOS/);

  /* after the decision the badge changes and the buttons are gone */
  const decided = stubRoot();
  await applications.mountWithRecords("membership", decided, {
    applications: type => Promise.resolve({ ok: true, type, applications: type === "membership" ? [{ ...pending, lastName: "ADMIN DEMOS", nameCorrection: { ...pending.nameCorrection, status: "approved" } }] : [] })
  });
  assert.match(decided.innerHTML, /APPROVED/);
  assert.doesNotMatch(decided.innerHTML, /data-action="saved-correction"/);

  applications.setRecordApi(null);
});

test("the student preview writes the correction to the saved record when the API is on", async () => {
  function stubRoot() {
    const handlers = [];
    const values = { firstName: "ACTI", middleName: "", lastName: "ADMIN DEMOS", reason: "extra letter" };
    const buttons = { "[data-view]": ["admin", "student"], "[data-tab]": ["passers", "membershipApps", "membershipPdf"] };
    const actions = ["propose-correction", "correction-approve", "correction-reject"];
    return {
      innerHTML: "",
      querySelector() { return null; },
      querySelectorAll(selector) {
        if (buttons[selector]) {
          const attribute = selector === "[data-view]" ? "data-view" : "data-tab";
          return buttons[selector].map(view => ({
            getAttribute(name) { return name === attribute ? view : null; },
            addEventListener(event, callback) { if (event === "click") handlers.push({ kind: view, callback }); }
          }));
        }
        if (selector === "[data-correction]") return Object.keys(values).map(key => ({ getAttribute: () => key, value: values[key] }));
        if (selector === "[data-action]") {
          return actions.map(action => ({
            getAttribute(name) { return name === "data-action" ? action : name === "data-email" ? "actinst.admin@gmail.com" : null; },
            addEventListener(event, callback) { if (event === "click") handlers.push({ kind: action, callback }); }
          }));
        }
        return [];
      },
      click(kind) { handlers.findLast(item => item.kind === kind).callback(); }
    };
  }

  applications.setDemoEmail("actinst.admin@gmail.com");
  const written = [];
  const client = {
    applications: type => Promise.resolve({
      ok: true, type,
      applications: type === "membership"
        ? [{ id: "app_m1", type: "membership", email: "actinst.admin@gmail.com", program: "CFMA", batch: "CFMA BATCH 42", firstName: "ACTI", lastName: "ADMIN DEMO", status: "invite_ready" }]
        : []
    }),
    askApplicationCorrection(id, values) { written.push({ id, values }); return Promise.resolve({ ok: true, application: { id } }); }
  };

  const root = stubRoot();
  await applications.mountWithRecords("membership", root, client);
  root.click("student");
  root.click("propose-correction");

  assert.equal(written.length, 1, "the request reached the API");
  assert.equal(written[0].id, "app_m1");
  assert.equal(written[0].values.lastName, "ADMIN DEMOS");
  assert.equal(written[0].values.reason, "extra letter");

  applications.setRecordApi(null);
  applications.setDemoEmail("actinst.admin@gmail.com");
});

test("a saved record becomes a real PDF file, and its name says which record it is", () => {
  const bytes = applications.buildApplicationPdf({
    id: "app_11", type: "exam", status: "submitted", email: "ana@example.invalid",
    program: "NCB", batch: "NCB BATCH 99", firstName: "Ana", middleName: "B", lastName: "Cruz",
    eligibility: "National Certified Bookkeeper", examDate: "2027-02-15",
    homeAddress: "12 Sample St", school: "Sample College", course: "BSA", yearGraduated: "2020",
    contact: "09000000000",
    history: [{ at: "2026-12-20T09:00:00.000Z", from: "submitted", to: "needs_correction", note: "middle name", by: "staff@acti.ph" }]
  });
  assert.ok(bytes instanceof Uint8Array);
  const text = Buffer.from(bytes).toString("latin1");
  assert.equal(text.slice(0, 8), "%PDF-1.4");
  assert.match(text, /EXAM APPLICATION/);
  assert.match(text, /Ana B Cruz/);
  assert.match(text, /ana@example\.invalid/);
  assert.match(text, /15 February 2027/);
  assert.match(text, /middle name/);
  assert.match(text, /not an official ACTI form/);
  assert.ok(bytes.length > 1500 && bytes.length < 60000, `a page-sized file (${bytes.length} bytes)`);

  const membership = Buffer.from(applications.buildApplicationPdf({
    id: "app_12", type: "membership", status: "invite_ready", email: "p@example.invalid",
    program: "CFMA", batch: "CFMA BATCH 42", firstName: "P", lastName: "Q",
    result: "PASSED", certificateNumber: "CFMA-001",
    nameCorrection: { firstName: "P", lastName: "Q", reason: "extra letter", status: "approved" }
  })).toString("latin1");
  assert.match(membership, /MEMBERSHIP APPLICATION/);
  assert.match(membership, /CFMA-001/);
  assert.match(membership, /Name correction/);
  assert.match(membership, /APPROVED/);
  assert.match(membership, /Saved and not moved yet\./);

  assert.equal(applications.pdfFileName({ type: "exam", id: "app_11" }), "ACTI-EXAM-app_11.pdf");
  assert.equal(applications.pdfFileName({ type: "membership", id: "app/../12" }), "ACTI-MEMBERSHIP-app12.pdf");
  assert.equal(applications.pdfFileName(null), "ACTI-APPLICATION-record.pdf");

  /* the download helper returns the bytes when there is no browser */
  assert.deepEqual(applications.downloadApplicationPdf({ id: "app_13", type: "exam", firstName: "A", lastName: "B" }), applications.buildApplicationPdf({ id: "app_13", type: "exam", firstName: "A", lastName: "B" }));
});

test("the saved table offers the PDF of each record", async () => {
  function stubRoot() {
    return { innerHTML: "", querySelector() { return null; }, querySelectorAll() { return []; } };
  }
  const root = stubRoot();
  await applications.mountWithRecords("exam", root, {
    applications: type => Promise.resolve({
      ok: true, type,
      applications: type === "exam" ? [{ id: "app_21", type: "exam", email: "a@example.invalid", program: "NCB", batch: "NCB BATCH 99", firstName: "A", lastName: "B", status: "submitted" }] : []
    })
  });
  assert.match(root.innerHTML, /data-action="saved-pdf" data-id="app_21"/);
  applications.setRecordApi(null);
});

test("the PDF of a record is encoded and stored, and the link lands on the record", async () => {
  assert.equal(applications.pdfBase64(new Uint8Array([37, 80, 68, 70, 45])), "JVBERi0=");
  const big = new Uint8Array(70000).fill(65);
  assert.equal(Buffer.from(applications.pdfBase64(big), "base64").length, 70000, "a big file survives the chunking");

  const calls = [];
  const record = {
    id: "app_31", type: "exam", email: "ana@example.invalid", program: "NCB",
    batch: "NCB BATCH 99", firstName: "Ana", lastName: "Cruz", status: "submitted", history: []
  };
  const client = {
    application: () => Promise.resolve({ ok: true, application: record }),
    uploadApplicationPdf(id, pdf, filename) {
      calls.push({ id, pdf, filename });
      return Promise.resolve({ ok: true, pdf: { id: "drive_9", url: "https://drive.google.com/file/d/drive_9/view", name: filename } });
    }
  };
  applications.setRecordApi(client);

  const stored = await applications.storeRecordPdf("app_31");
  assert.equal(stored.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].filename, "ACTI-EXAM-app_31.pdf");
  assert.equal(Buffer.from(calls[0].pdf, "base64").slice(0, 8).toString("latin1"), "%PDF-1.4");

  /* storage not configured: the server's message is shown, nothing else happens */
  applications.setRecordApi({
    application: () => Promise.resolve({ ok: true, application: record }),
    uploadApplicationPdf() {
      const error = new Error("File storage is not configured for application records");
      error.status = 503;
      return Promise.reject(error);
    }
  });
  const unconfigured = await applications.storeRecordPdf("app_31");
  assert.equal(unconfigured.ok, false);
  assert.match(unconfigured.error, /not configured/);

  /* switched off entirely */
  applications.setRecordApi(null);
  assert.equal((await applications.storeRecordPdf("app_31")).ok, false);

  /* the row shows the link when a file is stored, and the button when not */
  function stubRoot() {
    return { innerHTML: "", querySelector() { return null; }, querySelectorAll() { return []; } };
  }
  const withFile = stubRoot();
  await applications.mountWithRecords("exam", withFile, {
    applications: type => Promise.resolve({ ok: true, type, applications: type === "exam" ? [{ ...record, pdf: { url: "https://drive.google.com/file/d/drive_9/view" } }] : [] })
  });
  assert.match(withFile.innerHTML, /href="https:\/\/drive\.google\.com\/file\/d\/drive_9\/view"/);
  assert.match(withFile.innerHTML, /Saved PDF/);
  assert.doesNotMatch(withFile.innerHTML, /data-action="saved-pdf-store"/);

  const withoutFile = stubRoot();
  await applications.mountWithRecords("exam", withoutFile, {
    applications: type => Promise.resolve({ ok: true, type, applications: type === "exam" ? [record] : [] })
  });
  assert.match(withoutFile.innerHTML, /data-action="saved-pdf-store" data-id="app_31"/);
  assert.doesNotMatch(withoutFile.innerHTML, /Saved PDF/);

  applications.setRecordApi(null);
});

test("the student panel signs in, asks for a correction and signs out", async () => {
  const bag = new Map();
  globalThis.sessionStorage = {
    getItem: key => (bag.has(key) ? bag.get(key) : null),
    setItem: (key, value) => bag.set(key, String(value)),
    removeItem: key => bag.delete(key)
  };

  const record = {
    id: "app_41", type: "exam", email: "ana@example.invalid", program: "NCB", batch: "NCB BATCH 99",
    firstName: "Ana", middleName: "B", lastName: "Cruz", status: "submitted", history: []
  };
  const calls = [];
  const client = {
    applications: type => Promise.resolve({ ok: true, type, applications: type === "exam" ? [record] : [] }),
    studentSignIn(email, code) {
      calls.push({ what: "signin", email, code });
      return Promise.resolve({ ok: true, email, token: "tok_1", expiresAt: "2030-01-01T00:00:00.000Z", applications: [record] });
    },
    studentApplications(token) {
      calls.push({ what: "me", token });
      return Promise.resolve({ ok: true, applications: [{ ...record, nameCorrection: { firstName: "Ana", middleName: "Bee", lastName: "Cruz", status: "pending" } }] });
    },
    studentAskCorrection(token, id, nameCorrection) {
      calls.push({ what: "ask", token, id, nameCorrection });
      return Promise.resolve({ ok: true, application: record });
    }
  };
  applications.setRecordApi(client);

  /* the panel before anyone signs in */
  assert.equal(applications.studentAuthPanel("exam").includes("PROTOTYPE AUTH"), true);
  assert.match(applications.studentAuthPanel("exam"), /studentSignInCode/);

  const nodes = new Map();
  const root = {
    innerHTML: "",
    querySelector(selector) { return nodes.get(selector) || null; },
    querySelectorAll() { return []; }
  };
  nodes.set("#studentAuthMessage", { innerHTML: "" });
  nodes.set("#studentSignInEmail", { value: "ana@example.invalid" });
  nodes.set("#studentSignInCode", { value: "abcd-efgh" });

  try {
    assert.equal(await applications.handleStudentAction("exam", "student-signin", {}, root), true);
    assert.deepEqual(calls[0], { what: "signin", email: "ana@example.invalid", code: "abcd-efgh" });
    assert.equal(applications.readStudentSession().token, "tok_1");
    assert.match(applications.studentAuthPanel("exam"), /SIGNED IN/);
    assert.match(applications.studentAuthPanel("exam"), /app_41/);

    /* the correction a student sends */
    nodes.set('[data-student-first="app_41"]', { value: "Ana" });
    nodes.set('[data-student-middle="app_41"]', { value: "Bee" });
    nodes.set('[data-student-last="app_41"]', { value: "Cruz" });
    nodes.set('[data-student-reason="app_41"]', { value: "middle name spelled out" });
    const button = { getAttribute: name => (name === "data-id" ? "app_41" : null) };
    assert.equal(await applications.handleStudentAction("exam", "student-ask", button, root), true);
    const ask = calls.find(c => c.what === "ask");
    assert.deepEqual(ask.nameCorrection, { firstName: "Ana", middleName: "Bee", lastName: "Cruz", reason: "middle name spelled out" });
    assert.equal(ask.token, "tok_1");
    assert.match(applications.studentAuthPanel("exam"), /PENDING/);

    /* a wrong code is shown, not swallowed */
    applications.writeStudentSession(null);
    nodes.set("#studentSignInCode", { value: "ZZZZ-ZZZZ" });
    applications.setRecordApi({
      studentSignIn() {
        const error = new Error("That e-mail and code do not match a saved application");
        error.status = 401;
        return Promise.reject(error);
      }
    });
    await applications.handleStudentAction("exam", "student-signin", {}, root);
    assert.match(nodes.get("#studentAuthMessage").innerHTML, /do not match/);
    assert.equal(applications.readStudentSession(), null);

    /* sign out ends the session */
    applications.setRecordApi(client);
    applications.writeStudentSession({ token: "tok_1", email: "ana@example.invalid", expiresAt: "2030-01-01T00:00:00.000Z", applications: [record] });
    assert.equal(await applications.handleStudentAction("exam", "student-signout", {}, root), true);
    assert.equal(applications.readStudentSession(), null);
    assert.equal(bag.size, 0);
  } finally {
    applications.writeStudentSession(null);
    applications.setRecordApi(null);
    delete globalThis.sessionStorage;
  }
});

test("the claim code comes back once, on the answer that created the record", async () => {
  applications.setRecordApi({ createApplication: () => Promise.resolve({ ok: true, application: { id: "app_51" }, claimCode: "ABCD-EFGH" }) });
  const saved = await applications.saveApplication("exam", { email: "a@example.invalid" });
  assert.equal(saved.ok, true);
  assert.equal(saved.claimCode, "ABCD-EFGH");

  applications.setRecordApi({ createApplication: () => Promise.resolve({ ok: true, application: { id: "app_52" } }) });
  assert.equal((await applications.saveApplication("exam", {})).claimCode, "");
  applications.setRecordApi(null);
});

test("the staff lists can be searched and filtered by status", () => {
  const rows = applications.mapExamRoster([
    applications.EXAM_HEADERS,
    ["one@example.invalid", "NCB", "Ana", "", "Reyes", "NCB", "Home", "1998-04-18", "Not specified", "Not specified", "College", "School", "Course", "2020", "09000000001", "Shipping", "NCB BATCH 99", "2027-02-15"],
    ["two@example.invalid", "CFMA", "Ben", "", "Cruz", "CMA", "Home", "1998-04-18", "Not specified", "Not specified", "College", "School", "Course", "2020", "09000000002", "Shipping", "CFMA BATCH 42", "2027-02-15"]
  ].map(row => row.slice()));

  /* The pure part: what a search looks at, and what the status list offers. */
  assert.deepEqual(applications.filterRows(rows, "", "").length, 2);
  assert.deepEqual(applications.filterRows(rows, "ana", "").map(r => r.email), ["one@example.invalid"]);
  assert.deepEqual(applications.filterRows(rows, "2027", "").length, 2);      // a batch or a date is searchable
  assert.deepEqual(applications.filterRows(rows, "  CFMA ", "").length, 1);   // trimmed, case-insensitive
  assert.deepEqual(applications.filterRows(rows, "", "nobody"), []);
  /* An imported row that has no application yet is shown as "Eligible", so that
     is what the status filter has to offer and match. */
  assert.deepEqual(applications.filterRows(rows, "", "Eligible").length, 2);
  assert.deepEqual(applications.statusOptions(rows), ["Eligible"]);

  /* The same filter drives the two exam panels, so one search never has to be typed twice. */
  applications.setListFilter("exam", { q: "", status: "" });
  assert.deepEqual(applications.listFilter.exam, { q: "", status: "" });

  /* A previous test may have left either page in Student view, so each stub can
     switch back to the admin dashboard the way the real buttons do. */
  function staffRoot() {
    const listeners = [];
    return {
      innerHTML: "",
      querySelector: () => null,
      querySelectorAll(selector) {
        if (selector !== "[data-view]") return [];
        return [{
          addEventListener(event, callback) { if (event === "click") listeners.push(callback); },
          getAttribute: () => "admin"
        }];
      },
      showAdmin() { listeners.at(-1)(); }
    };
  }

  /* The roster on screen may be the imported one or the demo one, so these
     checks read the count off the bar instead of assuming a length. */
  applications.setListFilter("exam", { q: "", status: "" });
  const root = staffRoot();
  applications.renderExam(root);
  root.showAdmin();
  assert.match(root.innerHTML, /data-filter-q="exam"/);
  assert.match(root.innerHTML, /data-filter-status="exam"/);
  const count = /data-filter-count="exam">(\d+) of (\d+)/.exec(root.innerHTML);
  assert.ok(count, "the filter bar shows how many rows are shown");
  assert.ok(Number(count[2]) >= 1);
  assert.equal(count[1], count[2], "nothing is filtered out to begin with");

  applications.setListFilter("exam", { q: "no-such-student-anywhere" });
  applications.renderExam(root);
  assert.match(root.innerHTML, /0 of \d+/);
  assert.match(root.innerHTML, /No row matches this search/);
  assert.match(root.innerHTML, /data-action="filter-clear"/);

  applications.setListFilter("exam", { q: "" });
  applications.renderExam(root);
  assert.doesNotMatch(root.innerHTML, /No row matches this search/);

  /* Membership keeps its own filter, so an exam search never hides a passer. */
  applications.setListFilter("exam", { q: "ncb" });
  const membershipRoot = staffRoot();
  applications.renderMembership(membershipRoot);
  membershipRoot.showAdmin();
  assert.match(membershipRoot.innerHTML, /data-filter-q="membership"/);
  assert.match(membershipRoot.innerHTML, /actinst\.admin@gmail\.com/);
  assert.equal(applications.listFilter.membership.q, "");

  applications.setListFilter("exam", { q: "", status: "" });
  applications.setListFilter("membership", { q: "", status: "" });
});

test("a whole imported batch is saved in one click, but only where students can sign in", async () => {
  const rows = applications.mapExamRoster([
    applications.EXAM_HEADERS,
    ["one@example.invalid", "CFMA", "One", "A", "Student", "CMA", "Address", "", "", "", "College", "Campus", "Course", "2020", "0900", "Ship", "CFMA BATCH 42", "2027-02-15"],
    ["two@example.invalid", "CFMA", "Two", "B", "Student", "CMA", "Address", "", "", "", "College", "Campus", "Course", "2020", "0901", "Ship", "CFMA BATCH 42", "2027-02-15"],
    ["three@example.invalid", "CFMA", "Three", "C", "Student", "CMA", "Address", "", "", "", "College", "Campus", "Course", "2020", "0902", "Ship", "CFMA BATCH 42", "2027-02-15"]
  ]);

  /* no Google sign-in: a bulk save would leave the students with no way in */
  const created = [];
  applications.setRecordApi({
    applicationSignIn: () => Promise.resolve({ googleSignIn: false, claimCode: true }),
    createApplication: payload => { created.push(payload); return Promise.resolve({ application: payload }); }
  });
  const refused = await applications.bulkSaveApplications("exam", rows);
  assert.equal(refused.ok, false);
  assert.match(refused.error, /Google sign-in is off/);
  assert.equal(created.length, 0, "nothing is written when the students could not sign in");

  /* with Google sign-in: every clean row is sent, a duplicate is skipped */
  applications.setRecordApi({
    applicationSignIn: () => Promise.resolve({ googleSignIn: true }),
    createApplication(payload) {
      if (payload.email === "two@example.invalid") {
        const error = new Error("An application for this student, program and batch already exists");
        error.status = 409;
        return Promise.reject(error);
      }
      if (payload.email === "three@example.invalid") {
        const error = new Error("The records API is switched off in this deployment (EXAM_MEMBERSHIP_API).");
        error.status = 501;
        return Promise.reject(error);
      }
      created.push(payload);
      return Promise.resolve({ application: payload });
    }
  });
  const run = await applications.bulkSaveApplications("exam", rows);
  assert.equal(run.ok, false, "a failure is reported, not swallowed");
  assert.deepEqual(run.saved, ["one@example.invalid"]);
  assert.deepEqual(run.skipped, ["two@example.invalid"]);
  assert.deepEqual(run.failed.map(row => row.email), ["three@example.invalid"]);
  assert.match(run.failed[0].error, /switched off/);
  assert.equal(created[0].program, "CFMA");
  assert.equal(created[0].batch, "CFMA BATCH 42");

  /* a row the import flagged is never sent */
  const flagged = [{ ...rows[0], email: "flagged@example.invalid", rowError: "Missing eligibility" }];
  const skippedRun = await applications.bulkSaveApplications("exam", flagged);
  assert.equal(skippedRun.ok, true);
  assert.deepEqual(skippedRun.saved, []);

  /* and the roster offers the button, with the count, when the API is readable */
  applications.setRecordApi({ applications: type => Promise.resolve({ ok: true, type, count: 0, total: 0, applications: [] }) });
  applications.setExamRoster(rows);
  await applications.refreshSaved(true);
  const root = { innerHTML: "", querySelector() { return null; }, querySelectorAll() { return []; } };
  applications.renderExam(root);
  assert.match(root.innerHTML, /data-action="save-all" data-type="exam"/);
  assert.match(root.innerHTML, /Save all 3 roster row\(s\)/);
  assert.match(root.innerHTML, /Students sign in with Google, so no claim code is printed here/);

  applications.setRecordApi(null);
  applications.setExamRoster([]);
  await applications.refreshSaved(true);
});

test("the saved list says when it is only showing part of the records", async () => {
  const many = Array.from({ length: 200 }, (_, i) => ({
    id: "app_" + i, type: "exam", email: `s${i}@example.invalid`, program: "CFMA", batch: "CFMA BATCH 42",
    firstName: "Student", lastName: String(i), status: "submitted"
  }));
  applications.setRecordApi({
    applications: type => Promise.resolve({ ok: true, type, count: type === "exam" ? 200 : 0, total: type === "exam" ? 312 : 0, limit: 200, applications: type === "exam" ? many : [] })
  });
  await applications.refreshSaved(true);
  assert.deepEqual(applications.savedState().totals, { exam: 312, membership: 0 });
  const root = { innerHTML: "", querySelector() { return null; }, querySelectorAll() { return []; } };
  applications.renderExam(root);
  assert.match(root.innerHTML, /200 SAVED OF 312/);
  assert.match(root.innerHTML, /Showing 200 of 312/);
  applications.setRecordApi(null);
  await applications.refreshSaved(true);
});

test("a membership record without a Phase 2 batch is flagged in the staff list", async () => {
  function stubRoot() {
    return { innerHTML: "", querySelector() { return null; }, querySelectorAll() { return []; } };
  }
  const rows = [
    {
      id: "app_m1", type: "membership", email: "loose@example.invalid", program: "CFMA", batch: "CFMA BATCH 42",
      firstName: "Ana", lastName: "Cruz", status: "submitted", result: "PASSED",
      resultSource: { source: "unverified", note: "No saved Phase 2 batch covers this program and batch yet" }
    },
    {
      id: "app_m2", type: "membership", email: "checked@example.invalid", program: "CFMA", batch: "CFMA BATCH 42",
      firstName: "Ben", lastName: "Reyes", status: "invite_ready", result: "PASSED",
      resultSource: { source: "phase2", batch: "batch_1", line: 12 }
    }
  ];
  const root = stubRoot();
  await applications.mountWithRecords("membership", root, { applications: () => Promise.resolve({ ok: true, type: "membership", applications: rows }) });

  assert.match(root.innerHTML, /result unverified/);
  assert.match(root.innerHTML, /No saved Phase 2 batch covers this program and batch yet/);
  /* one chip per record: the confirmed row is not flagged */
  assert.equal((root.innerHTML.match(/appx-doc missing" title=/g) || []).length, 1);

  applications.setRecordApi(null);
});

test("the printed sheet says where a membership result came from", () => {
  const loose = applications.historySheet({
    id: "app_m3", type: "membership", status: "submitted", result: "PASSED",
    firstName: "Ana", lastName: "Cruz", resultSource: { source: "unverified" }
  });
  assert.match(loose, /PASSED · result unverified/);

  const confirmed = applications.historySheet({
    id: "app_m4", type: "membership", status: "invite_ready", result: "PASSED",
    firstName: "Ben", lastName: "Reyes", resultSource: { source: "phase2", batch: "batch_1", line: 3 }
  });
  assert.match(confirmed, /PASSED · phase 2 batch/);
});

test("the record sheet carries the seal, the sections and the staff decision", () => {
  const sheet = applications.historySheet({
    id: "app_9", type: "exam", status: "submitted", email: "ana@example.invalid",
    firstName: "Ana", middleName: "B", lastName: "Cruz",
    program: "NCB", batch: "NCB BATCH 99", school: "Sample College", course: "Accountancy",
    schoolAddress: "Sample Campus", yearGraduated: "2019", examDate: "2027-02-15"
  });
  assert.match(sheet, /assets\/acti-logo\.png/, "the seal sits at the top, like the sign-in page");
  assert.match(sheet, /EXAM APPLICATION/);
  assert.match(sheet, /Applicant/);
  assert.match(sheet, /Educational background/);
  assert.match(sheet, /Examination/);
  assert.match(sheet, /Sample College/);
  assert.match(sheet, /Accountancy/);

  /* the office decides from the sheet itself */
  assert.match(sheet, /data-sheet-next="approved"/);
  assert.match(sheet, /data-sheet-next="rejected"/);
  assert.match(sheet, /data-sheet-next="needs_correction"/);
  assert.match(sheet, />Approve</);
  assert.match(sheet, />Reject</);
  assert.match(sheet, /Request corrections/);
  assert.match(sheet, /data-sheet-note/, "a rejection needs a note");
});

test("a final record cannot be decided again from the sheet", () => {
  const approved = applications.historySheet({ id: "app_10", type: "membership", status: "approved", firstName: "Ben", lastName: "Reyes" });
  assert.doesNotMatch(approved, /data-sheet-next/);
  assert.match(approved, /cannot move again/);
});

test("the institute strip on Membership is the server's own table", () => {
  const path = require("node:path");
  const fs = require("node:fs");
  const awarding = require(path.join(__dirname, "..", "api/_awarding.js"));
  function stubRoot() {
    return { innerHTML: "", querySelector() { return null; }, querySelectorAll() { return []; } };
  }
  const root = stubRoot();
  applications.renderMembership(root);
  const server = awarding.list();
  assert.equal((root.innerHTML.match(/class="appx-institutes-item"/g) || []).length, server.length, "one entry per institute");
  for (const inst of server) {
    assert.ok(root.innerHTML.includes(`src="/${inst.seal}"`), `${inst.seal} is drawn`);
    assert.ok(root.innerHTML.includes(`<b>${inst.key}</b>`), `${inst.key} is named`);
    assert.ok(fs.existsSync(path.join(__dirname, "..", inst.seal)), `${inst.seal} exists`);
  }
  assert.match(root.innerHTML, /Awarding institutes/);
  assert.match(root.innerHTML, /assets\/acti-logo\.png/, "the hero carries the ACTI seal");
});

test("the saved records are counted by status above the table", async () => {
  function stubRoot() {
    return { innerHTML: "", querySelector() { return null; }, querySelectorAll() { return []; } };
  }
  const rows = [
    { id: "m1", type: "membership", email: "a@example.invalid", program: "CJB", batch: "B1", firstName: "A", lastName: "A", status: "invite_ready" },
    { id: "m2", type: "membership", email: "b@example.invalid", program: "CJB", batch: "B1", firstName: "B", lastName: "B", status: "submitted" },
    { id: "m3", type: "membership", email: "c@example.invalid", program: "CJB", batch: "B1", firstName: "C", lastName: "C", status: "approved" }
  ];
  const root = stubRoot();
  await applications.mountWithRecords("membership", root, { applications: () => Promise.resolve({ ok: true, type: "membership", applications: rows }) });
  assert.match(root.innerHTML, /appx-status-cards/);
  assert.match(root.innerHTML, /<span>Invite ready<\/span><b>1<\/b>/);
  assert.match(root.innerHTML, /<span>Submitted<\/span><b>1<\/b>/);
  assert.match(root.innerHTML, /<span>Approved · print &amp; ship<\/span><b>1<\/b>/);
  assert.match(root.innerHTML, /<span>Shipped<\/span><b>0<\/b>/);
  assert.match(root.innerHTML, /<span>Tracking emailed<\/span><b>0<\/b>/);
  assert.match(root.innerHTML, /<span>All saved<\/span><b>3<\/b>/);
  applications.setRecordApi(null);
});

test("the J&T export is read by its own headings, and a parcel finds its member by name", () => {
  const rows = [
    ["Barcode", "Tracking No", "Sender", "Recipient Name", "Recipient Phone", "Recipient Address"],
    ["JT-0001", "JT0012345678", "ACTI", "CRUZ, ANA MARIA", "09170000000", "Dagupan City, Pangasinan"],
    ["JT-0002", "JT0099999999", "ACTI", "REYES, BEN", "09171111111", "San Carlos City"]
  ];
  const parsed = applications.mapCourierRows(rows);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].trackingNumber, "JT0012345678");
  assert.equal(parsed[0].recipientName, "CRUZ, ANA MARIA");
  assert.equal(parsed[0].recipientPhone, "09170000000");
  assert.match(parsed[0].recipientAddress, /Dagupan/);
  assert.equal(parsed[0].barcode, "JT-0001");

  /* the same export without the tracking column is refused, not half-read */
  assert.throws(() => applications.mapCourierRows([["Sender", "Recipient Name"], ["ACTI", "CRUZ, ANA"]]), /Tracking No/);
  assert.throws(() => applications.mapCourierRows([["Barcode", "Sender"], ["X", "ACTI"]]), /Recipient Name/);
  /* a barcode column alone is enough: J&T prints the number there too */
  const barcodeOnly = applications.mapCourierRows([["Barcode", "Recipient Name"], ["JT77", "CRUZ, ANA"]]);
  assert.equal(barcodeOnly[0].trackingNumber, "JT77");

  /* "CRUZ, ANA MARIA" is "Ana Maria Cruz" in the records, and nobody else */
  assert.equal(applications.nameTokens("CRUZ, ANA MARIA").sort().join(" "), applications.nameTokens("Ana Maria Cruz").sort().join(" "));
  assert.notEqual(applications.nameTokens("CRUZ, ANA").sort().join(" "), applications.nameTokens("Ana Maria Cruz").sort().join(" "));
});

test("the record sheet carries the postage form once the card is approved", () => {
  const base = {
    id: "app_ship", type: "membership", email: "ana@example.invalid", status: "approved",
    firstName: "Ana", middleName: "Maria", lastName: "Cruz", program: "CJB", batch: "CJB BATCH 7",
    certificateNumber: "CJB-7", history: []
  };
  const pending = applications.shippingBlock({ ...base, status: "submitted" });
  assert.equal(pending, "", "a card that is not approved has nothing to post");

  const approved = applications.shippingBlock(base);
  assert.match(approved, /Hand the card to a courier/);
  assert.match(approved, /data-sheet-ship/);
  assert.match(approved, /Mark shipped & e-mail the tracking/, "the button says what happens next");
  assert.doesNotMatch(approved, /data-sheet-mail/, "nothing to send twice");
  for (const courier of ["J&amp;T", "LBC", "Philpost"]) assert.match(approved, new RegExp(`<option value="${courier}"`));

  const shipped = applications.shippingBlock({
    ...base, status: "shipped",
    shipping: { courier: "J&T", trackingNumber: "JT0012345678", shippedAt: "2026-12-21T02:00:00.000Z", emailedAt: "2026-12-21T03:00:00.000Z", emailedBy: "staff@acti.ph" }
  });
  assert.match(shipped, /Postage/);
  assert.match(shipped, /JT0012345678/);
  assert.match(shipped, /2026-12-21/);
  assert.match(shipped, /Save courier details/);
  assert.match(shipped, /E-mailed/);
  assert.doesNotMatch(shipped, /data-sheet-mail/, "an e-mail that went out is not offered again");

  /* shipped but the e-mail failed: the reason is shown and the send is offered */
  const failed = applications.shippingBlock({
    ...base, status: "shipped",
    shipping: { courier: "J&T", trackingNumber: "JT0012345678", shippedAt: "2026-12-21T02:00:00.000Z", emailError: "Gmail is not connected" }
  });
  assert.match(failed, /The e-mail did not go out: Gmail is not connected/);
  assert.match(failed, /data-sheet-mail/);
});

test("the saved-record sheet shows the postage form for a membership and never for an exam", async () => {
  const history = [{ at: "2026-12-20T01:00:00.000Z", from: "submitted", to: "approved", note: "ok", by: "staff@acti.ph" }];
  const membership = applications.historySheet({
    id: "app_1", type: "membership", email: "ana@example.invalid", status: "approved",
    firstName: "Ana", lastName: "Cruz", program: "CJB", batch: "B7", history, consentText: "I agree."
  });
  assert.match(membership, /data-sheet-ship/);
  const exam = applications.historySheet({
    id: "app_2", type: "exam", email: "ana@example.invalid", status: "approved",
    firstName: "Ana", lastName: "Cruz", program: "CJB", batch: "B7", history, consentText: "I agree."
  });
  assert.doesNotMatch(exam, /data-sheet-ship/);
  assert.match(exam, /cannot move again/);
});

test("the bookmarklet's 'Excel' file is an HTML table, and it is read as one", async () => {
  /* This is what a bookmarklet export really is: an HTML table under an .xls
     name, which Excel opens without complaint. */
  const html = `<html><head><meta charset="utf-8"></head><body>
    <h3>J&amp;T parcels · 2026-12-20</h3>
    <table border="1">
      <tr><th>Barcode</th><th>Tracking No</th><th>Sender</th><th>Recipient Name</th><th>Recipient Phone</th><th>Recipient Address</th></tr>
      <tr><td>JT-0001</td><td>JT0012345678</td><td>ACTI</td><td>CRUZ, ANA MARIA</td><td>09170000000</td><td>Dagupan City, Pangasinan</td></tr>
      <tr><td>JT-0002</td><td>JT0099999999</td><td>ACTI</td><td>DELA CRUZ, JUAN</td><td>09171111111</td><td>San Carlos &amp; Bayambang</td></tr>
    </table></body></html>`;
  const file = { name: "jnt-parcels.xls", text: async () => html, arrayBuffer: async () => new TextEncoder().encode(html).buffer };
  const rows = await applications.readTabularFile(file);
  assert.equal(rows.length, 3, "the headings and two parcels; the title outside the table is not a row");

  /* a title row *inside* the table does not confuse the importer either */
  const withBanner = [["J&T parcels · 2026-12-20"], ...rows];
  const parcels = applications.mapCourierRows(withBanner);
  assert.equal(parcels.length, 2);
  assert.equal(parcels[0].trackingNumber, "JT0012345678");
  assert.equal(parcels[0].recipientName, "CRUZ, ANA MARIA");
  assert.equal(parcels[1].recipientAddress, "San Carlos & Bayambang", "the entity is decoded, not printed raw");
});

test("a real binary .xls and a tab-separated export are each handled honestly", async () => {
  const binary = new Uint8Array([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1, 0, 0, 0, 0]);
  await assert.rejects(
    applications.readTabularFile({ name: "old.xls", text: async () => "", arrayBuffer: async () => binary.buffer }),
    /Save As → \.xlsx or \.csv/
  );

  const tsv = "Barcode\tTracking No\tRecipient Name\nJT-9\tJT0009\tCRUZ, ANA";
  const rows = await applications.readTabularFile({ name: "export.tsv", text: async () => tsv, arrayBuffer: async () => new TextEncoder().encode(tsv).buffer });
  assert.deepEqual(rows[0], ["Barcode", "Tracking No", "Recipient Name"]);
  assert.equal(applications.mapCourierRows(rows)[0].trackingNumber, "JT0009");

  /* Excel writes a sep= line above a file it saved as text */
  const sep = "sep=,\nBarcode,Tracking No,Recipient Name\nJT-8,JT0008,CRUZ, ANA";
  assert.equal(applications.parseLooseTable(sep)[0][0], "Barcode");
});

test("the membership page carries the tracking e-mail editor, with its placeholders", async () => {
  function stubRoot() {
    return { innerHTML: "", querySelector() { return null; }, querySelectorAll() { return []; } };
  }
  const on = stubRoot();
  applications.setActiveTab("membership", "membershipApps");
  const template = {
    subject: "Your card is on its way · {{courier}} {{tracking}}",
    body: "Hello {{member}},\n\nYou may track this package here: {{link}}",
    defaults: { subject: "Your ACTI membership card is on its way", body: "Hello {{member}}" },
    placeholders: [{ key: "member", about: "the member's full name" }, { key: "link", about: "the track page" }],
    preview: { subject: "Your card is on its way · J&T JT1", text: "Hello Ana Maria Cruz,\n\nYou may track this package here: https://www.jtexpress.ph/trajectoryQuery?orderNum=JT1", link: "https://www.jtexpress.ph/trajectoryQuery?orderNum=JT1" }
  };
  const client = {
    applications: () => Promise.resolve({ ok: true, applications: [] }),
    trackingTemplate: () => Promise.resolve(template),
    saveTrackingTemplate: () => Promise.resolve(template)
  };
  await applications.mountWithRecords("membership", on, client);
  await applications.loadTrackingTemplate();
  applications.renderMembership(on);
  assert.match(on.innerHTML, /data-tmpl="subject"/);
  assert.match(on.innerHTML, /data-tmpl="body"/);
  assert.match(on.innerHTML, /data-action="tmpl-save"/);
  assert.match(on.innerHTML, /data-action="tmpl-default"/);
  assert.match(on.innerHTML, /\{\{member\}\}/, "the placeholders are named next to the editor");
  assert.match(on.innerHTML, /jtexpress\.ph\/trajectoryQuery/, "the preview shows the track-and-trace link");
  applications.setRecordApi(null);
});

test("a parcel with no tracking number is shown and left alone, never invented", () => {
  const rows = [
    ["Barcode", "Tracking No", "Recipient Name"],
    ["JT-1", "JT001", "CRUZ, ANA"],
    ["", "", "DELA CRUZ, JUAN"]
  ];
  const parsed = applications.mapCourierRows(rows);
  assert.equal(parsed.length, 2, "the parcel without a number is still read");
  assert.equal(parsed[0].trackingNumber, "JT001");
  assert.equal(parsed[1].missingTracking, true);
  assert.equal(parsed[1].trackingNumber, "");

  /* the postage block says where the number comes from instead of offering a
     send that cannot happen */
  const waiting = applications.shippingBlock({
    id: "app_wait", type: "membership", status: "shipped", email: "ana@example.invalid",
    firstName: "Ana", lastName: "Cruz", shipping: { courier: "J&T", shippedAt: "2026-12-21T02:00:00.000Z" }
  });
  assert.match(waiting, /No tracking number yet/);
  assert.match(waiting, /Only the courier issues one/);
  assert.doesNotMatch(waiting, /data-sheet-mail/, "nothing is offered that would send an empty number");
});

test("the Membership page keeps five staff tabs in the office's order", () => {
  function quietRoot() {
    return { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  }
  applications.setActiveTab("membership", "membershipApps");
  const root = quietRoot();
  applications.renderMembership(root);
  const html = root.innerHTML;

  const keys = ["membershipApps", "passers", "admins", "activity", "membershipPdf"];
  const where = keys.map(key => html.indexOf(`data-tab="${key}"`));
  assert.ok(where.every(at => at > 0), "every tab is on the page");
  assert.deepEqual([...where].sort((a, b) => a - b), where, "the tabs are in the order the office listed");
  assert.match(html, /data-tab="membershipApps" class="active">Applications</);
  assert.match(html, />Not Yet Applied \(Passed\)</);
  assert.match(html, /data-tab="admins"[^>]*>Admins</);
  assert.match(html, /data-tab="activity"[^>]*>Activity log</);
  assert.match(html, /data-tab="membershipPdf"[^>]*>PDF sample</);

  /* the queue is what opens, and the layout sample is not printed under it */
  assert.match(html, /Membership application queue/);
  assert.doesNotMatch(html, /Membership Application · sample PDF/);
});

test("the Admins tab lists the people who may open the page, and nothing else", async () => {
  const people = [
    { id: "a1", name: "Ana Reyes", email: "ana@acti.ph", status: "active", role: "admin", permissions: ["voucher", "staff"], createdAt: "2026-01-05" },
    { id: "a2", name: "Ben Cruz", email: "ben@acti.ph", status: "blocked", role: "admin" },
    { id: "a3", name: "Ana again", email: "ANA@acti.ph", status: "active" }
  ];
  applications.setRecordApi({
    applications: type => Promise.resolve({ ok: true, type, applications: [], total: 0 }),
    listAdmins: () => Promise.resolve(people)
  });
  await applications.refreshSaved(true);
  const office = await applications.refreshOffice(true);
  assert.equal(office.state, "on");

  const panel = applications.adminsPanel();
  assert.match(panel, /ana@acti\.ph/);
  assert.match(panel, /ben@acti\.ph/);
  assert.equal((panel.match(/ana@acti\.ph/gi) || []).length, 1, "one row per e-mail, whatever the records say");
  assert.match(panel, /BLOCKED/, "a blocked admin is visible as blocked");
  assert.match(panel, /voucher, leave/, "the menus the admin may open are read from their row");
  assert.match(panel, /All menus/);
  assert.match(panel, /Open Admin Controls/, "changes belong in Admin Controls");
  assert.match(panel, /Read-only here/);
  assert.match(panel, /3 LISTED/);

  /* the tab itself draws that panel and drops the search bar */
  applications.setActiveTab("membership", "admins");
  const root = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  applications.renderMembership(root);
  assert.match(root.innerHTML, /ana@acti\.ph/);
  assert.match(root.innerHTML, /data-action="open-admin-controls"/);
  assert.doesNotMatch(root.innerHTML, /data-filter-q="membership"/, "no search box over a staff list");

  /* a page that may not read the list says so instead of inventing one */
  applications.setRecordApi({ applications: () => Promise.resolve({ applications: [] }) });
  await applications.refreshSaved(true);
  const refused = await applications.refreshOffice(true);
  assert.equal(refused.state, "off");
  assert.match(applications.adminsPanel(), /No staff list/);

  applications.setRecordApi({
    applications: () => Promise.resolve({ applications: [] }),
    listAdmins: () => Promise.reject(new Error("Only an admin may read the admin list"))
  });
  await applications.refreshOffice(true);
  assert.match(applications.adminsPanel(), /could not be read: Only an admin may read the admin list/);
});

test("the Activity log reads every move off the saved records, newest first", async () => {
  const membership = {
    id: "app_log_1", type: "membership", email: "log@example.invalid", firstName: "Liza", lastName: "Mendoza",
    status: "shipped",
    history: [
      { at: "2026-03-01T09:00:00.000Z", from: "submitted", to: "approved", note: "documents complete", by: "ana@acti.ph" },
      { at: "2026-03-04T15:30:00.000Z", from: "approved", to: "shipped", note: "membership no. recorded: NCBI-2026-0009 · J&T · JT123", by: "ben@acti.ph" }
    ]
  };
  const exam = {
    id: "app_log_2", type: "exam", email: "exam@example.invalid", firstName: "Marco", lastName: "Diaz",
    status: "approved",
    history: [{ at: "2026-03-02T10:00:00.000Z", from: "submitted", to: "approved", note: "paid", by: "ana@acti.ph" }]
  };
  applications.setRecordApi({
    applications: type => Promise.resolve({ ok: true, type, applications: type === "membership" ? [membership] : [exam], total: 1 })
  });
  await applications.refreshSaved(true);

  const log = applications.activityLogPanel();
  assert.match(log, /documents complete/);
  assert.match(log, /membership no\. recorded: NCBI-2026-0009/);
  assert.match(log, /Liza Mendoza/);
  assert.match(log, /Exam/);
  assert.ok(log.indexOf("membership no. recorded") < log.indexOf("documents complete"), "the newest move is first");
  /* newest first: March 4, then March 2, then March 1 */
  assert.ok(log.indexOf("membership no. recorded") < log.indexOf("paid"), "March 4 comes before March 2");
  assert.ok(log.indexOf("paid") < log.indexOf("documents complete"), "March 2 comes before March 1");
  assert.match(log, /ben@acti\.ph/);
  assert.match(log, /app_log_1/);

  applications.setActiveTab("membership", "activity");
  const root = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  applications.renderMembership(root);
  assert.match(root.innerHTML, /Activity log/);
  assert.match(root.innerHTML, /documents complete/);
  assert.doesNotMatch(root.innerHTML, /data-filter-q="membership"/);

  /* nothing saved: the tab says so rather than showing an empty table */
  applications.setRecordApi({ applications: () => Promise.resolve({ ok: true, applications: [], total: 0 }) });
  await applications.refreshSaved(true);
  assert.match(applications.activityLogPanel(), /No move recorded yet/);
  applications.setRecordApi(null);
  await applications.refreshSaved(true);
  assert.match(applications.activityLogPanel(), /records API is switched off/);
});

test("a page opened fresh stands on Applications, not on the layout sample", () => {
  const fresh = delete require.cache[require.resolve("../js/applications.js")]
    ? require("../js/applications.js") : require("../js/applications.js");
  const root = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  fresh.renderMembership(root);
  assert.match(root.innerHTML, /data-tab="membershipApps" class="active">Applications</);
  assert.match(root.innerHTML, /Membership application queue/);
  assert.doesNotMatch(root.innerHTML, /Membership Application · sample PDF/);
});

test("a page with no records client says so, instead of waiting forever", () => {
  /* the standalone prototype hands the page no client at all */
  applications.setRecordApi(null);
  const admins = applications.adminsPanel();
  assert.match(admins, /No staff list/);
  assert.doesNotMatch(admins, /Reading the staff list/);
  const log = applications.activityLogPanel();
  assert.match(log, /records API is switched off/);
  assert.doesNotMatch(log, /Reading the records/);
});

test("the passer list says whether the exam list holds that program and batch", async () => {
  applications.setRecordApi({
    applications: type => Promise.resolve({
      ok: true, type,
      applications: type === "exam" ? [
        { id: "app_exam_cfma", type: "exam", email: "listed@example.invalid", program: "CFMA", batch: "CFMA BATCH 42" },
        { id: "app_exam_ncb", type: "exam", email: "moved@example.invalid", program: "NCB", batch: "NCB BATCH 99" }
      ] : [],
      total: 2
    })
  });
  await applications.refreshSaved(true);

  assert.match(applications.examListNote({ email: "listed@example.invalid", program: "CFMA", batch: "CFMA BATCH 42" }), /batch on the exam list/);

  /* a passer row whose batch the list disagrees with is shown, not hidden */
  const wrong = applications.examListNote({ email: "moved@example.invalid", program: "NCB", batch: "NCB BATCH 98" });
  assert.match(wrong, /exam list says NCB · NCB BATCH 99/);
  assert.match(wrong, /class="appx-batch-source warn"/);

  /* a student with no exam application is marked as relying on Phase 2 */
  assert.match(applications.examListNote({ email: "nolist@example.invalid", program: "CFMA", batch: "CFMA BATCH 42" }), /not on the exam list · batch from Phase 2/);

  /* and with the API off there is nothing to compare, so nothing is claimed */
  applications.setRecordApi(null);
  assert.equal(applications.examListNote({ email: "listed@example.invalid", program: "CFMA", batch: "CFMA BATCH 42" }), "");
});
