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
