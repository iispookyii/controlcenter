/* The Blogger page template and the ACTI workbook: the pure helpers of
   api/_blogger.js, checked against the real page of the blog and the real
   rows of the workbook.
   Run with:  node --test tests/*.test.js */

const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const lib = require(path.join(ROOT, "api/_blogger.js"));
const intake = require(path.join(ROOT, "api/_intake.js"));
const fx = require("./blogger-fixture.js");

const cell = (tab, row, key) => {
  const cols = lib.columns(tab[0], {
    status: ["STATUS"], password: ["PASSWORD"], photo: ["IMGUR LINK"], updatedAt: ["UPDATED AT"]
  }, "tab");
  return tab[row - 1][cols[key]];
};

/* ---------- dates ---------- */

test("dates: a Sheets serial number, a typed date and an ISO date all read the same", () => {
  assert.equal(lib.formatDate(46326), "October 31, 2026");
  assert.equal(lib.formatDate("October 31, 2026"), "October 31, 2026");
  assert.equal(lib.formatDate("2026-10-31"), "October 31, 2026");
  assert.equal(lib.formatDate("10/31/2026"), "October 31, 2026");
  assert.equal(lib.isoDate(46326), "2026-10-31");
  assert.equal(lib.formatDate("soon"), "");
  assert.equal(lib.formatDate(""), "");
  assert.equal(lib.formatDate(0), "", "an empty cell is not 1899-12-30");
});

test("dates: the default end date is two years after the start", () => {
  assert.equal(lib.formatDate(lib.addYears(46326, 2)), "October 31, 2028");
  assert.equal(lib.formatDate(lib.addYears("2024-02-29", 2)), "February 28, 2026");
  assert.equal(lib.addYears("", 2), null);
});

test("dates: every batch of the real BLOG DATES tab reads its dates", () => {
  const { rows } = lib.parseDates(fx.DATES);
  assert.deepEqual(rows.map(r => [r.program, r.batch, lib.formatDate(r.since), lib.formatDate(r.validUntil)]), [
    ["CBLP", "BATCH 09", "October 31, 2026", "October 31, 2028"],
    ["CBLP", "CBLP BATCH 09", "October 31, 2026", "October 31, 2028"],
    ["CFMA", "CFMA BATCH 66", "November 30, 2026", "November 30, 2028"],
    ["NCB", "NCB BATCH 151", "November 15, 2026", "November 15, 2028"],
    ["NCB", "NCB BATCH", "December 15, 2026", "December 15, 2028"],
    ["CBLP", "CBLP BATCH", "December 15, 2026", "December 15, 2028"]
  ]);
});

/* ---------- password ---------- */

test("password: Del123 = first three letters of the last name + last three of the membership number", () => {
  assert.equal(lib.generatePassword("ABO", "NCB-001234"), "Abo234");
  assert.equal(lib.generatePassword("DELA CRUZ", "ABC123"), "Del123");
  assert.equal(lib.generatePassword("dela cruz", "abc123"), "Del123");
  assert.equal(lib.generatePassword("BITO-ON", "12345"), "Bit345");
  assert.equal(lib.generatePassword("O'BRIEN", "X98765"), "Obr765");
  assert.equal(lib.generatePassword("MIÑOZA", "12"), "Miñ12");
  assert.equal(lib.generatePassword("", "ABC123"), "", "no last name, no password");
  assert.equal(lib.generatePassword("ABO", ""), "", "no membership number, no password");
  assert.equal(lib.generatePassword("123", "ABC123"), "", "a number is not a name");
});

test("password: nothing that could end the page script survives", () => {
  assert.equal(lib.sanitizePassword("Del123"), "Del123");
  assert.equal(lib.sanitizePassword("</script><script>alert(1)"), "scriptscriptalert1");
  assert.equal(lib.sanitizePassword("a b;c'd\"e"), "abcde");
  assert.equal(lib.sanitizePassword("x".repeat(80)).length, 40);
});

/* ---------- grade, picture ---------- */

test("grade: a fraction becomes a percentage, a written grade is kept", () => {
  assert.equal(lib.formatGrade(0.85), "85.00%");
  assert.equal(lib.formatGrade(85), "85.00%");
  assert.equal(lib.formatGrade("85%"), "85%");
  assert.equal(lib.formatGrade("Passed"), "Passed");
  assert.equal(lib.formatGrade(""), "");
  assert.equal(lib.formatGrade(0), "0.00%");
});

test("picture: every kind of Google Drive link becomes the address a page can load", () => {
  const id = "1Vgtf2PQmmaZg1dNQgGPixmK9LTEtzxrm";
  const same = `https://lh3.googleusercontent.com/d/${id}=w400`;
  for (const link of [
    same,
    `https://drive.google.com/open?id=${id}`,
    `https://drive.google.com/file/d/${id}/view?usp=sharing`,
    `https://drive.usercontent.google.com/download?id=${id}&export=view`,
    id
  ]) {
    const photo = lib.normalizePhoto(link, 400);
    assert.equal(photo.kind, "drive", link);
    assert.equal(photo.fileId, id, link);
    assert.equal(photo.url, same, link);
  }
  assert.equal(lib.normalizePhoto("https://i.imgur.com/old.png", 400).kind, "other");
  assert.equal(lib.normalizePhoto("https://i.imgur.com/old.png", 400).url, "https://i.imgur.com/old.png");
  assert.deepEqual(lib.normalizePhoto("", 400), { kind: "none", url: "", fileId: "", original: "" });
  assert.equal(lib.normalizePhoto("not a link", 400).kind, "none");
  assert.equal(lib.normalizePhoto(id, 1200).url, `https://lh3.googleusercontent.com/d/${id}=w1200`);
});

/* ---------- the page template ---------- */

test("template: what the live page shows is read back", () => {
  assert.deepEqual(lib.readPageFields(fx.TEMPLATE), {
    photo: "https://lh3.googleusercontent.com/d/1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy=w400",
    logo: "https://i.imgur.com/kcPdz7E.png",
    name: "LINY O. YSITA",
    program: "National Certified Bookkeeper",
    membershipNo: "pending",
    since: "December 15, 2026",
    validUntil: "December 15, 2028",
    dateOfMembership: "December 15, 2026",
    finalGrade: "Updating…(%)",
    password: "123123"
  });
});

test("details: picture, number, grade and password change; everything else stays", () => {
  const wanted = {
    photo: "https://lh3.googleusercontent.com/d/1Vgtf2PQmmaZg1dNQgGPixmK9LTEtzxrm=w400",
    membershipNo: "NCB-001234",
    finalGrade: "85.00%",
    password: "Del123"
  };
  const first = lib.replaceDetails(fx.TEMPLATE, wanted);
  assert.deepEqual(first.fields, ["picture", "membership number", "final grade", "password"]);
  assert.deepEqual(first.notes, []);
  const fields = lib.readPageFields(first.content);
  assert.equal(fields.photo, wanted.photo);
  assert.equal(fields.membershipNo, "NCB-001234");
  assert.equal(fields.finalGrade, "85.00%");
  assert.equal(fields.password, "Del123");
  assert.equal(fields.logo, "https://i.imgur.com/kcPdz7E.png", "the certification logo is not the student's picture");
  assert.equal(fields.name, "LINY O. YSITA");
  assert.equal(fields.since, "December 15, 2026");
  const pictureTag = first.content.match(/<img class="student-image"[^>]*>/)[0];
  assert.match(pictureTag, /style="[^"]*max-width: 240px !important/);
  /* The picture follows the shape of its own file: a poster is 1080×1350, a
     2×2 is square. The 1200×630 box that used to be forced on every picture
     put a portrait poster 185px wide on a phone with white on both sides. */
  assert.doesNotMatch(pictureTag, /aspect-ratio/, "no shape is forced on the file");
  assert.doesNotMatch(pictureTag, /object-fit/, "nothing is letterboxed into a box");
  assert.doesNotMatch(pictureTag, /\sheight=/, "the height follows the file");
  assert.match(pictureTag, /width="1200"/, "the width is only a hint while the file loads");
  assert.equal((first.content.match(/student-image/g) || []).length, 1);
  assert.equal(lib.hasCompactStudentImage(first.content), true);
  assert.equal(lib.hasPageDisplayStyle(first.content), true);
  assert.match(first.content, /font-size: clamp\(1\.2rem, 3vw, 1\.5rem\)/);

  const again = lib.replaceDetails(first.content, wanted);
  assert.deepEqual(again.fields, [], "a second run finds nothing to change");
  assert.equal(again.changed, false);
});

test("details: an empty field leaves the page as it is, and a value is escaped", () => {
  const only = lib.replaceDetails(fx.TEMPLATE, { finalGrade: "90%" });
  assert.deepEqual(only.fields, ["final grade"]);
  assert.equal(lib.readPageFields(only.content).membershipNo, "pending");
  assert.equal(lib.readPageFields(only.content).photo, lib.readPageFields(fx.TEMPLATE).photo);
  const escaped = lib.replaceDetails(fx.TEMPLATE, { membershipNo: "A<B & C" });
  assert.equal(lib.readPageFields(escaped.content).membershipNo, "A<B & C");
  assert.match(escaped.content, /<td>A&lt;B &amp; C<\/td>/);
});

test("details: the logo only moves when one is configured", () => {
  const untouched = lib.replaceDetails(fx.TEMPLATE, { finalGrade: "90%" }, { logoUrl: "" });
  assert.equal(lib.readPageFields(untouched.content).logo, "https://i.imgur.com/kcPdz7E.png");
  const moved = lib.replaceDetails(fx.TEMPLATE, { finalGrade: "90%" }, { logoUrl: "https://lh3.googleusercontent.com/d/LOGO=w96" });
  assert.deepEqual(moved.fields, ["final grade", "logo"]);
  assert.equal(lib.readPageFields(moved.content).logo, "https://lh3.googleusercontent.com/d/LOGO=w96");
  assert.equal(lib.readPageFields(moved.content).photo, lib.readPageFields(fx.TEMPLATE).photo);
});

test("details: a logo that was overwritten with the student's picture is put back", () => {
  const photo = lib.readPageFields(fx.TEMPLATE).photo;
  const broken = fx.TEMPLATE.replace(/<img id="certificationLogo"[^>]*>/,
    '<img id="certificationLogo" class="certification-logo" src="' + photo + '" alt="Certification Logo" width="1200" height="630" ' +
    'style="width: 100% !important; height: auto !important; max-width: 100% !important; object-fit: contain !important; aspect-ratio: 1200 / 630 !important; display: block !important;">');
  assert.notEqual(broken, fx.TEMPLATE);

  // Without a logo address the size is cleaned and the page says what is wrong.
  const told = lib.replaceDetails(broken, { photo }, { logoUrl: "" });
  const toldTag = told.content.match(/<img id="certificationLogo"[^>]*>/)[0];
  assert.doesNotMatch(toldTag, /\swidth=/);
  assert.doesNotMatch(toldTag, /\sheight=/);
  assert.doesNotMatch(toldTag, /object-fit|aspect-ratio|max-width/);
  assert.match(toldTag, /display: block !important;/);
  assert.ok(told.notes.some(n => /BLOGGER_LOGO_URL/.test(n)));
  assert.equal(lib.readPageFields(told.content).logo, photo, "nothing is invented");

  // With one, the logo is back and the run is idempotent.
  const fixed = lib.replaceDetails(broken, { photo }, { logoUrl: "https://i.imgur.com/kcPdz7E.png" });
  assert.ok(fixed.fields.includes("logo"));
  assert.deepEqual(fixed.notes, []);
  assert.equal(lib.readPageFields(fixed.content).logo, "https://i.imgur.com/kcPdz7E.png");
  assert.equal(lib.readPageFields(fixed.content).photo, photo);
  const again = lib.replaceDetails(fixed.content, { photo }, { logoUrl: "https://i.imgur.com/kcPdz7E.png" });
  assert.equal(again.changed, false);

  // A page whose logo is fine is left exactly as it is.
  const normal = lib.replaceDetails(fx.TEMPLATE, { photo }, { logoUrl: "" });
  assert.equal(normal.content.match(/<img id="certificationLogo"[^>]*>/)[0], fx.TEMPLATE.match(/<img id="certificationLogo"[^>]*>/)[0]);
});

test("photos: two links are the same picture when they are the same Drive file", () => {
  assert.equal(lib.samePhoto("https://lh3.googleusercontent.com/d/1ABCdefGHIJ=w400", "https://lh3.googleusercontent.com/d/1ABCdefGHIJ=w1200"), true);
  assert.equal(lib.samePhoto("https://drive.google.com/file/d/1ABCdefGHIJ/view", "https://lh3.googleusercontent.com/d/1ABCdefGHIJ=w400"), true);
  assert.equal(lib.samePhoto("https://i.imgur.com/a.png", "https://i.imgur.com/a.png"), true);
  assert.equal(lib.samePhoto("https://lh3.googleusercontent.com/d/1ABCdefGHIJ=w400", "https://lh3.googleusercontent.com/d/1XYZuvwRST=w400"), false);
  assert.equal(lib.samePhoto("https://i.imgur.com/a.png", "https://i.imgur.com/b.png"), false);
  assert.equal(lib.samePhoto("", "https://lh3.googleusercontent.com/d/1ABCdefGHIJ=w400"), false);
  assert.equal(lib.samePhoto("https://lh3.googleusercontent.com/d/1ABCdefGHIJ=w400", ""), false);
});

test("details: a logo that shows the student's picture under another width is put back too", () => {
  const photo = "https://lh3.googleusercontent.com/d/1NEWFILE0000000000000000=w400";
  const broken = fx.TEMPLATE.replace(/(<img id="certificationLogo"[^>]*src=")[^"]*(")/, "$1" + photo.replace("=w400", "=w1200") + "$2");
  assert.notEqual(broken, fx.TEMPLATE);
  const fixed = lib.replaceDetails(broken, { photo }, { logoUrl: "https://i.imgur.com/kcPdz7E.png" });
  assert.ok(fixed.fields.includes("logo"));
  assert.equal(lib.readPageFields(fixed.content).logo, "https://i.imgur.com/kcPdz7E.png");
  assert.equal(lib.readPageFields(fixed.content).photo, photo);
});

test("details: a page without the student picture says so instead of failing", () => {
  const result = lib.replaceDetails("<html><body>plain</body></html>", { photo: "https://x/y=w400", finalGrade: "90%" });
  assert.deepEqual(result.fields, ["page title size"]);
  assert.deepEqual(result.notes, ["no student picture on the page", "no FINAL GRADE on the page"]);
});

test("dates: SINCE, VALID UNTIL and DATE OF MEMBERSHIP change together", () => {
  const first = lib.replaceDates(fx.TEMPLATE, "October 31, 2026", "October 31, 2028");
  assert.deepEqual(first.fields, ["SINCE", "VALID UNTIL", "DATE OF MEMBERSHIP"]);
  const fields = lib.readPageFields(first.content);
  assert.equal(fields.since, "October 31, 2026");
  assert.equal(fields.validUntil, "October 31, 2028");
  assert.equal(fields.dateOfMembership, "October 31, 2026");
  assert.equal(fields.membershipNo, "pending", "the other cells are not touched");
  assert.deepEqual(lib.replaceDates(first.content, "October 31, 2026", "October 31, 2028").fields, []);
});

test("page payload: only what Blogger accepts on an update", () => {
  const page = fx.page("3876164650486634502", "KHATRISSE JOY U. ABO, CBLP");
  assert.deepEqual(lib.pagePayload(page, "<p>new</p>"), { title: "KHATRISSE JOY U. ABO, CBLP", content: "<p>new</p>" });
});

/* ---------- the tabs ---------- */

test("tabs: the columns are found by their header, blank lines are skipped", () => {
  const updates = lib.parseUpdates(fx.UPDATES);
  assert.deepEqual(updates.columns, {
    email: 0, program: 1, fullName: 2, lastName: 3, photo: 4, membershipNo: 5, finalGrade: 6,
    password: 7, pageId: 8, pageStatus: 9, status: 10, updatedAt: 11
  });
  assert.deepEqual(updates.rows.map(r => r.row), [2, 3, 4, 5, 6, 8]);
  assert.equal(updates.rows[1].finalGrade, 0.85, "a grade typed as 85% stays a number in the sheet");
  assert.equal(updates.rows[3].lastName, "", "ANGIE MAE P. ROMANDA has no last name in the sheet");
  assert.deepEqual(lib.parsePages(fx.PAGES).rows.map(r => r.row), [2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(lib.parseStudents(fx.STUDENTS).rows.map(r => r.row), [2, 3, 4, 5, 6]);
  assert.equal(lib.parseSettings(fx.SETTINGS).MEMBERSHIP_PASSWORD, "123123");
});

test("tabs: a renamed header is reported, not guessed", () => {
  const broken = fx.UPDATES.map(r => r.slice());
  broken[0][5] = "MEMBERSHIP ID";
  assert.throws(() => lib.parseUpdates(broken), (e) => e.code === "missing_column" && /MEMBERSHIP NO/.test(e.message));
  const renamed = fx.DATES.map(r => r.slice());
  renamed[0][2] = "START";
  assert.throws(() => lib.parseDates(renamed), (e) => e.code === "missing_column" && /SINCE/.test(e.message));
  const alias = fx.UPDATES.map(r => r.slice());
  alias[0][5] = "CERT NO";
  assert.equal(lib.parseUpdates(alias).columns.membershipNo, 5, "a known alternative name is accepted");
  const noted = fx.DATES.map(r => r.slice());
  noted[0][2] = "SINCE OF MEMBERSHIP";
  assert.equal(lib.parseDates(noted).columns.since, 2, "a header with a note in parentheses still matches");
});

test("cells: a write goes to the column of the header", () => {
  const cols = lib.parseUpdates(fx.UPDATES).columns;
  assert.equal(lib.cellRange("BLOG UPDATES", cols, 5, "status"), "'BLOG UPDATES'!K5");
  assert.equal(lib.cellRange("BLOG UPDATES", cols, 5, "password"), "'BLOG UPDATES'!H5");
  assert.equal(lib.cellRange("BLOG UPDATES", cols, 5, "nope"), "");
  assert.equal(lib.colLetter(0), "A");
  assert.equal(lib.colLetter(25), "Z");
  assert.equal(lib.colLetter(26), "AA");
});

test("plan: pending skips what is already UPDATED; a row without a Page ID is counted", () => {
  const { rows } = lib.parseUpdates(fx.UPDATES);
  const pending = lib.planDetails(rows, { mode: "pending" });
  assert.deepEqual(pending.plan.map(r => r.row), [2, 3, 5, 8], "row 4 is UPDATED, row 6 has no Page ID");
  assert.equal(pending.skipped, 1);
  assert.deepEqual(lib.planDetails(rows, { mode: "all" }).plan.map(r => r.row), [2, 3, 4, 5, 8]);
  assert.deepEqual(lib.planDetails(rows, { mode: "pending", cursor: 3 }).plan.map(r => r.row), [5, 8]);
  assert.deepEqual(lib.planDetails(rows, { mode: "pending", only: [4, 8] }).plan.map(r => r.row), [4, 8],
    "a chosen row runs even when it is marked UPDATED");
});

test("plan: what a row still needs", () => {
  assert.deepEqual(lib.missingFields({ photo: "", membershipNo: "", finalGrade: "", password: "" }),
    ["photo", "membership number", "final grade", "password"]);
  assert.deepEqual(lib.missingFields({ photo: "x", membershipNo: "1", finalGrade: 0, password: "Abo123" }), []);
});

/* ---------- which pages a batch covers ---------- */

/* The real BLOG DATES tab (program, batch) and the real GROUPS of PROGRAM */
const REAL_DATES = [
  ["CBLP", "BATCH 09"], ["CBLP", "CBLP BATCH 09"], ["CIAS", "CIAS BATCH 45"], ["CPS", "CPS BATCH 38"],
  ["CFAS", "CFAS BATCH 01"], ["CFRS", "CFRS BATCH 22"], ["CJB", "CJB BATCH 25"], ["NCB", "NCB BATCH 151"],
  ["CFMA", "CFMA BATCH 66"], ["CAS", "CAS BATCH 59"], ["CTP", "CTP BATCH 60"], ["CSA", "CSA BATCH 17"],
  ["NCB", "NCB BATCH 152"], ["CBLP", "CBLP BATCH"], ["CIAS", "CIAS BATCH"], ["CPS", "CPS BATCH"],
  ["CJB", "CJB BATCH"], ["CFAS", "CFAS BATCH"], ["CFAS", "CFAS BATCH 02"], ["CPS", "CPS BATCH 40"],
  ["CFRS", "CFRS BATCH"], ["NCB", "NCB BATCH"]
];
const REAL_GROUPS = {
  "CAS BATCH": 24, "CBLP BATCH": 31, "CFAS BATCH": 2, "CFAS BATCH 02": 14, "CFMA BATCH": 31,
  "CFRS BATCH": 13, "CIAS BATCH": 56, "CJB BATCH": 15, "CPS BATCH": 44, "CPS BATCH 40": 1,
  "CSA BATCH 17": 28, "CTP BATCH": 20, "NCB BATCH": 238
};

test("batches: every student of PROGRAM lands on exactly one batch of BLOG DATES", () => {
  const dateRows = REAL_DATES.map(([program, batch], i) => ({ row: i + 2, program, batch }));
  const students = [];
  const pages = [];
  for (const [group, count] of Object.entries(REAL_GROUPS)) {
    const program = group.split(" ")[0];
    for (let i = 0; i < count; i++) {
      const email = `${group.replace(/\s+/g, "").toLowerCase()}${i}@example.com`;
      students.push({ email, group });
      pages.push({ pageId: `${group}-${i}`, title: `STUDENT ${i}, ${program}`, email, program, url: "" });
    }
  }
  const byEmail = lib.studentsByEmail(students);
  const expected = {
    "CBLP|BATCH 09": 0, "CBLP|CBLP BATCH 09": 0, "CBLP|CBLP BATCH": 31,
    "CIAS|CIAS BATCH 45": 0, "CIAS|CIAS BATCH": 56,
    "CPS|CPS BATCH 38": 0, "CPS|CPS BATCH": 44, "CPS|CPS BATCH 40": 1,
    "CFAS|CFAS BATCH 01": 0, "CFAS|CFAS BATCH": 2, "CFAS|CFAS BATCH 02": 14,
    "CFRS|CFRS BATCH 22": 0, "CFRS|CFRS BATCH": 13,
    "CJB|CJB BATCH 25": 0, "CJB|CJB BATCH": 15,
    "NCB|NCB BATCH 151": 0, "NCB|NCB BATCH 152": 0, "NCB|NCB BATCH": 238,
    "CFMA|CFMA BATCH 66": 31, "CAS|CAS BATCH 59": 24, "CTP|CTP BATCH 60": 20, "CSA|CSA BATCH 17": 28
  };
  const seen = new Map();
  for (const d of dateRows) {
    const m = lib.matchPages(d, pages, byEmail, dateRows);
    assert.equal(m.matched.length, expected[`${d.program}|${d.batch}`], `${d.program} ${d.batch}`);
    assert.equal(m.unknown.length, 0, `${d.program} ${d.batch}: every page of the program has a batch`);
    for (const p of m.matched) {
      assert.equal(seen.has(p.pageId), false, `${p.pageId} is claimed twice`);
      seen.set(p.pageId, `${d.program} ${d.batch}`);
    }
  }
  assert.equal(seen.size, 517);
  assert.equal(lib.matchPages(dateRows[0], pages, byEmail, dateRows).matched[0], undefined);
});

test("batches: the plain name never lands on the older numbered batch", () => {
  const dateRows = [
    { row: 2, program: "NCB", batch: "NCB BATCH 151" },
    { row: 3, program: "NCB", batch: "NCB BATCH" }
  ];
  const pages = [{ pageId: "p1", title: "ROSE MAY G. DONAN, NCB", email: "a@example.com", program: "NCB", url: "" }];
  const byEmail = lib.studentsByEmail([{ email: "a@example.com", group: "NCB BATCH" }]);
  assert.equal(lib.matchPages(dateRows[0], pages, byEmail, dateRows).matched.length, 0);
  assert.equal(lib.matchPages(dateRows[1], pages, byEmail, dateRows).matched.length, 1);
  // without a row for the plain name, "NCB BATCH" is the numbered one
  assert.equal(lib.matchPages(dateRows[0], pages, byEmail, [dateRows[0]]).matched[0].match, "numbered");
});

test("batches: a page whose title carries the batch is only used when asked for", () => {
  const dateRows = [
    { row: 2, program: "CBLP", batch: "BATCH 09" },
    { row: 3, program: "CBLP", batch: "CBLP BATCH 09" }
  ];
  const pages = [{ pageId: "p1", title: "MARK ANGELO CBLP BATCH 09 M. CASTILLO", email: "mark@example.com", program: "CBLP", url: "" }];
  const byEmail = lib.studentsByEmail([]);
  assert.equal(lib.matchPages(dateRows[1], pages, byEmail, dateRows).unknown.length, 1);
  const owner = lib.assignByTitle(pages, dateRows);
  assert.equal(owner.get("p1"), 3, "the longer batch name owns the page");
  assert.equal(lib.matchPages(dateRows[1], pages, byEmail, dateRows, { byTitle: owner }).matched[0].match, "title");
  assert.equal(lib.matchPages(dateRows[0], pages, byEmail, dateRows, { byTitle: owner }).matched.length, 0);
});

/* ---------- pictures in a Drive folder ---------- */

test("photos: a file is paired with a student only when there is no doubt", () => {
  const rows = [
    { row: 2, fullName: "KHATRISSE JOY U. ABO", lastName: "ABO" },
    { row: 3, fullName: "HANNY JOY R. AGUILA", lastName: "AGUILA" },
    { row: 4, fullName: "BAI JASMERAH V. ALI", lastName: "ALI" },
    { row: 5, fullName: "ANGIE MAE P. ROMANDA", lastName: "ROMANDA" },
    { row: 6, fullName: "FRANCIA P. ABIERA", lastName: "ABIERA" },
    { row: 7, fullName: "JUN MARK DELA CRUZ", lastName: "DELA CRUZ" }
  ];
  const files = [
    { id: "f1", name: "ABO, KHATRISSE JOY U.JPG" },
    { id: "f2", name: "AGUILA_HANNY_JOY_2x2.png" },
    { id: "f3", name: "ALI BAI JASMERAH (1).jpg" },
    { id: "f4", name: "ROMANDA ANGIE MAE.jpg" },
    { id: "f5", name: "ABIERA FRANCIA.jpeg" },
    { id: "f6", name: "DELA CRUZ JUN MARK.jpg" },
    { id: "f7", name: "ABIERA.jpg" },       // fits two students
    { id: "f8", name: "someone-else.jpg" }
  ];
  const m = lib.matchPhotos(rows, files);
  const byRow = new Map(m.matches.map(x => [x.row.row, x]));
  assert.deepEqual([...byRow.keys()], [2, 3, 4, 5, 7]);
  assert.equal(byRow.get(2).how, "exact");
  assert.equal(byRow.get(3).how, "contains", "AGUILA_HANNY_JOY_2x2 carries the first name too");
  assert.equal(byRow.get(4).file.id, "f3");
  assert.equal(byRow.get(7).file.id, "f6", "a compound surname keeps its order");
  assert.deepEqual(m.ambiguous.map(x => x.row.row), [6], "ABIERA.jpg fits both ABIERA and DELA CRUZ");
  assert.deepEqual(m.ambiguous[0].files.map(f => f.id), ["f5", "f7"]);
  assert.deepEqual(m.rowsWithoutFile, []);
  assert.deepEqual(m.unmatchedFiles.map(f => f.id), ["f8"]);
});

test("photos: a picture marked not to post is never paired, and a short name is not a match", () => {
  const rows = [
    { row: 2, fullName: "LINY O. YSITA", lastName: "YSITA" },
    { row: 3, fullName: "ANNA ALIMOZAMAN", lastName: "ALIMOZAMAN" },
    { row: 4, fullName: "FLORIAN BALDEVIA", lastName: "BALDEVIA" }
  ];
  const files = [
    { id: "f1", name: "LINY.jpg", folder: "BATCH 153" },
    { id: "f2", name: "ALIMOZAMAN, ANNA - DONT POST.jpg" },
    { id: "f3", name: "BALDEVIA, SIR FLORIAN - Don't post.jpg" },
    { id: "f4", name: "YSITA, LINY.jpg", folder: "BATCH 153" }
  ];
  const m = lib.matchPhotos(rows, files);
  assert.deepEqual(m.matches.map(x => [x.row.row, x.file.id, x.file.folder]), [[2, "f4", "BATCH 153"]]);
  assert.deepEqual(m.skippedFiles.map(f => f.id), ["f2", "f3"]);
  assert.deepEqual(m.unmatchedFiles.map(f => f.id), ["f1"]);
  assert.deepEqual(m.rowsWithoutFile.map(r => r.row), [3, 4]);
  assert.equal(lib.noPostFile("ALIMOZAMAN, ANNA - DONT POST.jpg"), true);
  assert.equal(lib.noPostFile("Dela Cruz, Jun Mark - do not post.png"), true);
  assert.equal(lib.noPostFile("HINDI IPOST - REYES, JUAN.jpg"), true);
  assert.equal(lib.noPostFile("POST, ANNA.jpg"), false);
  assert.equal(lib.noPostFile("YSITA, LINY.jpg"), false);
});

test("photos: the name forms a picture may carry", () => {
  assert.deepEqual(lib.photoCandidates({ fullName: "KHATRISSE JOY U. ABO", lastName: "ABO" }),
    ["KHATRISSEJOYUABO", "ABOKHATRISSEJOYU", "ABOKHATRISSE", "ABO"]);
  assert.deepEqual(lib.photoCandidates({ fullName: "JUN MARK DELA CRUZ", lastName: "DELA CRUZ" }),
    ["JUNMARKDELACRUZ", "DELACRUZJUNMARK", "DELACRUZJUN", "DELACRUZ"]);
  assert.deepEqual(lib.photoCandidates({ fullName: "ANGIE MAE P. ROMANDA", lastName: "" }), ["ANGIEMAEPROMANDA"]);
  assert.equal(lib.fileBase("ABO, KHATRISSE (2).JPG"), "ABO KHATRISSE");
  assert.equal(lib.fileBase("no-extension"), "NO EXTENSION");
});

/* ---------- a new batch ---------- */

test("a new batch: the BLOG DATES row of a program and batch", () => {
  const rows = lib.parseDates(fx.DATES).rows;
  const batchOf = (program, batch) => (lib.dateRowFor(program, batch, rows) || {}).batch;
  assert.equal(batchOf("CBLP", "CBLP BATCH 09"), "CBLP BATCH 09");
  assert.equal(batchOf("CBLP", "BATCH 09"), "BATCH 09", "the row that says exactly that");
  assert.equal(batchOf("CBLP", "09"), "BATCH 09", "a bare number is the batch of that program");
  assert.equal(batchOf("cblp", "CBLP BATCH"), "CBLP BATCH");
  assert.equal(batchOf("CBLP", "10"), "CBLP BATCH", "a batch that is not listed yet takes the row without a number");
  assert.equal(batchOf("NCB", "151"), "NCB BATCH 151");
  assert.equal(batchOf("NCB", "NCB BATCH 151"), "NCB BATCH 151");
  assert.equal(batchOf("NCB", "153"), "NCB BATCH", "the next batch of the program");
  assert.equal(batchOf("NCB", "NCB BATCH 153"), "NCB BATCH");
  assert.equal(batchOf("NCB", "BATCH 153"), "NCB BATCH");
  assert.equal(batchOf("NCB", ""), "NCB BATCH");
  assert.equal(batchOf("NCB", "150"), undefined, "an older batch does not take the dates of the next one");
  assert.equal(batchOf("CFMA", "66"), "CFMA BATCH 66");
  assert.equal(batchOf("CPS", "38"), undefined, "a program that is not in the tab");
  assert.equal(lib.dateRowFor("", "153", rows), null);
  assert.equal(lib.dateRowFor("NCB", "153", []), null);

  assert.equal(lib.batchNumber("NCB BATCH 153"), "153");
  assert.equal(lib.batchNumber("BATCH 09"), "9");
  assert.equal(lib.batchNumber("CBLP BATCH 09 (46371)"), "9");
  assert.equal(lib.batchNumber("NCB BATCH"), "");
  assert.equal(lib.sameBatch("153", "NCB BATCH 153"), true);
  assert.equal(lib.sameBatch("BATCH 09", "CBLP BATCH 09"), true);
  assert.equal(lib.sameBatch("NCB BATCH", "NCB BATCH"), true);
  assert.equal(lib.sameBatch("NCB BATCH", "NCB BATCH 153"), false);
  assert.equal(lib.sameBatch("153", "NCB BATCH 151"), false);
  assert.equal(lib.sameBatch("09", "CBLP BATCH 10"), false);
  assert.equal(lib.sameBatch("", ""), true);
});

test("Notice of Rating download button is removed from existing and newly generated pages", () => {
  const button = '<button class="download-button" id="downloadBtn" onclick="downloadNotice()">DOWNLOAD NOTICE OF RATING</button>';
  const legacy = fx.TEMPLATE.replace('  <p class="validity-note">', "  " + button + '\n  <p class="validity-note">');
  assert.notEqual(legacy, fx.TEMPLATE);

  const refreshed = lib.replaceDetails(legacy, {});
  assert.ok(refreshed.fields.includes("Notice of Rating button"));
  assert.doesNotMatch(refreshed.content, /DOWNLOAD NOTICE OF RATING|id="downloadBtn"|class="download-button"/i);
  const again = lib.replaceDetails(refreshed.content, {});
  assert.equal(again.changed, false, "removal is idempotent");

  const made = lib.newPageContent({ name: "TEST STUDENT" }, { template: legacy });
  assert.doesNotMatch(made.content, /DOWNLOAD NOTICE OF RATING|id="downloadBtn"|class="download-button"/i);
});

test("a new batch: the content of a new page starts from the template", () => {
  assert.equal(lib.PAGE_TEMPLATE, fx.TEMPLATE, "the built-in template is the page template of the blog");
  const made = lib.newPageContent({
    photo: "https://lh3.googleusercontent.com/d/1abc=w400",
    name: "MABELLE PRINCESS CASTRO",
    programName: "National Certified Bookkeeper",
    membershipNo: "pending",
    finalGrade: "88.00%",
    password: "123123",
    since: "December 15, 2026",
    until: "December 15, 2028"
  });
  assert.deepEqual(made.notes, []);
  const fields = lib.readPageFields(made.content);
  assert.equal(fields.photo, "https://lh3.googleusercontent.com/d/1abc=w400");
  assert.equal(fields.logo, "https://i.imgur.com/kcPdz7E.png");
  assert.equal(fields.name, "MABELLE PRINCESS CASTRO");
  assert.equal(fields.program, "National Certified Bookkeeper");
  assert.equal(fields.membershipNo, "pending");
  assert.equal(fields.finalGrade, "88.00%");
  assert.equal(fields.password, "123123");
  assert.equal(fields.since, "December 15, 2026");
  assert.equal(fields.validUntil, "December 15, 2028");
  assert.equal(fields.dateOfMembership, "December 15, 2026");

  const blank = lib.newPageContent({ name: "NO BODY" });
  assert.equal(lib.readPageFields(blank.content).photo, lib.BLANK_IMAGE);
  assert.equal(lib.readPageFields(blank.content).membershipNo, "pending", "the template says pending");
  assert.equal(lib.readPageFields(blank.content).finalGrade, "Updating…(%)");

  const other = lib.newPageContent({ name: "ROSE MAY DONAN", since: "January 1, 2027" }, { template: "<p>no cells here</p>" });
  assert.equal(other.content, "<p>no cells here</p>");
  assert.deepEqual(other.notes, ["no student picture on the template", "no NAME on the template", "no SINCE on the template", "no DATE OF MEMBERSHIP on the template"]);

  assert.equal(lib.DEFAULT_QR_FOLDER_ID, "135kJ6uzuOXWnLm6hi2FHzJAFOoVI6CT5");
  assert.equal(lib.DEFAULT_QR_SIZE, 600);
});

test("a new batch: a cell is set by its label, and only by its label", () => {
  const set = lib.setCell(fx.TEMPLATE, "NAME", "ROSE MAY DONAN");
  assert.equal(set.changed, true);
  assert.equal(set.found, true);
  assert.equal(lib.readPageFields(set.content).name, "ROSE MAY DONAN");
  assert.equal(lib.readPageFields(set.content).program, "National Certified Bookkeeper");
  const same = lib.setCell(set.content, "NAME", "ROSE MAY DONAN");
  assert.equal(same.changed, false);
  const missing = lib.setCell(fx.TEMPLATE, "NOT A LABEL", "x");
  assert.equal(missing.found, false);
  assert.equal(missing.content, fx.TEMPLATE);
  const escaped = lib.setCell(fx.TEMPLATE, "NAME", "A & B <C>");
  assert.equal(lib.readPageFields(escaped.content).name, "A & B <C>");
});

test("photos: a poster uploaded again is the newer file of that name, not a doubt", () => {
  const rows = [{ row: 2, fullName: "MABELLE PRINCESS CASTRO", lastName: "CASTRO" }];
  /* The same name twice is one person uploaded twice. The newer copy is what
     she looks like now; the older one is what she was. */
  const files = [
    { id: "old", name: "CASTRO.png", modifiedTime: "2026-12-01T09:00:00.000Z" },
    { id: "new", name: "CASTRO.png", modifiedTime: "2026-12-11T15:30:00.000Z" }
  ];
  const m = lib.matchPhotos(rows, files);
  assert.deepEqual(m.matches.map(x => [x.row.row, x.file.id]), [[2, "new"]]);
  assert.deepEqual(m.ambiguous, []);
  assert.deepEqual(m.replaced.map(f => [f.id, f.replacedBy.id]), [["old", "new"]]);
});

test("photos: a re-upload is one option, two different names are still a question", () => {
  /* The same name twice means a re-upload: it comes back as one file, the
     newer one. Two different names that both fit are still left for the
     staff: nothing is guessed. */
  const rows = [{ row: 2, fullName: "FRANCIA P. ABIERA", lastName: "ABIERA" }];
  const files = [
    { id: "a1", name: "ABIERA.jpg", modifiedTime: "2026-12-01T09:00:00.000Z" },
    { id: "a2", name: "ABIERA.jpg", modifiedTime: "2026-12-02T09:00:00.000Z" },
    { id: "a3", name: "ABIERA FRANCIA.jpeg", modifiedTime: "2026-12-03T09:00:00.000Z" }
  ];
  const m = lib.matchPhotos(rows, files);
  assert.deepEqual(m.matches, []);
  assert.equal(m.ambiguous.length, 1);
  assert.deepEqual(m.ambiguous[0].files.map(f => f.id).sort(), ["a2", "a3"], "the older copy of the same name is not offered twice");
  assert.deepEqual(m.replaced.map(f => [f.id, f.replacedBy.id]), [["a1", "a2"]]);
});

/* ---------- the incident of 2026-12-13: one folder, two batches ----------

   The scan of a program folder walks the batch folders inside it. The copy of
   a poster that an older batch kept must not answer for the student when the
   newer export sits one folder down: the newest upload is the picture, and
   its name may have kept one initial more than the next export did. */

test("photos: an older batch copy never wins over the newer export, initial or not", () => {
  const rows = [
    { row: 2, fullName: "KHATRISSE JOY U. ABO", lastName: "ABO" },
    { row: 20, fullName: "JOANA MARIE O. MIRABUENO", lastName: "MIRABUENO" }
  ];
  /* Exactly the files of Drive: CBLP BATCH 09 (Oct 22) spells the middle
     initial the way the roster does; BATCH 10 (Dec 4) leaves it out. */
  const files = [
    { id: "b09abo", name: "ABO, KHATRISSE JOY U..jpg", folder: "CBLP BATCH 09", modifiedTime: "2026-10-22T11:56:12.199Z" },
    { id: "b10abo", name: "ABO, KHATRISSE JOY.jpg", folder: "BATCH 10", modifiedTime: "2026-12-04T08:36:44.985Z" },
    { id: "b09mira", name: "MIRABUENO, JOANA MARIE O..jpg", folder: "CBLP BATCH 09", modifiedTime: "2026-10-22T11:58:57.822Z" },
    { id: "b10mira", name: "MIRABUENO, JOANA MARIE.jpg", folder: "BATCH 10", modifiedTime: "2026-12-04T08:36:45.778Z" }
  ];
  const m = lib.matchPhotos(rows, files);
  assert.deepEqual(m.matches.map(x => [x.row.row, x.file.id]), [[2, "b10abo"], [20, "b10mira"]]);
  assert.deepEqual(m.ambiguous, [], "one student, one poster: no question to answer");
  /* Both older copies are reported, with the file that stands for them. */
  assert.deepEqual(m.replaced.map(f => [f.id, f.replacedBy.id]).sort(),
    [["b09abo", "b10abo"], ["b09mira", "b10mira"]]);
  /* Nothing is left over: the newer file answered for its student. */
  assert.deepEqual(m.unmatchedFiles.map(f => f.id).sort(), ["b09abo", "b09mira"]);
});

test("photos: the newest export is the answer even when the older file is listed first", () => {
  const rows = [{ row: 2, fullName: "KHATRISSE JOY U. ABO", lastName: "ABO" }];
  const files = [
    { id: "old", name: "ABO, KHATRISSE JOY U..jpg", modifiedTime: "2026-10-22T11:56:12.199Z" },
    { id: "new", name: "ABO KHATRISSE JOY.jpg", modifiedTime: "2026-12-04T08:36:44.985Z" }
  ];
  const m = lib.matchPhotos(rows, files);
  assert.deepEqual(m.matches.map(x => [x.row.row, x.file.id]), [[2, "new"]]);
  assert.deepEqual(m.replaced.map(f => [f.id, f.replacedBy.id]), [["old", "new"]]);
});

test("photos: a name that differs by a whole given name is not folded away", () => {
  /* "ABO KHATRISSE" and "ABO KHATRISSE JOY" are not one export of the other:
     a whole word was added, so nothing is called a re-upload of it. */
  const rows = [{ row: 2, fullName: "KHATRISSE JOY U. ABO", lastName: "ABO" }];
  const files = [
    { id: "short", name: "ABO, KHATRISSE.jpg", modifiedTime: "2026-12-01T09:00:00.000Z" },
    { id: "long", name: "ABO, KHATRISSE JOY.jpg", modifiedTime: "2026-12-04T09:00:00.000Z" }
  ];
  const m = lib.matchPhotos(rows, files);
  assert.deepEqual(m.replaced, [], "one is not called the older copy of the other");
  assert.equal(m.unmatchedFiles.map(f => f.id).includes("long"), true, "the other file is listed apart");
});

test("photos: a re-upload without an initial is one person, not two", () => {
  const rows = [{ row: 2, fullName: "JOANA MARIE O. MIRABUENO", lastName: "MIRABUENO" }];
  const files = [
    { id: "with", name: "MIRABUENO, JOANA MARIE O..jpg", modifiedTime: "2026-10-22T11:58:57.822Z" },
    { id: "without", name: "MIRABUENO, JOANA MARIE.jpg", modifiedTime: "2026-12-04T08:36:45.778Z" }
  ];
  const m = lib.matchPhotos(rows, files);
  assert.deepEqual(m.matches.map(x => [x.row.row, x.file.id]), [[2, "without"]]);
  assert.deepEqual(m.replaced.map(f => [f.id, f.replacedBy.id]), [["with", "without"]]);
});

test("photos: a surname on its own is never folded onto a name with initials", () => {
  /* "ABO" could be anyone called Abo; it is not the same student as "ABO U"
     and must not be the file that answers for her. */
  assert.equal(lib.sameNameButInitial("ABO", "ABO U"), false);
  assert.equal(lib.sameNameButInitial("ABO KHATRISSE JOY", "ABO KHATRISSE JOY U"), true);
  assert.equal(lib.sameNameButInitial("ABO KHATRISSE JOY U", "ABO KHATRISSE JOY"), true);
  assert.equal(lib.sameNameButInitial("ABO KHATRISSE", "ABO KHATRISSE JOY"), false);
  assert.equal(lib.sameNameButInitial("ABO KHATRISSE JOY", "ABO KHATRISSE JOY M"), true, "a trailing middle initial is the same person");
});
