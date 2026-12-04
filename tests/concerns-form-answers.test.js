/* Reading the answers of the Student Concerns form, whatever its questions
   are called.  Run with:  node --test tests/*.test.js

   Columns are found by their header text, never by position: the form repeats
   its description and sub-category questions in several sections, and a
   question added later lands at the end of the sheet. */

const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const lib = require(path.join(__dirname, "..", "api/_concerns.js"));
const { HEADERS, columnLetter, row } = require("./new-form-fixture");

test("the questions of the form are found by their header, not by their position", () => {
  const cols = lib.formColumns(HEADERS);
  assert.deepEqual(Object.fromEntries(Object.entries(cols.base).map(([key, i]) => [key, columnLetter(i)])), {
    timestamp: "A", fullName: "C", phone: "D", program: "E", batch: "G", category: "F", upload: "I"
  });
  // two description columns (H and Z) and ten sub-category columns, one per section
  assert.deepEqual(cols.description.map(columnLetter), ["H", "Z"]);
  assert.deepEqual(cols.subCategory.map(columnLetter), ["J", "K", "L", "M", "P", "Q", "R", "T", "V", "X"]);
  // every other question, with a label short enough to show
  assert.deepEqual(cols.others.map(o => [columnLetter(o.index), o.label]), [
    ["N", "LMS username/Full Name/Email"],
    ["O", "Quiz number/Module/Video"],
    ["S", "Full name, gmail, contact number, and address"],
    ["U", "Full name, gmail, contact number, and address"],
    ["W", "Full name, gmail, contact number, and address"],
    ["Y", "Facebook Link, Number, And Address"],
    ["AA", "Request of Invoice"],
    ["AB", "Please Choose One"],
    ["AC", "Refund"],
    ["AD", "Level of Urgency"],
    ["AE", "Enrollment Status"]
  ]);
  // the columns this system manages are not answers of the form
  assert.ok(!cols.others.some(o => ["AF", "AG", "AH", "AI", "AJ", "AK", "AL", "AM", "AN", "AO", "AP", "AQ", "AR"].includes(columnLetter(o.index))));
});

test("the test response of 4 December: a sub-category and details, no description", () => {
  const cols = lib.formColumns(HEADERS);
  const values = row({
    A: "12/4/2026 14:48:25", B: "actinst.admin@gmail.com", C: "CHARMAINE MALLILLIN", D: "09756483020",
    E: "CFAS - CERTIFIED FUNDAMENTAL ACCOUNTING SPECIALIST", F: "Learning Management System (LMS)", G: "11",
    I: "https://drive.google.com/open?id=1kw_0nb8MOApsLSD78UdAHsMrprf0RGfb",
    M: "Cannot access quiz", N: "DD", O: "DD", Y: "DD",
    AF: "TKT-2026-0002", AG: "Pending", AH: "within 24 hours", AI: "12/7/2026", AK: "12/4/2026", AL: "12/4/2026", AM: "Pending"
  });

  const form = lib.formAnswers(values, cols);
  assert.equal(form.description, "");
  assert.deepEqual(form.subCategories, ["Cannot access quiz"]);
  assert.deepEqual(form.answers, [
    { label: "LMS username/Full Name/Email", value: "DD" },
    { label: "Quiz number/Module/Video", value: "DD" },
    { label: "Facebook Link, Number, And Address", value: "DD" }
  ]);

  const grid = { headers: HEADERS, index: lib.headerIndex(HEADERS), cols, rows: [{ rowNumber: 2, cells: values }] };
  const ticket = lib.ticketFromRow(grid.rows[0], grid);
  assert.equal(ticket.ticketId, "TKT-2026-0002");
  assert.equal(ticket.status, "Pending");
  assert.equal(ticket.student, "CHARMAINE MALLILLIN");
  assert.equal(ticket.email, "actinst.admin@gmail.com");
  assert.equal(ticket.phone, "09756483020");
  assert.equal(ticket.program, "CFAS - CERTIFIED FUNDAMENTAL ACCOUNTING SPECIALIST");
  assert.equal(ticket.batch, "11");
  assert.equal(ticket.concerns, "Learning Management System (LMS)");
  assert.equal(ticket.description, "");
  assert.deepEqual(ticket.subCategories, ["Cannot access quiz"]);
  assert.deepEqual(ticket.answers.map(a => a.label), ["LMS username/Full Name/Email", "Quiz number/Module/Video", "Facebook Link, Number, And Address"]);
  assert.deepEqual(ticket.attachments, ["https://drive.google.com/open?id=1kw_0nb8MOApsLSD78UdAHsMrprf0RGfb"]);
});

test("the description is read from whichever column the form filled (H, then Z)", () => {
  const cols = lib.formColumns(HEADERS);
  assert.equal(lib.formAnswers(row({ H: "first", Z: "second" }), cols).description, "first");
  assert.equal(lib.formAnswers(row({ Z: "second" }), cols).description, "second");
  assert.equal(lib.formAnswers(row({ H: "   ", Z: "second" }), cols).description, "second");
  assert.equal(lib.formAnswers(row({}), cols).description, "");
});

test("the sub-category of every section is read, including the one behind a preamble", () => {
  const cols = lib.formColumns(HEADERS);
  const form = lib.formAnswers(row({
    J: "Enrollment pending", V: "Validity period has expired", X: "Tracking number is not updating",
    N: "juan.lms", AD: "Urgent", AE: "New student"
  }), cols);
  assert.deepEqual(form.subCategories, ["Enrollment pending", "Validity period has expired", "Tracking number is not updating"]);
  assert.deepEqual(form.answers, [
    { label: "LMS username/Full Name/Email", value: "juan.lms" },
    { label: "Level of Urgency", value: "Urgent" },
    { label: "Enrollment Status", value: "New student" }
  ]);
  // the same value in two sections is listed once
  assert.deepEqual(lib.formAnswers(row({ J: "Other", K: "Other" }), cols).subCategories, ["Other"]);
});

test("the earlier form (one description column, no sub-categories) is still read", () => {
  const OLD = ["Timestamp", "Email Address", "Full Name", "Phone", "Program", "Batch", "Concern Category", "Concern description *", "Upload", "Ticket ID", "Status"];
  const cols = lib.formColumns(OLD);
  assert.deepEqual(cols.description, [7]);
  assert.deepEqual(cols.subCategory, []);
  assert.deepEqual(cols.others, []);
  const form = lib.formAnswers(["2026-12-01 09:15:00", "old@example.com", "Old Student", "", "", "", "Payment", "Old concern", "", "TKT-2026-0005", "On-Process"], cols);
  assert.equal(form.description, "Old concern");
  assert.deepEqual(form.subCategories, []);
  assert.deepEqual(form.answers, []);
});

test("a question added to the form later is picked up by its header", () => {
  const cols = lib.formColumns(HEADERS.concat(["Preferred contact time"]));
  assert.deepEqual(cols.others[cols.others.length - 1], { index: HEADERS.length, label: "Preferred contact time" });
  assert.deepEqual(lib.formAnswers(row({ AS: "Morning" }), cols).answers, [{ label: "Preferred contact time", value: "Morning" }]);
  // a header without a name is not a question
  assert.deepEqual(lib.formColumns(["Timestamp", "", "   "]).others, []);
});

test("a question becomes a short label", () => {
  const label = lib.answerLabel;
  assert.equal(label("Please Indicate your LMS username/Full Name/Email"), "LMS username/Full Name/Email");
  assert.equal(label("Please Indicate What Quiz number/Module/Video"), "Quiz number/Module/Video");
  assert.equal(label("Please indicate full name, gmail, contact number, and address for faster transaction"), "Full name, gmail, contact number, and address");
  assert.equal(label("Please Provide Facebook Link, Number, And Address for faster transaction"), "Facebook Link, Number, And Address");
  assert.equal(label("For Request of Invoice, pplease provide the ff. details:\n\nRegistered Name\nLine of Business"), "Request of Invoice");
  assert.equal(label("For Refund, please provide the ff.\n\n"), "Refund");
  assert.equal(label("Level of Urgency"), "Level of Urgency");
  assert.equal(label("Enrollment Status "), "Enrollment Status");
  assert.equal(label("Please Choose One"), "Please Choose One", "nothing left to call it, so the question stays");
  assert.equal(label("Others (please specify)"), "Others (please specify)");
});

test("one concern per ticket carries its sub-categories; several concerns do not", () => {
  const one = lib.categoryRows("Learning Management System (LMS)", null, ["Cannot access quiz", " Video not loading "]);
  assert.equal(one.length, 1);
  assert.deepEqual(one[0].subCategories, ["Cannot access quiz", "Video not loading"]);
  assert.deepEqual(lib.categoryRows("Learning Management System (LMS)"), [{ category: "Learning Management System (LMS)", processing: "within 24 hours", days: 1, handlers: ["Ten", "Sarah", "Eds", "Sir Jun"] }]);
  const many = lib.categoryRows("Learning Management System (LMS), Renewal", null, ["Cannot access quiz"]);
  assert.equal(many.length, 2);
  assert.ok(many.every(r => r.subCategories === undefined));
});
