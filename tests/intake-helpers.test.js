/* The list of a new batch (api/_intake.js, api/_xlsx.js): the CSV and Excel
   file the staff upload, the registration sheet, and what is still missing
   before a poster can be made. Pure functions, no network.
   Run with:  node --test tests/*.test.js */

const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const intake = require(path.join(ROOT, "api/_intake.js"));
const { readXlsx, entries } = require(path.join(ROOT, "api/_xlsx.js"));
const resultsFromRows = intake.resultsFromRows;
const results = intake.readResults;
const readBrand = (buffer) => ({ filename: "CBLP 10 (1).xlsx", base64: buffer.toString("base64") });
const resultOf = intake.resultOf;
const normalizeResult = intake.normalizeResult;

const fx = require("./intake-fixture.js");
const { HEADERS, csv, csvRow, REG_HEADERS, regRow, REG_ROWS: REG, xlsx, zip } = fx;

/* ---------- the uploaded file ---------- */

test("a CSV list is read: quoted commas, CRLF, a byte-order mark and blank lines", () => {
  const text = "\uFEFF" + csv([
    { "SOURCE EMAIL": "castro.mpe@gmail.com", "FIRST NAME": "Mabelle Princess", "MIDDLE NAME": "N/A", "LAST NAME": "Castro",
      "FULL NAME": "Castro, Mabelle Princess", COURSE: "B.S. IN ACCOUNTANCY", SCHOOL: "Divine Word College",
      ADDRESS: "San Jose, Occidental Mindoro", "2X2": "https://drive.google.com/open?id=1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP",
      CONSENT: "YES", PROGRAM: "NCB", BATCH: 153 },
    {},
    { "SOURCE EMAIL": "abo.khatrisse@gmail.com", "FIRST NAME": "Khatrisse Joy", "LAST NAME": "Abo", CONSENT: "Yes", PROGRAM: "CBLP", BATCH: "01" }
  ]) + "\r\n";
  const file = intake.readList({ filename: "NCB 153.csv", text });
  assert.equal(file.kind, "csv");
  const list = intake.listFromRows(file.rows);
  assert.deepEqual(Object.keys(list.fields), intake.LIST_FIELDS.map(f => f.key));
  assert.equal(list.rows.length, 2, "the blank line is not a student");
  assert.equal(list.rows[0].line, 2);
  assert.equal(list.rows[0].fullName, "Castro, Mabelle Princess");
  assert.equal(list.rows[0].address, "San Jose, Occidental Mindoro");
  assert.equal(list.rows[0].batch, "153");
  assert.equal(list.rows[1].line, 4);
  assert.equal(list.rows[1].batch, "01");
});

test("a list separated by semicolons or tabs is read too", () => {
  for (const [sep, name] of [[";", "excel.csv"], ["\t", "tab.txt"]]) {
    const text = HEADERS.join(sep) + "\n" + ["a@b.co", "Juan", "", "Cruz", "", "", "", "", "", "", "YES", "", "NCB", "1"].join(sep);
    const list = intake.listFromRows(intake.readList({ filename: name, text }).rows);
    assert.equal(list.rows.length, 1, name);
    assert.equal(list.rows[0].sourceEmail, "a@b.co", name);
    assert.equal(list.rows[0].lastName, "Cruz", name);
  }
});

test("the header is found by its column names, not by its position", () => {
  const rows = [
    ["NCB BATCH 153 — list of examinees"],
    ["", "", ""],
    ["Email", "Surname", "Given name", "Program", "Batch", "Picture"],
    ["castro.mpe@gmail.com", "Castro", "Mabelle Princess", "NCB", "153", "1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP"],
    ["abo.khatrisse@gmail.com", "Abo", "Khatrisse Joy", "CBLP", "01", ""]
  ];
  const list = intake.listFromRows(rows);
  assert.equal(list.rows.length, 2);
  assert.deepEqual(list.fields, { sourceEmail: 0, lastName: 1, firstName: 2, program: 3, batch: 4, photo: 5 });
  assert.equal(list.rows[0].line, 4);
  assert.equal(list.rows[1].firstName, "Khatrisse Joy");
  assert.deepEqual(intake.listFromRows([["Name", "Course"], ["x", "y"]]).rows, [], "two unknown columns are not a header");
});

test("a list with only an e-mail column is accepted; the other columns are missing", () => {
  const list = intake.listFromRows(intake.readList({ filename: "emails.csv", text: "EMAIL\na@b.co\nc@d.co\n" }).rows);
  assert.equal(list.rows.length, 2);
  assert.deepEqual(list.fields, { sourceEmail: 0 });
  assert.equal(list.rows[0].program, "");
});

test("an .xlsx file is read: shared strings, inline text, numbers, TRUE/FALSE and the first sheet", () => {
  const rows = [
    HEADERS,
    ["castro.mpe@gmail.com", "Mabelle Princess", "N/A", "Castro", "", "", "B.S. IN ACCOUNTANCY", "Divine Word College", "San Jose", "1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP", true, "", "NCB", 153],
    ["abo.khatrisse@gmail.com", "Khatrisse Joy", "", "Abo", "", "", "", "", "", "", false, "", "CBLP", "01"]
  ];
  for (const options of [{ sheetName: "Batch 153" }, { deflate: true }, { inline: true }]) {
    const file = intake.readList({ filename: "list.xlsx", base64: xlsx(rows, options).toString("base64") });
    assert.equal(file.kind, "xlsx");
    assert.equal(file.sheetName, options.sheetName || "Sheet1");
    const list = intake.listFromRows(file.rows);
    assert.equal(list.rows.length, 2, JSON.stringify(options));
    assert.equal(list.rows[0].sourceEmail, "castro.mpe@gmail.com");
    assert.equal(list.rows[0].consent, "TRUE");
    assert.equal(list.rows[0].batch, "153");
    assert.equal(list.rows[1].consent, "FALSE");
    assert.equal(list.rows[1].batch, "01");
  }
  assert.equal(entries(xlsx(rows)).size, 5);
  assert.equal(readXlsx(xlsx(rows)).rows[1][0], "castro.mpe@gmail.com");
});

test("a file that is not a workbook is refused with a plain message", () => {
  assert.throws(() => readXlsx(Buffer.from("this is not a spreadsheet at all, just some text")), /not an \.xlsx workbook/);
  assert.throws(() => readXlsx(Buffer.alloc(4)), /not an \.xlsx workbook/);
  assert.throws(() => intake.readList({ filename: "list.xlsx", base64: Buffer.from("PK\u0003\u0004 not really a zip").toString("base64") }), /not an \.xlsx workbook|damaged|compression/);
  assert.throws(() => intake.readList({}), /No file was uploaded/);
});

/* ---------- the registration sheet ---------- */

test("the columns of the registration sheet are found by how their questions start", () => {
  const cols = intake.findRegistrationColumns(REG_HEADERS);
  assert.deepEqual(cols, { timestamp: 0, email: 1, program: 2, firstName: 4, middleName: 5, lastName: 6, eligibility: 7,
    course: 8, school: 9, address: 10, photo: 14, consent: 15 });
  assert.equal(intake.registrationHeaderRow(REG), 0);
  assert.equal(intake.registrationHeaderRow([["Notes"], ["nothing here"]]), -1);
});

test("the registration sheet is indexed by e-mail; the legend row is not a student", () => {
  const index = intake.indexRegistration([{ title: "Mga Tugon sa Form 1", rows: REG }, { title: "Notes", rows: [["Notes"], ["no e-mail column"]] }]);
  assert.equal(index.rows, 3);
  assert.deepEqual(index.tabs, [{ title: "Mga Tugon sa Form 1", rows: 3 }]);
  assert.deepEqual([...index.byEmail.keys()], ["castro.mpe@gmail.com", "abo.khatrisse@gmail.com", "old.entry@gmail.com"]);
  const castro = index.byEmail.get("castro.mpe@gmail.com");
  assert.equal(castro.row, 3);
  assert.equal(castro.school, "Divine Word College of San Jose");
  assert.equal(castro.address, "San Jose, Occidental Mindoro");
  assert.equal(castro.photo, "https://drive.google.com/open?id=1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP");
  assert.equal(castro.consent, "YES");
  assert.equal(castro.eligibility, "None");
});

test("an e-mail that is listed twice takes the later registration", () => {
  const later = regRow({ Timestamp: "9/1/2026 08:00:00", "Email Address": "castro.mpe@gmail.com", "First Name": "Mabelle", "Last Name": "Castro",
    Course: "B.S. IN ACCOUNTANCY", "College/University": "Divine Word College of San Jose" });
  const index = intake.indexRegistration([{ title: "Form 2", rows: [REG_HEADERS, later] }, { title: "Form 1", rows: REG }]);
  assert.deepEqual(index.duplicates, ["castro.mpe@gmail.com"]);
  assert.equal(index.byEmail.get("castro.mpe@gmail.com").firstName, "Mabelle");
  assert.equal(index.byEmail.get("castro.mpe@gmail.com").tab, "Form 2");
  const stamps = intake.indexRegistration([{ title: "Form 2", rows: [REG_HEADERS, later] }, { title: "Form 1", rows: REG }]);
  assert.equal(stamps.byEmail.get("castro.mpe@gmail.com").timestamp, "9/1/2026 08:00:00");
});

/* ---------- the list and the registration sheet together ---------- */

test("the list wins over the registration sheet; what it leaves blank is taken from there", () => {
  const index = intake.indexRegistration([{ title: "Mga Tugon sa Form 1", rows: REG }]);
  const list = intake.listFromRows(intake.readList({
    filename: "list.csv",
    text: csv([
      { "SOURCE EMAIL": "castro.mpe@gmail.com", PROGRAM: "NCB", BATCH: "153", "2X2": "https://drive.google.com/file/d/1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy/view" },
      { "SOURCE EMAIL": "ABO.KHATRISSE@gmail.com", PROGRAM: "CBLP", BATCH: "01" }
    ])
  }).rows);
  const merged = intake.mergeList(list.rows, index);
  assert.equal(merged.students.length, 2);
  assert.equal(merged.blocked.length, 0);

  const [castro, abo] = merged.students;
  assert.equal(castro.fullName, "MABELLE PRINCESS CASTRO", "built from the names: FIRST M. LAST, in capitals (owner rule 2026-12-18)");
  assert.equal(castro.displayName, "MABELLE PRINCESS CASTRO");
  assert.equal(castro.eligibility, "", "\"None\" is not a title");
  assert.equal(castro.course, "B.S. IN ACCOUNTANCY", "the leading space of the sheet is gone");
  assert.equal(castro.photoFileId, "1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy", "the link of the list is the picture");
  assert.equal(castro.photoUrl, "https://lh3.googleusercontent.com/d/1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy=w400");
  assert.deepEqual(castro.warnings, [], "a picture link in the list needs no warning");

  assert.equal(abo.sourceEmail, "abo.khatrisse@gmail.com", "e-mail addresses are compared in lower case");
  assert.equal(abo.displayName, "KHATRISSE JOY U. ABO");
  assert.equal(abo.eligibility, "NATIONAL CERTIFIED BOOKKEEPER", "in capitals (owner rule 2026-12-18)");
  assert.equal(abo.school, "UP");
  assert.equal(abo.photoFileId, "1Vgtf2PQmmaZg1dNQgGPixmK9LTEtzxrm");
  assert.deepEqual(abo.warnings.map(w => w.code), ["photo_from_registration"]);
  assert.equal(abo.warnings[0].blocking, false);
});

test("a student who cannot get a poster is blocked and says why", () => {
  const index = intake.indexRegistration([{ title: "Mga Tugon sa Form 1", rows: REG }]);
  const list = intake.listFromRows(intake.readList({
    filename: "list.csv",
    text: csv([
      { "SOURCE EMAIL": "nobody@gmail.com", "FIRST NAME": "No", "LAST NAME": "Body", CONSENT: "YES", PROGRAM: "NCB", BATCH: "153" },
      { "SOURCE EMAIL": "castro.mpe@gmail.com", "2X2": "not a link", CONSENT: "NO", PROGRAM: "NCB", BATCH: "153" },
      { "SOURCE EMAIL": "abo.khatrisse@gmail.com", "2X2": "not a link", CONSENT: "YES", PROGRAM: "CBLP", BATCH: "01" },
      { "FIRST NAME": "No", "LAST NAME": "Email", CONSENT: "YES", PROGRAM: "NCB", BATCH: "153" },
      { "SOURCE EMAIL": "not-an-email", "FIRST NAME": "Bad", "LAST NAME": "Email", CONSENT: "YES", PROGRAM: "NCB", BATCH: "153" },
      { "SOURCE EMAIL": "old.entry@gmail.com", "FIRST NAME": "Old", "LAST NAME": "Entry", "2X2": "1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP", CONSENT: "YES", REMARKS: "DONT POST", PROGRAM: "NCB", BATCH: "153" },
      { "SOURCE EMAIL": "castro.mpe@gmail.com", "LAST NAME": "Castro", "2X2": "https://drive.google.com/open?id=1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP", CONSENT: "YES", PROGRAM: "NCB" }
    ])
  }).rows);
  const merged = intake.mergeList(list.rows, index);
  const codes = merged.students.map(s => s.warnings.filter(w => w.blocking).map(w => w.code));
  assert.deepEqual(codes, [
    ["not_found", "no_photo", "no_course", "no_school", "no_address"],
    ["no_consent"],
    [],
    ["no_email", "no_photo", "no_course", "no_school", "no_address"],
    ["bad_email", "no_photo", "no_course", "no_school", "no_address"],
    ["no_photo", "no_course", "no_school", "no_address", "dont_post"],
    []
  ]);
  assert.deepEqual(merged.students.map(s => s.blocked), [true, true, false, true, true, true, false]);
  assert.deepEqual(merged.students[1].warnings.map(w => w.code), ["photo_not_drive", "no_consent"]);
  assert.equal(merged.students[1].photoFileId, "1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP", "the picture of the registration form is used instead");
  assert.deepEqual(merged.students[6].warnings.map(w => w.code), ["no_batch"]);
  assert.equal(merged.ready.length, 2);
  assert.equal(merged.blocked.length, 5);
});

test("the name of a poster: FIRST NAME M. LAST NAME, without a middle name that does not apply", () => {
  assert.equal(intake.displayName({ firstName: "Liny", middleName: "Oclarit", lastName: "Ysita" }), "LINY O. YSITA");
  assert.equal(intake.displayName({ firstName: "Mabelle Princess", middleName: "N/A", lastName: "Castro" }), "MABELLE PRINCESS CASTRO");
  assert.equal(intake.displayName({ firstName: "Khatrisse Joy", middleName: "", lastName: "Abo" }), "KHATRISSE JOY ABO");
  assert.equal(intake.displayName({ fullName: "Castro, Mabelle Princess" }), "CASTRO, MABELLE PRINCESS");
  assert.equal(intake.fullNameOf({ firstName: "Liny", middleName: "none", lastName: "Ysita" }), "Liny Ysita");
});

test("the name of a poster: a middle initial already in the first name is not printed twice", () => {
  /* The CBLP 10 roster writes "Khatrisse Joy U." in FIRST NAME and "Untalan"
     in MIDDLE NAME: the poster of the batch reads "KHATRISSE JOY U. ABO", and
     so must the page. It printed "U. U." on 19 pages of that batch. */
  assert.equal(intake.displayName({ firstName: "Khatrisse Joy U.", middleName: "Untalan", lastName: "Abo" }),
    "KHATRISSE JOY U. ABO");
  assert.equal(intake.displayName({ firstName: "Joana Marie O.", middleName: "Ocampo", lastName: "Mirabueno" }),
    "JOANA MARIE O. MIRABUENO");
  assert.equal(intake.displayName({ firstName: "Aldrich\tA.", middleName: "Agrisola", lastName: "Acabado" }),
    "ALDRICH A. ACABADO");
  assert.equal(intake.displayName({ firstName: "Renz Marco \tR.", middleName: "Ramos", lastName: "Vister" }),
    "RENZ MARCO R. VISTER", "the spaces around the initial are not printed");
  /* A different middle name is still printed, and its own initial is used. */
  assert.equal(intake.displayName({ firstName: "Khatrisse Joy U.", middleName: "Oclarit", lastName: "Abo" }),
    "KHATRISSE JOY U. O. ABO");
});

test("the name of a poster: a surname typed into the first name is printed once", () => {
  /* The live page of this passer reads "MA. SANTINA M. ABRAHAM"; the roster
     carries the surname in the first-name box as well ("Ma. Santina Malayas"),
     and the poster of the batch leaves the middle initial out altogether. */
  assert.equal(intake.displayName({ firstName: "Ma. Santina Malayas", middleName: "Malayas", lastName: "Abraham" }),
    "MA. SANTINA M. ABRAHAM");
  assert.equal(intake.displayName({ firstName: "Ma. Santina Abraham", middleName: "Malayas", lastName: "Abraham" }),
    "MA. SANTINA M. ABRAHAM");
  /* A first name that really is two words keeps both: only a repeated word of
     a name long enough to spare it is dropped. */
  assert.equal(intake.displayName({ firstName: "Anna Marie", middleName: "Marie", lastName: "Smith" }),
    "ANNA MARIE M. SMITH");
});

test("the name of a poster: an initial written twice inside the first-name box is one initial", () => {
  /* A roster that carries "Norjanah B." in FIRST NAME, "Bangote" in MIDDLE
     NAME, and then the middle initial typed into the first-name box as well
     ("Norjanah B. B.") printed "NORJANAH B. B. ALIMODING" — the same doubled
     initial the 19 pages of CBLP 10 showed, this time from inside one box.
     The page of that passer is the proof: its address is
     norjanah-b-alimoding-cblp, one initial, and its NAME line must read the
     same. */
  assert.equal(intake.displayName({ firstName: "Norjanah B. B.", middleName: "Bangote", lastName: "Alimoding" }),
    "NORJANAH B. ALIMODING");
  assert.equal(intake.displayName({ firstName: "MARIE VINCY B. B.", middleName: "BORABO", lastName: "BEATRIZ" }),
    "MARIE VINCY B. BEATRIZ");
  assert.equal(intake.displayName({ firstName: "TENEEVA RIEH A. A.", middleName: "AQUINO", lastName: "BULATAO" }),
    "TENEEVA RIEH A. BULATAO");
  assert.equal(intake.displayName({ firstName: "Norjanah B. B", middleName: "Bangote", lastName: "Alimoding" }),
    "NORJANAH B. ALIMODING", "the second initial is dropped whether or not it has a dot");
  /* Two initials that are not the same letter are two initials, and a name
     longer than one word keeps its own words. */
  assert.equal(intake.displayName({ firstName: "MA. SANTINA", middleName: "ABRAHAM", lastName: "ABRAHAM" }),
    "MA. SANTINA A. ABRAHAM");
  assert.equal(intake.displayName({ firstName: "Norjanah B. B. Bangote", middleName: "Bangote", lastName: "Alimoding" }),
    "NORJANAH B. ALIMODING", "the whole middle name written in the box is still printed once");
});

test("the name of a poster: a middle-name box holding a dash or a dot has no middle name", () => {
  /* These are in the live register of CBLP 10 as the middle name: ".",
     "-." and "-". Printed as they stood they became "KATRINA ..
     SALUDARES" and "ERIKA KAYE -. BARDINAS" on the pages and on the posters. */
  assert.equal(intake.displayName({ firstName: "Katrina", middleName: ".", lastName: "Saludares" }), "KATRINA SALUDARES");
  assert.equal(intake.displayName({ firstName: "Erika Kaye", middleName: "-.", lastName: "Bardinas" }), "ERIKA KAYE BARDINAS");
  assert.equal(intake.displayName({ firstName: "Naithan Jozef", middleName: "..", lastName: "Mascarina" }), "NAITHAN JOZEF MASCARINA");
  assert.equal(intake.fullNameOf({ firstName: "Katrina", middleName: ".", lastName: "Saludares" }), "Katrina Saludares");
});

test("Phase 1 formatting: the name from its parts, the address down to city and province, B.S. IN, no program code in the eligibility", () => {
  const row = (extra) => intake.describe(
    Object.assign({ sourceEmail: "student@acti.ph", firstName: "Maxene Flor", middleName: "Ortecio", lastName: "Abobo" }, extra),
    null, [], { looked: false });
  /* FULL NAME is FIRST M. LAST in capitals — the full middle name is never
     repeated beside its own initial (owner rule, 2026-12-18). */
  assert.equal(row({}).fullName, "MAXENE FLOR O. ABOBO");
  /* SCHOOL ADDRESS keeps the city and the province, proper-cased, one comma. */
  assert.equal(row({ address: "Purok 5, Brgy. Centro, CAUAYAN CITY, ISABELA" }).address, "Cauayan City, Isabela");
  assert.equal(row({ address: "San Jose, Occidental Mindoro" }).address, "San Jose, Occidental Mindoro", "already city, province");
  assert.equal(row({ address: "Tuguegarao" }).address, "Tuguegarao", "an address with no comma is left alone");
  /* COURSE: every Bachelor of Science reads "B.S. IN ...", in capitals. */
  assert.equal(row({ course: "Bachelor of Science in Accountancy" }).course, "B.S. IN ACCOUNTANCY");
  assert.equal(row({ course: "Bachelor of Science Information Technology" }).course, "B.S. IN INFORMATION TECHNOLOGY");
  assert.equal(row({ course: "B.S. IN ACCOUNTANCY" }).course, "B.S. IN ACCOUNTANCY", "already in shape");
  assert.equal(row({ course: "National Certified Bookkeeper" }).course, "NATIONAL CERTIFIED BOOKKEEPER", "not a Bachelor of Science: only the capitals change");
  /* ELIGIBILITY: a shortcut gets its meaning, the program's own code is
     never repeated beside it, and the title is in capitals. */
  assert.equal(row({ program: "CSA", eligibility: "Certified Accounting System Auditor (CSA)" }).eligibility, "CERTIFIED ACCOUNTING SYSTEM AUDITOR");
  assert.equal(row({ program: "CIAS", eligibility: "Certified Internal Audit Specialist (CIAS)" }).eligibility, "CERTIFIED INTERNAL AUDIT SPECIALIST");
  assert.equal(row({ program: "CSA", eligibility: "CSA" }).eligibility, "CERTIFIED ACCOUNTING SYSTEM AUDITOR", "a shortcut is expanded to its meaning");
  assert.equal(row({ eligibility: "LPT" }).eligibility, "LICENSED PROFESSIONAL TEACHER", "a licensure shortcut too");
  assert.equal(row({ eligibility: "CPA" }).eligibility, "CERTIFIED PUBLIC ACCOUNTANT");
  assert.equal(row({ program: "NCB", eligibility: "CFAS" }).eligibility, "CERTIFIED FUNDAMENTAL ACCOUNTING SPECIALIST", "any program code in the owner's list");
  assert.equal(row({ program: "CBLP", eligibility: "National Certified Bookkeeper" }).eligibility, "NATIONAL CERTIFIED BOOKKEEPER", "a title without the code only changes its case");
  assert.equal(row({ eligibility: "(CSA)" }).eligibility, "CERTIFIED ACCOUNTING SYSTEM AUDITOR", "the code in brackets is a shortcut too");
});

test("the owner's COURSE MAP and SCHOOL MAP: every spelling reads as one standard (2026-12-18)", () => {
  const row = (extra) => intake.describe(
    Object.assign({ sourceEmail: "student@acti.ph", firstName: "Maxene", middleName: "Ortecio", lastName: "Abobo" }, extra),
    null, [], { looked: false });
  /* COURSE MAP: abbreviations, dots and long forms read one standard. */
  assert.equal(intake.courseDisplay("BSA"), "B.S. IN ACCOUNTANCY");
  assert.equal(intake.courseDisplay("B.S IN ACCOUNTANCY "), "B.S. IN ACCOUNTANCY");
  assert.equal(intake.courseDisplay("BSBA - FINANCIAL MANAGEMENT"), "BSBA - FINANCIAL MANAGEMENT");
  assert.equal(intake.courseDisplay("bsba-financial management"), "BSBA - FINANCIAL MANAGEMENT");
  assert.equal(intake.courseDisplay("Bachelor of Science in Accountancy"), "B.S. IN ACCOUNTANCY");
  /* A course outside the map keeps the B.S. IN rule and the capitals. */
  assert.equal(intake.courseDisplay("Bachelor of Science Information Technology"), "B.S. IN INFORMATION TECHNOLOGY");
  assert.equal(intake.courseDisplay("National Certified Bookkeeper"), "NATIONAL CERTIFIED BOOKKEEPER");
  /* SCHOOL MAP: the school as the map writes it; an unknown school is kept. */
  assert.equal(intake.schoolDisplay("De LaSalle Lipa"), "DE LA SALLE LIPA");
  assert.equal(intake.schoolDisplay("Unknown College"), "Unknown College");
  assert.equal(intake.addressDisplay("Any Street", "De LaSalle Lipa"), "Lipa City, Batangas");
  assert.equal(intake.addressDisplay("Purok 5, Brgy. Centro, CAUAYAN CITY, ISABELA", "Unknown College"), "Cauayan City, Isabela");
  /* The city of the map, printed "City, Province": one comma, proper case,
     Metro Manila for the places without a province, and no city invented. */
  assert.equal(intake.formatCity("Asingan Pangasinan"), "Asingan, Pangasinan");
  assert.equal(intake.formatCity("Quezon City"), "Quezon City, Metro Manila");
  assert.equal(intake.formatCity("Bacolod City, Negros Occidental"), "Bacolod City, Negros Occidental");
  assert.equal(intake.formatCity("Marawi City Lanao del Sur"), "Marawi City, Lanao del Sur");
  assert.equal(intake.formatCity("Cor. San Nicolas & Rizal Streets"), "Cor. San Nicolas & Rizal Streets");
  /* ELIGIBILITY: the Civil Service shortcuts, combos, and the typos of the form. */
  assert.equal(row({ eligibility: "CSE Professional" }).eligibility, "CIVIL SERVICE PROFESSIONAL PASSER");
  assert.equal(row({ eligibility: "CSE Sub-Professional" }).eligibility, "CIVIL SERVICE SUB-PROFESSIONAL PASSER");
  assert.equal(row({ eligibility: "CS PROFESSIONAL PASSER" }).eligibility, "CIVIL SERVICE PROFESSIONAL PASSER");
  assert.equal(row({ eligibility: "CFMS, NCB" }).eligibility, "CFMS, NATIONAL CERTIFIED BOOKKEEPER");
  assert.equal(row({ eligibility: "Certified Bookkepper" }).eligibility, "CERTIFIED BOOKKEEPER");
  assert.equal(row({ eligibility: "None" }).eligibility, "", "\"None\" is not a title");
  /* The row that reaches the poster is standardized end to end. */
  const s = row({ school: "De LaSalle Lipa", address: "Purok 1, Lipa", course: "BSA", eligibility: "CSE Professional" });
  assert.equal(s.school, "DE LA SALLE LIPA");
  assert.equal(s.address, "Lipa City, Batangas");
  assert.equal(s.course, "B.S. IN ACCOUNTANCY");
  assert.equal(s.eligibility, "CIVIL SERVICE PROFESSIONAL PASSER");
});

test("a Drive link or a Sheets link gives its id", () => {
  assert.equal(intake.driveFileId("https://drive.google.com/open?id=1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP"), "1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP");
  assert.equal(intake.driveFileId("https://drive.google.com/file/d/1Vgtf2PQmmaZg1dNQgGPixmK9LTEtzxrm/view?usp=sharing"), "1Vgtf2PQmmaZg1dNQgGPixmK9LTEtzxrm");
  assert.equal(intake.driveFileId("https://lh3.googleusercontent.com/d/1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy=w400"), "1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy");
  assert.equal(intake.driveFileId("1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy"), "", "a bare id is not a link");
  assert.equal(intake.driveFileId("not a link"), "");
  assert.equal(intake.sheetIdFrom("https://docs.google.com/spreadsheets/d/1Yzru0_T4mpLmhktmgN4D1sWKXUB6HJXdlygYGdtvMVk/edit#gid=0"), "1Yzru0_T4mpLmhktmgN4D1sWKXUB6HJXdlygYGdtvMVk");
  assert.equal(intake.sheetIdFrom("1Yzru0_T4mpLmhktmgN4D1sWKXUB6HJXdlygYGdtvMVk"), "1Yzru0_T4mpLmhktmgN4D1sWKXUB6HJXdlygYGdtvMVk");
  assert.equal(intake.sheetIdFrom("not a sheet"), "");
});

/* ---------- the INTAKE tab ---------- */

test("the FOR POSTER (THIS WEEK) tab is read back by its headers", () => {
  const line = (cells) => intake.INTAKE_HEADERS.map(h => (cells[h] === undefined ? "" : cells[h]));
  const values = [
    intake.INTAKE_HEADERS,
    line({ "SOURCE EMAIL": "castro.mpe@gmail.com", "FIRST NAME": "Mabelle Princess", "MIDDLE NAME": "N/A", "LAST NAME": "Castro",
      "FULL NAME": "Mabelle Princess Castro", COURSE: "B.S. IN ACCOUNTANCY", SCHOOL: "Divine Word College", ADDRESS: "San Jose",
      "2X2": "https://drive.google.com/open?id=1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP", CONSENT: "YES", PROGRAM: "NCB", BATCH: "153",
      "ADDED AT": "Dec 8, 2026 4:15 PM", "ADDED BY": "management@actinst.com" }),
    [],
    line({ "SOURCE EMAIL": "nobody@gmail.com", "FIRST NAME": "No", "LAST NAME": "Body", "FULL NAME": "No Body", CONSENT: "YES", PROGRAM: "NCB", BATCH: "153",
      "ADDED AT": "Dec 8, 2026 4:15 PM", "ADDED BY": "management@actinst.com",
      "TITLE NAME": "NO BODY, NCB", "PAGE ID": "1234567890", "PAGE STATUS": "Published", "LIVE URL": "https://www.acti-passers.com/p/no-body-ncb.html",
      "POSTER STATUS": "DONE", "QR STATUS": "DONE", RESULT: "PASSED", "RESULT AT": "Dec 9, 2026", "EMAIL STATUS": "SENT", "EMAIL AT": "Dec 9, 2026" })
  ];
  const parsed = intake.parseIntake(values);
  assert.equal(parsed.rows.length, 2, "the empty row is skipped");
  assert.equal(intake.INTAKE_TAB, "FOR POSTER (THIS WEEK)");
  assert.equal(intake.INTAKE_HEADERS.length, 41);
  assert.deepEqual(intake.INTAKE_HEADERS.slice(12, 18), ["PROGRAM", "BATCH", "EXAM DATE", "WEEK", "ADDED AT", "ADDED BY"]);
  assert.equal(parsed.columns.sourceEmail, 0);
  assert.equal(parsed.columns.photo, 9);
  assert.equal(parsed.columns.examDate, 14);
  assert.equal(parsed.columns.week, 15);
  assert.equal(parsed.columns.addedAt, 16);
  assert.equal(parsed.columns.addedBy, 17);
  assert.equal(parsed.columns.titleName, 18);
  assert.equal(parsed.columns.posterFileId, 23);
  assert.equal(parsed.columns.posterFileName, 24);
  assert.equal(parsed.columns.posterFolderId, 25);
  assert.equal(parsed.columns.qrFileId, 28);
  assert.equal(parsed.columns.qrStatus, 29);
  assert.equal(parsed.columns.qrPageUrl, 30);
  assert.equal(parsed.columns.result, 31);
  assert.equal(parsed.columns.grade, 32);
  assert.equal(parsed.columns.resultAt, 33);
  assert.equal(parsed.columns.certNumber, 34);
  assert.equal(parsed.columns.resultFirstName, 35);
  assert.equal(parsed.columns.resultMiddleName, 36);
  assert.equal(parsed.columns.resultLastName, 37);
  assert.equal(parsed.columns.nameDifference, 38);
  assert.equal(parsed.columns.emailAt, 40);
  const [castro, nobody] = parsed.rows;
  assert.equal(castro.row, 2);
  assert.equal(castro.addedBy, "management@actinst.com");
  assert.equal(castro.displayName, "MABELLE PRINCESS CASTRO");
  assert.equal(castro.photoFileId, "1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP");
  assert.deepEqual(castro.warnings, []);
  assert.equal(nobody.row, 4);
  assert.equal(nobody.titleName, "NO BODY, NCB");
  assert.equal(nobody.pageId, "1234567890");
  assert.equal(nobody.posterStatus, "DONE");
  assert.equal(nobody.result, "PASSED");
  assert.equal(nobody.emailStatus, "SENT");
  assert.deepEqual(nobody.warnings.map(w => w.code), ["no_photo", "no_course", "no_school", "no_address"]);
  assert.equal(nobody.blocked, true);
});

test("the same student is the same e-mail, program and batch", () => {
  const a = { sourceEmail: "Castro.MPE@gmail.com", program: "ncb", batch: "153" };
  assert.equal(intake.intakeKey(a), intake.intakeKey({ sourceEmail: "castro.mpe@gmail.com ", program: "NCB", batch: " 153" }));
  assert.notEqual(intake.intakeKey(a), intake.intakeKey({ ...a, batch: "154" }));
  const values = intake.intakeValues({ sourceEmail: "a@b.co", firstName: "Juan", lastName: "Cruz", program: "NCB", batch: 153 }, "Dec 8, 2026 4:15 PM", "x@y.z");
  assert.equal(values.length, 18);
  assert.deepEqual(values.slice(0, 4), ["a@b.co", "Juan", "", "Cruz"]);
  assert.deepEqual(values.slice(12), ["NCB", "153", "", "", "Dec 8, 2026 4:15 PM", "x@y.z"]);
});

test("EXAM DATE and WEEK of the list are kept when the list has them", () => {
  const list = intake.listFromRows([
    ["SOURCE EMAIL", "PROGRAM", "BATCH", "EXAM DATE", "WEEK", "NOTES"],
    ["a@b.co", "NCB", "153", "November 29, 2026", "48", "x"],
    ["c@d.co", "NCB", "153", "", "", ""]
  ]);
  assert.deepEqual(list.fields, { sourceEmail: 0, program: 1, batch: 2, remarks: 5 });
  assert.equal(list.rows[0].examDate, "November 29, 2026");
  assert.equal(list.rows[0].week, "48");
  assert.equal(list.rows[1].examDate, "", "a list without them gives empty cells, not an error");
  assert.equal(list.rows[1].week, "");
  assert.equal(intake.intakeValues(list.rows[0], "Dec 8, 2026 4:15 PM", "x@y.z").slice(14, 16).join("|"), "November 29, 2026|48");

  const heads = [...intake.LIST_HEADERS, "EXAM DATE", "WEEK"];
  const parsed = intake.parseIntake([heads, ["a@b.co", "Juan", "", "Cruz", "Juan Cruz", "", "", "", "", "", "YES", "", "NCB", "153", "November 29, 2026", "48"]]);
  assert.equal(parsed.columns.examDate, 14);
  assert.equal(parsed.columns.week, 15);
  assert.equal(parsed.columns.addedAt, -1, "a tab without the bookkeeping columns still reads");
  assert.equal(parsed.rows[0].examDate, "November 29, 2026");
  assert.equal(parsed.rows[0].week, "48");
  assert.equal(parsed.rows[0].addedAt, "");
});

test("a new row is written in the order of the tab's own headers", () => {
  const student = { sourceEmail: "a@b.co", firstName: "Juan", lastName: "Cruz", program: "NCB", batch: "153", examDate: "November 29, 2026", week: "48" };
  const asTab = intake.intakeRowValues([...intake.LIST_HEADERS, "EXAM DATE", "WEEK"], student, "Dec 8, 2026 4:15 PM", "x@y.z");
  assert.equal(asTab.length, 16, "the columns the tab does not have are not written");
  assert.deepEqual(asTab.slice(12), ["NCB", "153", "November 29, 2026", "48"]);

  const full = intake.intakeRowValues(intake.INTAKE_HEADERS, student, "Dec 8, 2026 4:15 PM", "x@y.z");
  assert.equal(full.length, 18, "the state columns of a new row are empty, so they are not written");
  assert.deepEqual(full.slice(12, 18), ["NCB", "153", "November 29, 2026", "48", "Dec 8, 2026 4:15 PM", "x@y.z"]);

  const other = intake.intakeRowValues(["SOURCE EMAIL", "SOMETHING ELSE", "LAST NAME", "PROGRAM", "REMARKS", "ADDED BY"], student, "Dec 8, 2026 4:15 PM", "x@y.z");
  assert.deepEqual(other, ["a@b.co", "", "Cruz", "NCB", "", "x@y.z"]);
  assert.deepEqual(intake.intakeRowValues([], student, "Dec 8, 2026 4:15 PM", "x@y.z"), []);
});

test("the result of a row of the results file: the word, or the grade against the passing grade", () => {
  assert.equal(intake.resultOf({ result: "passed" }), "PASSED");
  assert.equal(intake.resultOf({ result: "FAIL" }), "FAILED");
  assert.equal(intake.resultOf({ result: "88" }), "", "a number in the RESULT column is not a result");
  assert.equal(intake.resultOf({ grade: "88" }), "PASSED");
  assert.equal(intake.resultOf({ grade: "88%" }), "PASSED");
  assert.equal(intake.resultOf({ grade: "0.88" }), "PASSED");
  assert.equal(intake.resultOf({ grade: "74.9" }), "FAILED");
  assert.equal(intake.resultOf({ grade: "75" }), "PASSED");
  assert.equal(intake.resultOf({ grade: "80" }, 85), "FAILED", "another passing grade");
  assert.equal(intake.resultOf({ grade: "80" }, 80), "PASSED");
  assert.equal(intake.resultOf({ grade: "" }), "");
  assert.equal(intake.resultOf({ grade: "n/a" }), "");
  assert.equal(intake.resultOf({}), "");
  assert.equal(intake.resultOf(null), "");
  assert.equal(intake.PASSING_GRADE, 75);
  const m = intake.matchResults([{ line: 2, sourceEmail: "a@b.co", grade: "80" }], [{ row: 2, sourceEmail: "a@b.co", fullName: "A B", program: "NCB", batch: "153" }], { passing: 85 });
  assert.equal(m.matched[0].result, "FAILED");
  assert.equal(intake.titleNameOf({ firstName: "Mabelle Princess", middleName: "N/A", lastName: "Castro", program: "ncb" }), "MABELLE PRINCESS CASTRO, NCB");
  assert.equal(intake.pageUrl("https://www.acti-passers.com/", "MABELLE PRINCESS CASTRO, NCB"), "https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html");
  assert.equal(intake.pageSlug("ÑORA M. LÓPEZ, NCB"), "ñora-m-lópez-ncb");
  assert.equal(intake.firstNameOf({ firstName: "Mabelle Princess" }), "Mabelle Princess");
  assert.equal(intake.firstNameOf({ fullName: "Juan Dela Cruz" }), "Juan");
});

/* ---------- phase 4: the two names a certificate and an ID carry ---------- */

test("a certificate name is proper case with the middle initial, and an accent is not lost", () => {
  /* The two names of the pictures the staff sent: the certificate in proper
     case, the ID in capitals with the whole middle name. */
  assert.equal(intake.certificateName({ firstName: "KHATRISSE JOY", middleName: "UNTALAN", lastName: "ABO" }), "Khatrisse Joy U. Abo");
  assert.equal(intake.certificateName({ firstName: "NIÑA KEITH", middleName: "VILLANUEVA", lastName: "DIMAYUGA" }), "Niña Keith V. Dimayuga");
  assert.equal(intake.certificateName({ firstName: "Ma. Santina", middleName: "MALAYAS", lastName: "ABRAHAM" }), "Ma. Santina M. Abraham");
  assert.equal(intake.certificateName({ firstName: "FADLIA", middleName: "N/A", lastName: "ZACARIA" }), "Fadlia Zacaria");
  assert.equal(intake.certificateName({ firstName: "KHATRISSE JOY U.", middleName: "UNTALAN", lastName: "ABO" }), "Khatrisse Joy U. Abo", "the first-name initial and the middle-name initial print once");
  assert.equal(intake.certificateName({ firstName: "NIA KEITH V.", middleName: "VILLANUEVA", lastName: "DIMAYUGA" }), "Nia Keith V. Dimayuga");
  assert.equal(intake.certificateName({ firstName: "NORJANAH B. B.", middleName: "BANGOTE", lastName: "ALIMODING" }), "Norjanah B. Alimoding");
  assert.equal(intake.membershipFirstName({ firstName: "KHATRISSE JOY U.", middleName: "UNTALAN" }), "KHATRISSE JOY");
  assert.equal(intake.membershipFirstName({ firstName: "NORJANAH B. B.", middleName: "BANGOTE" }), "NORJANAH");
  assert.equal(intake.membershipName({ firstName: "KHATRISSE JOY U.", middleName: "UNTALAN", lastName: "ABO" }), "KHATRISSE JOY UNTALAN ABO");
  assert.equal(intake.membershipFirstName({ firstName: "MA. SANTINA MALAYAS", middleName: "MALAYAS", lastName: "ABRAHAM" }), "MA. SANTINA");
  assert.equal(intake.membershipName({ firstName: "MA. SANTINA MALAYAS", middleName: "MALAYAS", lastName: "ABRAHAM" }), "MA. SANTINA MALAYAS ABRAHAM");
  assert.equal(intake.membershipName({ firstName: "KHATRISSE JOY", middleName: "UNTALAN", lastName: "ABO" }), "KHATRISSE JOY UNTALAN ABO");
  assert.equal(intake.membershipName({ firstName: "FADLIA", middleName: "N/A", lastName: "ZACARIA" }), "FADLIA ZACARIA");
});

test("proper case rewrites a name that is all capitals or all small letters and leaves the rest alone", () => {
  assert.equal(intake.properCase("JUAN DELA CRUZ"), "Juan Dela Cruz");
  assert.equal(intake.properCase("juan dela cruz"), "Juan Dela Cruz");
  assert.equal(intake.properCase("Ma. Santina"), "Ma. Santina", "a mixed case name was written that way on purpose");
  assert.equal(intake.properCase("dela Cruz"), "dela Cruz");
  assert.equal(intake.properCase("McArthur"), "McArthur");
  assert.equal(intake.properCase("U."), "U.");
  assert.equal(intake.properCase(""), "");
});

test("a difference between the registration and the file is named, not corrected", () => {
  const reg = { firstName: "Khatrisse Joy", middleName: "UNTALAN", lastName: "Abo" };
  assert.deepEqual(intake.nameDiscrepancy(reg, { firstName: "Khatrisse Joy", middleName: "UNTALAN", lastName: "Abo" }), []);
  assert.deepEqual(intake.nameDiscrepancy(reg, { firstName: "Khatrisse Joy", middleName: "U.", lastName: "Abo" }), [],
    "an initial agrees with the whole middle name");
  const wrong = intake.nameDiscrepancy(reg, { firstName: "Khatrisse Joy", middleName: "U.", lastName: "Abbo" });
  assert.equal(wrong.length, 1);
  assert.match(wrong[0], /last name: registration "Abo", result file "Abbo"/);
  const badMiddle = intake.nameDiscrepancy(reg, { firstName: "Khatrisse Joy", middleName: "MALAYAS", lastName: "Abo" });
  assert.match(badMiddle[0], /middle name/);
  assert.deepEqual(intake.nameDiscrepancy(reg, {}), [], "a file that names nobody has nothing to disagree about");
});

/* ---------- the file a quiz is exported as ---------- */

test("a quiz export: the grade is out of its own scale, and Status is not a result", () => {
  /* The real header of the file the staff exported: no RESULT column, a
     "Grade/25.00" column, and a Status column that says "Finished". Reading
     "Finished" as the result, and the grade as a grade out of 100, put every
     student in the screen as "no result and no grade". */
  const rows = [
    ["Name", "Last name", "First name", "Email address", "Status", "Grade/25.00"],
    ["Mirabueno,Joana Marie O.", "Mirabueno", "Joana Marie O.", "mirabuenomarie@gmail.com", "Finished", "24"],
    ["Suringa,Terence Dylan O.", "Suringa", "Terence Dylan O.", "dylansuringa@gmail.com", "Finished", "16"],
    ["Abraham,Ma. Santina Malayas", "Abraham", "Ma. Santina Malayas", "mariasantinamabrahm@gmail.com", "Finished", "25"]
  ];
  const list = resultsFromRows(rows);
  assert.deepEqual(list.scales, { grade: 25 }, "the scale after the slash is the scale of the grade");
  assert.equal(list.rows[0].grade, "24");
  assert.equal(list.rows[0].gradeScale, 25);
  /* "Finished" is not PASSED, FAILED or anything that reads as one. */
  assert.equal(normalizeResult(list.rows[0].result), "");
  /* 24 out of 25 is 96%; 16 out of 25 is 64%. */
  assert.equal(resultOf(list.rows[0]), "PASSED");
  assert.equal(resultOf(list.rows[1]), "FAILED");
  assert.equal(resultOf(list.rows[2]), "PASSED");
});

test("a grade out of its own scale is shown as a percentage", () => {
  const { formatGrade } = require(path.join(ROOT, "api/_blogger.js"));
  assert.equal(formatGrade("24", 25), "96.00%", "24 out of 25");
  assert.equal(formatGrade("12", 25), "48.00%");
  assert.equal(formatGrade("88"), "88.00%", "a grade with no scale is out of 100");
  assert.equal(formatGrade("0.88"), "88.00%", "a fraction is still a fraction");
});

/* ---------- the workbook of a batch: the PASSED tab is the result ---------- */

test("a workbook is read from the PASSED tab, not from the first tab", () => {
  /* The real workbook of the institute: QUIZ 1, QUIZ 2, FINAL EXAM and a tab
     called PASSED. Reading the first tab (QUIZ 1) is what put every student on
     the screen as "no result and no grade". */
  const book = require(path.join(ROOT, "api/_xlsx.js"));
  const file = book.writeXlsx([
    { title: "QUIZ 1", rows: [["Name", "Grade/25.00"], ["Abo,Khatrisse Joy U.", "24"]] },
    { title: "QUIZ 2", rows: [["Name", "Grade/25.00"], ["Abo,Khatrisse Joy U.", "20"]] },
    { title: "PASSED", rows: [
      ["No.", "Name", "Last name", "First name", "Email address", "CERT. NO.", "GRADE", "REMARKS"],
      ["1", "Abo,Khatrisse Joy U.", "Abo", "Khatrisse Joy U.", "khatrisse26@gmail.com", "26CP10D00300", "76.83%", "PASSED"],
      ["2", "Sion,Jeromy Jeron S.", "Sion", "Jeromy Jeron S.", "jeromysion4@gmail.com", "26CP10D00322", "75.00%", "FOR CONSIDERATION"]
    ] }
  ]);
  const read = results(readBrand(file));
  assert.deepEqual(read.sheets, ["QUIZ 1", "QUIZ 2", "PASSED"]);
  assert.equal(read.picked, "PASSED", "the tab called PASSED is the one read");
  const list = resultsFromRows(read.rows);
  assert.equal(list.rows.length, 2);
  assert.equal(list.rows[0].fullName, "Abo,Khatrisse Joy U.");
  assert.equal(list.rows[0].certNumber, "26CP10D00300");
  assert.equal(list.rows[0].grade, "76.83%");
  assert.equal(resultOf(list.rows[0]), "PASSED");
  /* 75% is not below the passing mark. */
  assert.equal(resultOf(list.rows[1]), "PASSED");
});

test("a workbook with no PASSED tab is read from the tab whose header is a results header", () => {
  const book = require(path.join(ROOT, "api/_xlsx.js"));
  const file = book.writeXlsx([
    { title: "NOTES", rows: [["something", "else"], ["a", "b"]] },
    { title: "FINAL EXAM", rows: [
      ["No.", "Name", "Email address", "GRADE", "REMARKS"],
      ["1", "Castro,Mabelle Princess", "castro.mpe@gmail.com", "90", "PASSED"]
    ] }
  ]);
  const read = results(readBrand(file));
  assert.equal(read.picked, "", "no tab is called PASSED");
  assert.equal(read.sheetName, "FINAL EXAM", "the tab whose first row reads like a header is used");
  assert.equal(resultsFromRows(read.rows).rows.length, 1);
});

test("RANK is an order, not a result: it is not read, and a CSV has no tabs at all", () => {
  const book = require(path.join(ROOT, "api/_xlsx.js"));
  const rank = book.writeXlsx([
    { title: "QUIZ 1", rows: [["Name", "Grade/25.00"], ["A,B", "24"]] },
    { title: "RANK", rows: [["Name", "Email address", "GRADE"], ["A,B", "a@x.com", "88"]] }
  ]);
  /* RANK holds the order of the students, not their result. Reading it as a
     result would send a FAILED student a pass, or no mail at all. */
  assert.equal(results(readBrand(rank)).picked, "", "RANK is not read");
  assert.equal(results(readBrand(rank)).sheetName, "QUIZ 1");
  const csv = results({ filename: "results.csv", base64: Buffer.from("Name,Email address,GRADE\nA,B,a@x.com,88\n").toString("base64") });
  assert.equal(csv.kind, "csv");
  assert.deepEqual(csv.sheets, [], "a CSV has no tabs");
  assert.equal(resultsFromRows(csv.rows).rows.length, 1);
});

test("the tab of the workbook is reported, so the screen can name it", () => {
  const book = require(path.join(ROOT, "api/_xlsx.js"));
  const file = book.writeXlsx([
    { title: "QUIZ 1", rows: [["Name", "Grade/25.00"], ["A,B", "24"]] },
    { title: "PASSED", rows: [["Name", "Email address", "GRADE"], ["A,B", "a@x.com", "88"]] }
  ]);
  const report = intake.sheetReport(results(readBrand(file)));
  assert.deepEqual(report, { sheets: ["QUIZ 1", "PASSED"], sheet: "PASSED", picked: "PASSED" });
});

test("PASSED and FAILED are read together, and the columns of the two are matched by name", () => {
  /* The two tabs of the institute, with their columns in different places:
     PASSED has CERT. NO. before GRADE, FAILED has GRADE before REMARKS. */
  const book = require(path.join(ROOT, "api/_xlsx.js"));
  const file = book.writeXlsx([
    { title: "QUIZ 1", rows: [["Name", "Grade/25.00"], ["Abo,K.", "24"]] },
    { title: "PASSED", rows: [
      ["No.", "Name", "Last name", "First name", "Email address", "", "", "", "", "", "", "", "", "", "", "CERT. NO.", "GRADE", "REMARKS"],
      ["1", "Abo,Khatrisse Joy U.", "Abo", "Khatrisse Joy U.", "khatrisse26@gmail.com", "", "", "", "", "", "", "", "", "", "", "26CP10D00300", "0.7683", "PASSED"]
    ] },
    { title: "RANK", rows: [["No.", "Name", "Email address"], ["1", "Abo,Khatrisse Joy U.", "khatrisse26@gmail.com"]] },
    { title: "FAILED", rows: [
      ["No.", "Name", "Last name", "First name", "Email address", "", "", "", "", "", "", "", "", "", "", "GRADE", "REMARKS"],
      ["1", "PAGGAO,BERNARDINA V.", "PAGGAO", "BERNARDINA V.", "bernardinapaggao28@gmail.com", "", "", "", "", "", "", "", "", "", "", "0.1566", "FAILED"]
    ] }
  ]);
  const read = results(readBrand(file));
  assert.equal(read.picked, "PASSED + FAILED", "both tabs are read");
  assert.deepEqual(read.sheets, ["QUIZ 1", "PASSED", "RANK", "FAILED"]);
  const list = resultsFromRows(read.rows);
  assert.equal(list.rows.length, 2, "the passer and the failure, and nobody else");
  const passer = list.rows.find(r => r.sourceEmail === "khatrisse26@gmail.com");
  const failure = list.rows.find(r => r.sourceEmail === "bernardinapaggao28@gmail.com");
  /* The grade of FAILED is mapped into the GRADE column of PASSED, not into a
     column of its own: the real grade, not the word FAILED. */
  assert.equal(passer.grade, "0.7683");
  assert.equal(passer.certNumber, "26CP10D00300");
  assert.equal(passer.result, "PASSED");
  assert.equal(failure.grade, "0.1566");
  assert.equal(failure.result, "FAILED");
  assert.equal(resultOf(passer), "PASSED");
  assert.equal(resultOf(failure), "FAILED");
});
