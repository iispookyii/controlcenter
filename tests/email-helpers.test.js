/* The exam-result e-mails (api/_email.js): one PASSED and one FAILED template
   for every program, what differs per program and per institute, and how the
   e-mail of one student is made. Pure functions, no network.
   Run with:  node --test tests/*.test.js */

const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const email = require(path.join(__dirname, "..", "api/_email.js"));

const student = { name: "Juan Dela Cruz", grade: "88%", examDate: "November 29, 2026" };
const program = (code) => email.DEFAULT_PROGRAMS.find(p => p.program === code);
const instituteOf = (code) => email.DEFAULT_INSTITUTES.find(i => i.institute === program(code).institute);
const context = (code, result) => ({ result, student, program: program(code), institute: instituteOf(code) });

/* ---------- the standard text ---------- */

test("the standard text uses only the placeholders of the tables", () => {
  const known = new Set(email.PLACEHOLDERS.map(p => p.name.toUpperCase()));
  for (const result of email.RESULTS) {
    const tpl = email.DEFAULT_TEMPLATE[result];
    const words = `${tpl.subject}\n${tpl.body}`.match(/\[[^\]]+\]/g) || [];
    assert.ok(words.length > 5, result);
    for (const word of words) assert.ok(known.has(word.slice(1, -1).toUpperCase()), `${result}: ${word}`);
  }
  assert.deepEqual(email.PLACEHOLDERS.filter(p => p.optional).map(p => p.name), ["FB Group"]);
  assert.match(email.DEFAULT_TEMPLATE.PASSED.body, /\[Name\]/);
  assert.match(email.DEFAULT_TEMPLATE.PASSED.body, /\[Exam Name\]/);
  assert.match(email.DEFAULT_TEMPLATE.PASSED.body, /\[Account Number\]/);
  assert.match(email.DEFAULT_TEMPLATE.FAILED.body, /\[Program Name\]/);
  assert.match(email.DEFAULT_TEMPLATE.FAILED.body, /\[Grade\]/);
  assert.match(email.DEFAULT_TEMPLATE.FAILED.body, /\[Exam Date\]/);
  assert.match(email.DEFAULT_TEMPLATE.FAILED.body, /1231 0014 64/, "the retaker account is the same for every program");
});

test("the document's ten programs and CFAS are in the table, each with its institute", () => {
  assert.deepEqual(email.DEFAULT_PROGRAMS.map(p => p.program),
    ["NCB", "CJB", "CFRS", "CFMA", "CPS", "CTP", "CBLP", "CSA", "CIAS", "CAS", "CFAS"]);
  assert.deepEqual(email.DEFAULT_INSTITUTES.map(i => i.institute), ["NCBI", "IAT", "IBPTP", "ACIAS", "CAIP"]);
  const institutes = new Set(email.DEFAULT_INSTITUTES.map(i => i.institute));
  for (const p of email.DEFAULT_PROGRAMS) {
    assert.ok(institutes.has(p.institute), `${p.program} -> ${p.institute}`);
    for (const field of email.PROGRAM_FIELDS) assert.ok(Object.prototype.hasOwnProperty.call(p, field.key), `${p.program}.${field.key}`);
  }
  assert.equal(program("CFAS").institute, program("CFMA").institute, "CFAS and CFMA share the bank account");
  assert.equal(instituteOf("CFAS").accountNumber, "2000 5750 7143");
  assert.equal(instituteOf("NCB").accountNumber, "2000 5657 3398");
  assert.equal(instituteOf("CTP").accountNumber, "2000 6868 6287");
  assert.equal(instituteOf("CSA").accountNumber, "2000-5859-3825");
  assert.equal(instituteOf("CAS").accountNumber, "2000 5659 1728");
});

test("a program that is complete gives an e-mail with nothing left to fill in", () => {
  for (const p of email.DEFAULT_PROGRAMS) {
    if (p.program === "CFAS") continue;
    for (const result of email.RESULTS) {
      const out = email.render(email.DEFAULT_TEMPLATE[result], context(p.program, result));
      assert.deepEqual(out.missing, [], `${p.program} ${result}`);
      assert.deepEqual(out.unknown, [], `${p.program} ${result}`);
      assert.doesNotMatch(out.body, /\[/, `${p.program} ${result}`);
      assert.equal(out.subject, `Exam Result — ${p.program} (${result})`);
      assert.match(out.body, new RegExp(`Dear Juan Dela Cruz,`));
      assert.match(out.body, /88%/);
    }
  }
});

test("CFAS says what is still missing instead of guessing it", () => {
  const out = email.render(email.DEFAULT_TEMPLATE.PASSED, context("CFAS", "PASSED"));
  assert.deepEqual(out.missing, ["Forms Link", "Membership Email", "Application Subject"]);
  assert.match(out.body, /Account Number: 2000 5750 7143/);
  assert.match(out.body, /Certified Fundamental Accounting Specialist Designation/);
});

/* ---------- making the e-mail ---------- */

test("the Facebook group block is there only for the program that has a group", () => {
  const ctp = email.render(email.DEFAULT_TEMPLATE.PASSED, context("CTP", "PASSED"));
  assert.match(ctp.body, /join our CTP FB Group for more updates\. FB Group link: https:\/\/www\.facebook\.com\/groups\/1805878252929333\/\?ref=share\nNote: Please answer all the questions/);
  for (const code of ["NCB", "CFMA", "CAS"]) {
    const out = email.render(email.DEFAULT_TEMPLATE.PASSED, context(code, "PASSED"));
    assert.doesNotMatch(out.body, /FB Group/, code);
    assert.doesNotMatch(out.body, /Join request/, code);
    assert.doesNotMatch(out.body, /\n{3,}/, "no empty block is left behind");
  }
});

test("an optional block ends at the next blank line", () => {
  const out = email.render({ subject: "s", body: "A\r\n[FB Group]\r\nNote line\r\n\r\nB\r\n" }, {
    result: "PASSED", student, program: { program: "NCB" }, institute: {}
  });
  assert.equal(out.body, "A\n\nB");
  const kept = email.render({ subject: "s", body: "A\n[FB Group]\nNote line\n\nB" }, {
    result: "PASSED", student, program: { program: "CTP", fbGroupLink: "https://fb.example/g" }, institute: {}
  });
  assert.equal(kept.body, "A\nhttps://fb.example/g\nNote line\n\nB");
});

test("a word in square brackets that is not a placeholder is kept and named", () => {
  const out = email.render({ subject: "[Name] / [Result Slip]", body: "Dear [Name],\n\n[Result Slip] [result slip] [Grade] [Grade]" }, context("NCB", "PASSED"));
  assert.equal(out.subject, "Juan Dela Cruz / [Result Slip]");
  assert.equal(out.body, "Dear Juan Dela Cruz,\n\n[Result Slip] [result slip] 88% 88%");
  assert.deepEqual(out.unknown, ["Result Slip"]);
  assert.deepEqual(out.missing, []);
  assert.deepEqual(email.render({ subject: "s", body: "[name] [ grade ]" }, context("NCB", "PASSED")).missing, [],
    "the words are not case-sensitive");
});

test("a placeholder without a value is reported once per word", () => {
  const out = email.render({ subject: "[Name]", body: "[Name] [Grade] [Grade] [Exam Date]" }, {
    result: "PASSED", student: { name: "", grade: "  ", examDate: "" }, program: {}, institute: {}
  });
  assert.equal(out.subject, "");
  assert.equal(out.body, "");
  assert.deepEqual(out.missing, ["Name", "Grade", "Exam Date"]);
  assert.deepEqual(email.render({ subject: "", body: "" }, {}), { subject: "", body: "", missing: [], unknown: [] });
});

test("the institute of the program is used when the program names one", () => {
  const out = email.render({ subject: "", body: "[Institute] | [Institute Name] | [Bank Name]" }, {
    result: "PASSED", student: {}, program: { institute: "IAT" }, institute: { institute: "NCBI", instituteName: "NCBI Inc.", bankName: "EastWest" }
  });
  assert.equal(out.body, "IAT | NCBI Inc. | EastWest");
  const own = email.render({ subject: "", body: "[Institute]" }, { result: "PASSED", student: {}, program: {}, institute: { institute: "CAIP" } });
  assert.equal(own.body, "CAIP");
});

/* ---------- the tabs ---------- */

test("the tabs are read by their headers, in any order, and blank rows are skipped", () => {
  const templates = email.parseTemplates([
    ["BODY", "RESULT", "SUBJECT"],
    ["Dear [Name],\r\n\r\nYou passed.", "PASSED", "Exam Result — [Program] (PASSED)"],
    ["", "", ""],
    ["Dear [Name],\n\nTry again.", "FAILED", "Exam Result — [Program] (FAILED)"]
  ]);
  assert.deepEqual(templates.columns, { result: 1, subject: 2, body: 0 });
  assert.equal(templates.rows.length, 2);
  assert.deepEqual(templates.rows[0], { row: 2, result: "PASSED", subject: "Exam Result — [Program] (PASSED)", body: "Dear [Name],\n\nYou passed." });
  assert.equal(templates.rows[1].row, 4);

  const programs = email.parsePrograms([
    ["INSTITUTE", "PROGRAM", " program name "],
    ["NCBI", "NCB", "National Certified Bookkeeper"],
    ["", "  ", ""]
  ]);
  assert.deepEqual(programs.columns, { program: 1, programName: 2, examName: -1, designation: -1, institute: 0, formsLink: -1, membershipEmail: -1, applicationSubject: -1, fbGroupLink: -1 });
  assert.deepEqual(programs.rows, [{ row: 2, program: "NCB", programName: "National Certified Bookkeeper", examName: "", designation: "", institute: "NCBI", formsLink: "", membershipEmail: "", applicationSubject: "", fbGroupLink: "" }]);

  const institutes = email.parseInstitutes([["INSTITUTE", "ACCOUNT NUMBER"], ["IAT", 200057507143]]);
  assert.equal(institutes.rows[0].accountNumber, "200057507143", "a number in the sheet is text");
  assert.deepEqual(email.parseTemplates([]).rows, []);
  assert.deepEqual(email.parsePrograms(undefined).rows, []);
});

test("a new tab starts with its headers and the standard rows", () => {
  assert.deepEqual(email.HEADERS, { template: ["RESULT", "SUBJECT", "BODY"], programs: email.PROGRAM_HEADERS, institutes: email.INSTITUTE_HEADERS });
  const template = email.seedRows("template");
  assert.equal(template.length, 3);
  assert.deepEqual(template[1], ["PASSED", email.DEFAULT_TEMPLATE.PASSED.subject, email.DEFAULT_TEMPLATE.PASSED.body]);
  assert.deepEqual(template[2][0], "FAILED");
  const programs = email.seedRows("programs");
  assert.equal(programs.length, 12);
  assert.deepEqual(programs[1], email.PROGRAM_FIELDS.map(f => email.DEFAULT_PROGRAMS[0][f.key]));
  const institutes = email.seedRows("institutes");
  assert.equal(institutes.length, 6);
  assert.deepEqual(institutes[1], email.INSTITUTE_FIELDS.map(f => email.DEFAULT_INSTITUTES[0][f.key]));
  assert.throws(() => email.seedRows("other"), /Unknown e-mail tab/);
});

/* ---------- what is typed on the page ---------- */

test("a field typed on the page becomes one clean line", () => {
  assert.equal(email.cleanLine("  NCB \n Batch\t153  ", 50), "NCB Batch 153");
  assert.equal(email.cleanLine("a\u0000b\u007fc", 50), "a b c");
  assert.equal(email.cleanLine("x".repeat(20), 5), "xxxxx");
  assert.equal(email.cleanLine(null), "");
  assert.deepEqual(email.cleanFields(email.PROGRAM_FIELDS, { program: " ncb ", programName: "National\nCertified Bookkeeper" }),
    { program: "ncb", programName: "National Certified Bookkeeper", examName: "", designation: "", institute: "", formsLink: "", membershipEmail: "", applicationSubject: "", fbGroupLink: "" });
});

test("the message keeps its line breaks and loses what cannot be printed", () => {
  assert.equal(email.cleanBody("\nDear [Name],\r\n\r\nYou passed.\u0007\n\n"), "Dear [Name],\n\nYou passed.");
  assert.equal(email.cleanBody("y".repeat(30), 10), "yyyyyyyyyy");
  assert.equal(email.cleanBody(undefined), "");
});

/* ---------- the two kinds (owner D5, 2026-12-17) ---------- */

test("the With Link kind is the PASSED e-mail that points at the membership portal", () => {
  assert.deepEqual(email.KINDS, ["instruction", "link"]);
  const link = email.DEFAULT_TEMPLATE.PASSED_LINK;
  assert.match(link.body, /https:\/\/membership\.acti\.ph\//, "the link kind carries the portal URL");
  assert.notEqual(link.body, email.DEFAULT_TEMPLATE.PASSED.body, "the two kinds really differ");
  assert.equal(link.subject, email.DEFAULT_TEMPLATE.PASSED.subject, "only the body carries the link");
  const known = new Set(email.PLACEHOLDERS.map(p => p.name.toUpperCase()));
  const words = `${link.subject}\n${link.body}`.match(/\[[^\]]+\]/g) || [];
  assert.ok(words.length > 5, "the link kind is still the full PASSED letter");
  for (const word of words) assert.ok(known.has(word.slice(1, -1).toUpperCase()), `${word}`);
  assert.equal(email.DEFAULT_TEMPLATE.FAILED_LINK, undefined, "FAILED never gets a link kind");
});
