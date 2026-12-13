/* ==========================================================================
   CONTROL CENTER — Blogger pages: the ACTI workbook and the page template

   Pure helpers only (no network, no database), so they can be tested.

   The Apps Script "ACTI CONTROL CENTER" kept everything in one workbook
   ("ACTI INTAKE PHASE 1", owned by actiinc2021@gmail.com). The module works
   on the same tabs, in "ACTI BLOGGER WORKBOOK": the copy that
   management@actinst.com owns, so the students' data is no longer on a
   public link. The form or script that adds students to BLOG UPDATES has to
   write to the copy.

     BLOG UPDATES   one row per page whose details are pushed to Blogger
                    EMAIL, PROGRAM, FULL NAME, LAST NAME, IMGUR LINK,
                    MEMBERSHIP NO, FINAL GRADE, PASSWORD, PAGE ID,
                    PAGE STATUS, STATUS, UPDATED AT
     BLOG DATES     one row per program + batch
                    PROGRAM, BATCH, SINCE (DATE OF MEMBERSHIP), VALID UNTIL,
                    NOTE, UPDATED BY, UPDATED AT, PAGES UPDATED
     FOR BLOGGER    every page of the blog
                    TITLE NAME, FULL NAME, PAGE STATUS, PAGE ID, LIVE URL,
                    EMAIL, PROGRAM, RESULT
     PROGRAM        the students of the current batches (their GROUPS cell is
                    the batch a page belongs to)
     SETTINGS       KEY / VALUE (MEMBERSHIP_PASSWORD, QR_FOLDER_ID, ...)

   The page template (what Blogger stores in a page) has two tabs:
     Member Profile          <img class="student-image" ...>
                            SINCE: / VALID UNTIL:
     Membership Information  <img id="certificationLogo" ...>
                            NAME: / CERTIFICATION PROGRAM: / MEMBERSHIP NUMBER:
                            DATE OF MEMBERSHIP: / MEMBERSHIP STATUS: / FINAL GRADE:
     and a script with       const correctPassword = '...';
   ========================================================================== */

/* "ACTI BLOGGER WORKBOOK": the copy of "ACTI INTAKE PHASE 1" that
   management@actinst.com owns (Drive id 1lMWQWq1TUuvTmde0LSH9CYRScnOMbiJ7UFnNIA3pPsw). */
const DEFAULT_SHEET_ID = "1lMWQWq1TUuvTmde0LSH9CYRScnOMbiJ7UFnNIA3pPsw";
const DEFAULT_BLOG_ID = "7849997954804289339";
/* The width of the picture a page shows. 400 was too small for the phone the
   page is read on: the tab is 440px wide, a retina screen asks for 880 device
   pixels, and a 400px file is stretched 2.2× — a sharp poster turn blurry the
   moment it reaches the page. 1200 covers the same box at 2× and a tablet at
   1×, and Drive sends the same file at any width, so nothing is uploaded twice. */
const DEFAULT_PHOTO_WIDTH = 1200;
/* "POSTER PASSERS PER PROGRAM" in the Drive of management@actinst.com: one
   folder per program, each with one folder per batch. */
const DEFAULT_PHOTO_FOLDER_ID = "1trMQEVH7ceOpOwj4r69hFFh-IVfAghu6";

const TABS = {
  updates: "BLOG UPDATES",
  dates: "BLOG DATES",
  pages: "FOR BLOGGER",
  students: "PROGRAM",
  settings: "SETTINGS",
  log: "LOG"
};

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

/* The student picture follows the width of the tab and the shape of its own
   file. It used to sit in a box fixed at 1200×630 — a television shape — while
   the poster of a batch is 1080×1350 (portrait): object-fit: contain put the
   whole poster inside that short box, so a phone showed it 185px wide with
   128px of white on either side. The height is left to the file now, so a
   portrait poster fills the tab and a 2×2 stays square; object-fit is gone
   with the box that needed it. */
/* The width the <img> attribute carries while the file loads. It is not a
   forced box: the style's height:auto wins, and the file keeps its own shape. */
const PICTURE_WIDTH = 1200;
const STUDENT_IMAGE_STYLE = {
  "width": "100% !important",
  "height": "auto !important",
  "max-width": "240px !important",
  "max-height": "none !important",
  "display": "block !important",
  "margin": "0 auto !important"
};

/* ---------- small helpers ---------- */

function fail(code, message, status) {
  const err = new Error(message);
  err.code = code;
  err.status = status || 400;
  return err;
}

const text = (value) => {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (value instanceof Date) return value.toISOString();
  return String(value).trim();
};

const normHeader = (value) => text(value).toUpperCase().replace(/\s+/g, " ").trim();
const normProgram = (value) => text(value).toUpperCase().replace(/\s+/g, " ").trim();
const normBatch = (value) => text(value).toUpperCase().replace(/\s+/g, " ").trim();
const normEmail = (value) => text(value).toLowerCase();

/* 0 -> A, 25 -> Z, 26 -> AA */
function colLetter(index) {
  let out = "";
  let n = Number(index) + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/* One cell of a tab: { tab: "BLOG UPDATES", columns, row: 5, key: "status" }
   -> "'BLOG UPDATES'!K5" ("" when the tab has no such column). */
function cellRange(tab, columns, row, key) {
  const index = columns ? columns[key] : undefined;
  if (index === undefined || index === null || index < 0) return "";
  return `'${String(tab).replace(/'/g, "''")}'!${colLetter(index)}${Number(row)}`;
}

/* Finds the columns of a tab by their header. spec: { key: ["HEADER", "ALT"] }.
   A header may carry a note in parentheses ("SINCE (DATE OF MEMBERSHIP)"). */
function columns(header, spec, tab) {
  const heads = (Array.isArray(header) ? header : []).map(normHeader);
  const out = {};
  for (const [key, names] of Object.entries(spec)) {
    const wanted = names.map(normHeader);
    let index = -1;
    for (const name of wanted) {
      index = heads.indexOf(name);
      if (index >= 0) break;
    }
    if (index < 0) {
      index = heads.findIndex(h => wanted.some(w => h.startsWith(w + " ") || h.startsWith(w + "(")));
    }
    if (index < 0) {
      const optional = names[names.length - 1] === "";
      if (optional) { out[key] = -1; continue; }
      throw fail("missing_column", `The ${tab} tab has no "${names[0]}" column.`, 409);
    }
    out[key] = index;
  }
  return out;
}

/* ---------- reading the tabs ---------- */

const UPDATES_SPEC = {
  email: ["EMAIL"],
  program: ["PROGRAM"],
  fullName: ["FULL NAME"],
  lastName: ["LAST NAME"],
  photo: ["IMGUR LINK", "PHOTO", "PICTURE"],
  membershipNo: ["MEMBERSHIP NO", "MEMBERSHIP NO.", "MEMBERSHIP NUMBER", "CERT. NO.", "CERT NO"],
  finalGrade: ["FINAL GRADE", "GRADE"],
  password: ["PASSWORD"],
  pageId: ["PAGE ID"],
  pageStatus: ["PAGE STATUS"],
  status: ["STATUS"],
  updatedAt: ["UPDATED AT"]
};

const DATES_SPEC = {
  program: ["PROGRAM"],
  batch: ["BATCH"],
  since: ["SINCE"],
  validUntil: ["VALID UNTIL"],
  note: ["NOTE"],
  updatedBy: ["UPDATED BY"],
  updatedAt: ["UPDATED AT"],
  pagesUpdated: ["PAGES UPDATED"]
};

const PAGES_SPEC = {
  title: ["TITLE NAME"],
  fullName: ["FULL NAME"],
  pageStatus: ["PAGE STATUS"],
  pageId: ["PAGE ID"],
  url: ["LIVE URL"],
  email: ["EMAIL"],
  program: ["PROGRAM"],
  result: ["RESULT"]
};

const STUDENTS_SPEC = {
  firstName: ["FIRST NAME"],
  lastName: ["LAST NAME"],
  email: ["EMAIL ADDRESS", "EMAIL"],
  group: ["GROUPS", "GROUP"],
  certNumber: ["CERT NUMBER", "CERT. NO.", "CERT NO"],
  photo: ["MANUAL 2X2"],
  signature: ["MANUAL SIGNATURE"]
};

function parseUpdates(values) {
  const rows = Array.isArray(values) ? values : [];
  const cols = columns(rows[0], UPDATES_SPEC, TABS.updates);
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const row = {
      row: i + 1,
      email: text(r[cols.email]),
      program: text(r[cols.program]),
      fullName: text(r[cols.fullName]),
      lastName: text(r[cols.lastName]),
      photo: text(r[cols.photo]),
      membershipNo: text(r[cols.membershipNo]),
      finalGrade: r[cols.finalGrade] === undefined || r[cols.finalGrade] === null ? "" : r[cols.finalGrade],
      password: text(r[cols.password]),
      pageId: text(r[cols.pageId]),
      pageStatus: text(r[cols.pageStatus]),
      status: text(r[cols.status]),
      updatedAt: text(r[cols.updatedAt])
    };
    if (!row.email && !row.fullName && !row.pageId) continue; // an empty line
    out.push(row);
  }
  return { columns: cols, rows: out };
}

function parseDates(values) {
  const rows = Array.isArray(values) ? values : [];
  const cols = columns(rows[0], DATES_SPEC, TABS.dates);
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const row = {
      row: i + 1,
      program: text(r[cols.program]),
      batch: text(r[cols.batch]),
      since: r[cols.since] === undefined || r[cols.since] === null ? "" : r[cols.since],
      validUntil: r[cols.validUntil] === undefined || r[cols.validUntil] === null ? "" : r[cols.validUntil],
      note: text(r[cols.note]),
      updatedBy: text(r[cols.updatedBy]),
      updatedAt: text(r[cols.updatedAt]),
      pagesUpdated: text(r[cols.pagesUpdated])
    };
    if (!row.program && !row.batch) continue;
    out.push(row);
  }
  return { columns: cols, rows: out };
}

function parsePages(values) {
  const rows = Array.isArray(values) ? values : [];
  const cols = columns(rows[0], PAGES_SPEC, TABS.pages);
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const row = {
      row: i + 1,
      title: text(r[cols.title]),
      fullName: text(r[cols.fullName]),
      pageStatus: text(r[cols.pageStatus]),
      pageId: text(r[cols.pageId]),
      url: text(r[cols.url]),
      email: text(r[cols.email]),
      program: text(r[cols.program]),
      result: text(r[cols.result])
    };
    if (!row.pageId && !row.title && !row.fullName) continue;
    out.push(row);
  }
  return { columns: cols, rows: out };
}

function parseStudents(values) {
  const rows = Array.isArray(values) ? values : [];
  const cols = columns(rows[0], STUDENTS_SPEC, TABS.students);
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const row = {
      row: i + 1,
      firstName: text(r[cols.firstName]),
      lastName: text(r[cols.lastName]),
      email: text(r[cols.email]),
      group: text(r[cols.group]),
      certNumber: text(r[cols.certNumber]),
      photo: text(r[cols.photo]),
      signature: text(r[cols.signature])
    };
    if (!row.email && !row.lastName) continue;
    out.push(row);
  }
  return { columns: cols, rows: out };
}

/* SETTINGS: two columns, KEY and VALUE */
function parseSettings(values) {
  const rows = Array.isArray(values) ? values : [];
  const out = {};
  for (let i = 1; i < rows.length; i++) {
    const key = normHeader((rows[i] || [])[0]);
    if (key) out[key] = text((rows[i] || [])[1]);
  }
  return out;
}

/* email (lower case) -> [student, ...] */
function studentsByEmail(students) {
  const map = new Map();
  for (const s of students || []) {
    const key = normEmail(s.email);
    if (!key) continue;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(s);
  }
  return map;
}

/* ---------- batches ---------- */

/* How a student's GROUPS cell relates to the BATCH of a BLOG DATES row:
     "exact"     "CBLP BATCH"      = "CBLP BATCH"
     "numbered"  "CFMA BATCH"      ~ "CFMA BATCH 66"   (the tabs name it differently)
   "" when they are different batches. */
function batchRelation(studentBatch, dateBatch) {
  const a = normBatch(studentBatch);
  const b = normBatch(dateBatch);
  if (!a || !b) return "";
  if (a === b) return "exact";
  if (!/\d/.test(a) && b.startsWith(a + " ") && /^\d+$/.test(b.slice(a.length + 1))) return "numbered";
  return "";
}

/* The pages a BLOG DATES row applies to.
   A page belongs to a program (FOR BLOGGER) and, through the student's e-mail,
   to a batch (PROGRAM.GROUPS). "numbered" is only accepted when the program has
   no BLOG DATES row with the plain name, so "NCB BATCH" never lands on the
   older "NCB BATCH 151".
   options.byTitle (pageId -> row number, see assignByTitle) also accepts the
   pages whose title carries the batch name; without it those pages are
   "unknown". */
function matchPages(dateRow, pages, byEmail, dateRows, options) {
  const opts = options || {};
  const program = normProgram(dateRow.program);
  const wanted = normBatch(dateRow.batch);
  const pool = (pages || []).filter(p => p.pageId && normProgram(p.program) === program);
  const everyBatch = !wanted || wanted === "ALL";
  const exactRowExists = (batch) => (dateRows || []).some(
    r => normProgram(r.program) === program && normBatch(r.batch) === batch
  );
  const matched = [];
  const unknown = [];
  const other = [];
  for (const page of pool) {
    const students = byEmail.get(normEmail(page.email)) || [];
    const batches = students.map(s => normBatch(s.group)).filter(Boolean);
    if (everyBatch) {
      matched.push({ ...page, batch: batches.join(", "), match: "program" });
      continue;
    }
    if (!batches.length) {
      if (opts.byTitle && opts.byTitle.get(String(page.pageId)) === dateRow.row) {
        matched.push({ ...page, batch: "", match: "title" });
      } else {
        unknown.push(page);
      }
      continue;
    }
    let relation = "";
    for (const batch of batches) {
      const rel = batchRelation(batch, wanted);
      if (rel === "exact") { relation = "exact"; break; }
      if (rel === "numbered" && !exactRowExists(batch)) relation = "numbered";
    }
    if (relation) matched.push({ ...page, batch: batches.join(", "), match: relation });
    else other.push({ ...page, batch: batches.join(", ") });
  }
  return { matched, unknown, other };
}

/* Some titles carry the batch inside the name
   ("MARK ANGELO CBLP BATCH 09 M. CASTILLO"). Those pages can be dated without
   the PROGRAM tab. */
const normName = (value) => text(value).normalize("NFC").toUpperCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/* pageId -> row number of the BLOG DATES row whose batch name is the longest
   one written inside the page title: "… CBLP BATCH 09 …" belongs to the
   "CBLP BATCH 09" row, not to "BATCH 09". */
function assignByTitle(pages, dateRows) {
  const owner = new Map();
  const byProgram = new Map();
  for (const d of dateRows || []) {
    const program = normProgram(d.program);
    if (!byProgram.has(program)) byProgram.set(program, []);
    byProgram.get(program).push({ row: d.row, batch: normName(d.batch) });
  }
  for (const page of pages || []) {
    if (!page.pageId) continue;
    const title = " " + normName(page.title) + " ";
    let best = null;
    for (const candidate of byProgram.get(normProgram(page.program)) || []) {
      if (candidate.batch.length < 4) continue;
      if (!title.includes(" " + candidate.batch + " ")) continue;
      if (!best || candidate.batch.length > best.batch.length) best = candidate;
    }
    if (best) owner.set(String(page.pageId), best.row);
  }
  return owner;
}

/* ---------- photos in a Drive folder ---------- */

const compact = (value) => normName(value).replace(/ /g, "");

/* The names a student's picture file may carry. */
function photoCandidates(row) {
  const out = [];
  const add = (value) => { const key = compact(value); if (key && !out.includes(key)) out.push(key); };
  const full = normName(row.fullName);
  const last = normName(row.lastName);
  add(full);
  if (last && full.endsWith(" " + last)) {
    const first = full.slice(0, full.length - last.length).trim();
    add(last + " " + first);                       // "ABO KHATRISSE JOY U"
    const firstToken = first.split(" ")[0];
    if (firstToken && firstToken !== first) add(last + " " + firstToken);   // "ABO KHATRISSE"
  }
  if (last) add(last);
  return out;
}

/* fileBase("ABO, KHATRISSE (2).JPG") -> "ABO KHATRISSE" */
function fileBase(name) {
  return normName(String(name || "").replace(/\.[A-Za-z0-9]{2,5}$/, "").replace(/\s*\(\d+\)\s*$/, ""));
}

/* A file name that says the picture must not be published ("ALIMOZAMAN, ANNA -
   DONT POST.jpg", "BALDEVIA, SIR FLORIAN - Don't post.jpg"). normName turns
   "DON'T" into "DON T". */
const NO_POST = /(?:^|\s)(?:(?:DONT|DON T|DO NOT|NEVER)\s+POST(?:ING)?|NOT\s+FOR\s+POST(?:ING)?|HINDI\s+(?:I)?POST)(?:\s|$)/;
const noPostFile = (name) => NO_POST.test(fileBase(name));

/* Two files that write one student's name differently only by a middle
   initial: "ABO KHATRISSE JOY U" and "ABO KHATRISSE JOY". The posters of a
   batch are exported by hand, so one export carries the initial and the next
   one does not; that is one student re-uploaded, not two people. A name that
   really differs (a second given name, another surname) is not this, and
   stays a question for the staff. */
function initialOnly(one, other) {
  const a = normName(String(one || "")).split(" ").filter(Boolean);
  const b = normName(String(other || "")).split(" ").filter(Boolean);
  /* A surname alone ("ABO") is never folded onto "ABO U": a single word is
     not enough to say whose picture it is. */
  if (a.length < 2 || a.length >= b.length) return false;
  if (a.some((token, i) => token !== b[i])) return false;
  return b.slice(a.length).every(token => /^[A-Z]{1,2}$/.test(token));
}

/* One student written with an initial missing ("ABO KHATRISSE JOY U" and
   "ABO KHATRISSE JOY"): the same file name, one export later. */
const sameNameButInitial = (x, y) => initialOnly(x, y) || initialOnly(y, x);

/* Pairs the pictures of a Drive folder with the rows of BLOG UPDATES.
   A file matches a row when its name is one of the row's candidate names
   (how: "exact") or when one name contains the other and the shorter one is
   at least 8 characters long ("contains").
   A file that fits two rows, or a row that fits two files, is left for the
   staff to decide: nothing is guessed. A file whose name says not to post it
   is never paired; it comes back in skippedFiles. */
function matchPhotos(rows, files) {
  const all = (files || []).map(f => ({
    id: String(f.id || ""), name: text(f.name), folder: text(f.folder),
    /* The small copy of the picture travels with the match, so the screen can
       show the face beside the name it is being matched to. */
    thumb: text(f.thumb), modified: text(f.modifiedTime),
    key: fileBase(f.name), flat: compact(fileBase(f.name)),
    /* When a picture is re-uploaded to Drive it is a new file with the same
       name, and the newer one is the picture of the student: the old file is
       what she was before. Always the newest, so an older copy can never win
       over the upload that replaced it. */
    at: Date.parse(text(f.modifiedTime)) || 0
  }));
  const skippedFiles = all.filter(f => f.id && f.flat && noPostFile(f.name));
  const list = all.filter(f => f.id && f.flat && !noPostFile(f.name));
  /* The copies of one student, by name: the same name twice, or the same name
     with an initial that one export kept and the other dropped. The newest
     copy is the picture that counts, whatever folder it sits in — a batch
     folder inside the program folder is normal, and the older batch must not
     win because it happens to be listed first. */
  const groups = [];
  for (const file of list.slice().sort((a, b) => b.at - a.at || String(b.id).localeCompare(String(a.id)))) {
    let group = groups.find(g => g.flat === file.flat || sameNameButInitial(g.key, file.key));
    if (!group) { group = { flat: file.flat, key: file.key, files: [] }; groups.push(group); }
    group.files.push(file);
  }
  const newestByFile = new Map();
  const replaced = [];
  for (const group of groups) {
    if (group.files.length < 2) continue;
    /* Within a group the files are already newest first. */
    for (const older of group.files.slice(1)) {
      replaced.push({ ...older, replacedBy: group.files[0] });
      newestByFile.set(older.id, group.files[0]);
    }
  }
  /* An older copy answers as its newest copy: the file that reaches the row is
     the one that will be published, and how it was found — by the exact name
     or by a name inside the file name — is still the answer of that copy. */
  const newestOf = (file) => newestByFile.get(file.id) || file;
  const exact = new Map();      // candidate key -> files
  for (const file of list) {
    if (!exact.has(file.flat)) exact.set(file.flat, []);
    exact.get(file.flat).push(file);
  }
  const claims = new Map();     // row -> [{ file, how }]
  for (const row of rows || []) {
    const candidates = photoCandidates(row);
    const found = new Map();
    const add = (file, how) => {
      const newest = newestOf(file);
      const seen = found.get(newest.id);
      /* An exact name is worth more than a name inside a file name, whichever
         copy carried it. */
      if (!seen || (how === "exact" && seen.how !== "exact")) found.set(newest.id, { file: newest, how });
    };
    for (const key of candidates) {
      for (const file of exact.get(key) || []) add(file, "exact");
    }
    if (!found.size) {
      /* Only a name long enough to mean one person may pair by containment:
         a file called "LINY.jpg" must not land on "YSITA LINY O". */
      for (const file of list) {
        for (const key of candidates) {
          if (file.flat.includes(key)) {
            if (key.length >= 8) { add(file, "contains"); break; }
          } else if (file.flat.length >= 8 && key.includes(file.flat)) {
            add(file, "contains"); break;
          }
        }
      }
    }
    if (found.size) claims.set(row, Array.from(found.values()));
  }
  const fileRows = new Map();   // file id -> rows
  for (const [row, hits] of claims) {
    for (const hit of hits) {
      if (!fileRows.has(hit.file.id)) fileRows.set(hit.file.id, []);
      fileRows.get(hit.file.id).push(row);
    }
  }
  const matches = [];
  const ambiguous = [];
  const claimed = new Set();
  const rowsWithoutFile = [];
  for (const row of rows || []) {
    const hits = claims.get(row) || [];
    if (!hits.length) { rowsWithoutFile.push(row); continue; }
    for (const hit of hits) claimed.add(hit.file.id);
    /* Two different names that both fit one student stay a question for the
       staff; a name that was only written with an initial less has already
       been folded into its newest copy above. */
    const seen = new Map();
    for (const hit of hits) if (!seen.has(hit.file.flat)) seen.set(hit.file.flat, hit);
    const one = Array.from(seen.values());
    if (one.length === 1 && fileRows.get(one[0].file.id).length === 1) {
      matches.push({ row, file: one[0].file, how: one[0].how });
    } else {
      ambiguous.push({ row, files: one.map(h => h.file) });
    }
  }
  // files that fit nobody: the ones in a doubtful pair are listed with it
  const unmatchedFiles = list.filter(f => !claimed.has(f.id));
  return { matches, ambiguous, unmatchedFiles, rowsWithoutFile, skippedFiles, replaced };
}

/* ---------- dates ---------- */

/* A cell of the sheet -> Date. Handles a Google Sheets serial number
   (days since 1899-12-30), "October 31, 2026", "2026-10-31" and "10/31/2026". */
function toDate(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 1 || value > 2958465) return null;
    const days = Math.floor(value + 1e-9);
    return new Date(Date.UTC(1899, 11, 30) + days * 86400000);
  }
  const raw = text(value);
  if (!raw) return null;
  let m = /^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/.exec(raw);
  if (m) {
    const month = MONTHS.findIndex(x => x.toLowerCase() === m[1].toLowerCase());
    if (month >= 0) return new Date(Date.UTC(Number(m[3]), month, Number(m[2])));
  }
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(raw);
  if (m) return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw);
  if (m) return new Date(Date.UTC(Number(m[3]), Number(m[1]) - 1, Number(m[2])));
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/* "October 31, 2026" — the way the pages and the sheet write a date */
function formatDate(value) {
  const d = toDate(value);
  if (!d) return "";
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

/* "2026-10-31" for an <input type="date"> */
function isoDate(value) {
  const d = toDate(value);
  if (!d) return "";
  return d.toISOString().slice(0, 10);
}

/* February 29 lands on February 28 in a year that is not a leap year. */
function addYears(value, years) {
  const d = toDate(value);
  if (!d) return null;
  const month = d.getUTCMonth();
  const year = d.getUTCFullYear() + Number(years || 0);
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(d.getUTCDate(), lastDay)));
}

/* ---------- password, grade, photo ---------- */

/* The rule in the exam-result e-mail: the first three letters of the last name
   (first letter capital) + the last three characters of the membership number.
   "DELA CRUZ" + "ABC123" -> "Del123" */
function generatePassword(lastName, membershipNo) {
  const name = text(lastName);
  const cert = text(membershipNo);
  if (!name || !cert) return "";
  const letters = name.normalize("NFC").replace(/[^\p{L}]/gu, "");
  if (!letters) return "";
  const part = letters.charAt(0).toUpperCase() + letters.slice(1, 3).toLowerCase();
  return part + cert.slice(-3);
}

/* Only letters, digits and . _ - : a password goes into a <script> on a public
   page, so nothing that could end the script is kept. */
function sanitizePassword(value) {
  return text(value).replace(/[^A-Za-z0-9._-]/g, "").slice(0, 40);
}

function sanitizeText(value, max) {
  return text(value).replace(/[\u0000-\u001f\u007f]/g, "").slice(0, max || 200);
}

/* What the page shows as FINAL GRADE.
     0.85 -> "85.00%"   85 -> "85.00%"   "85%" -> "85%"   "Passed" -> "Passed" */
/* "24" out of "Grade/25.00" is 96%, not 24%. A grade without a scale is a
   grade out of 100, as it always was. */
function formatGrade(value, scale) {
  if (value === null || value === undefined) return "";
  const raw = text(value);
  if (!raw) return "";
  if (/%$/.test(raw)) return raw;
  const n = Number(raw.replace(/,/g, ""));
  if (!Number.isFinite(n)) return raw;
  const outOf = Number(scale) > 0 ? Number(scale) : 100;
  if (outOf !== 100) return ((n / outOf) * 100).toFixed(2) + "%";
  if (n >= 0 && n <= 1) return (n * 100).toFixed(2) + "%";
  if (n > 1 && n <= 100) return n.toFixed(2) + "%";
  return raw;
}

/* The file id inside any Google Drive link, or "" when it is not a Drive link. */
function driveFileId(value) {
  const raw = text(value);
  if (!raw) return "";
  if (/^[A-Za-z0-9_-]{10,}$/.test(raw)) return raw;
  let url;
  try { url = new URL(raw); } catch (_) { return ""; }
  const host = url.hostname.toLowerCase();
  if (host === "lh3.googleusercontent.com" || host.endsWith(".googleusercontent.com")) {
    const m = /^\/d\/([A-Za-z0-9_-]+)/.exec(url.pathname);
    return m ? m[1] : "";
  }
  if (host === "drive.google.com" || host === "docs.google.com" || host === "drive.usercontent.google.com") {
    const m = /\/file\/d\/([A-Za-z0-9_-]+)/.exec(url.pathname);
    if (m) return m[1];
    const id = url.searchParams.get("id");
    return id && /^[A-Za-z0-9_-]{10,}$/.test(id) ? id : "";
  }
  return "";
}

/* The =w a Drive picture link asks for, or 0 when it asks for none. The width
   is what makes a picture sharp on the phone the page is read on, so it is a
   fact the page is checked against, not decoration of the link. */
const PHOTO_WIDTH_PARAM = /=w(\d+)(?:-[a-z]+)?$/i;
function photoWidthOf(value) {
  const match = text(value).match(PHOTO_WIDTH_PARAM);
  return match ? Number(match[1]) : 0;
}

/* Any photo link -> the address an <img> on a public page can load.
   kind: "drive" (a Drive file, served by lh3), "other" (some other http link,
   used as it is) or "none". */
function normalizePhoto(value, width) {
  const raw = text(value);
  if (!raw) return { kind: "none", url: "", fileId: "", original: "" };
  const fileId = driveFileId(raw);
  if (fileId) {
    const w = Number(width) > 0 ? Math.round(Number(width)) : DEFAULT_PHOTO_WIDTH;
    return { kind: "drive", url: `https://lh3.googleusercontent.com/d/${fileId}=w${w}`, fileId, original: raw };
  }
  if (/^https?:\/\//i.test(raw)) return { kind: "other", url: raw, fileId: "", original: raw };
  return { kind: "none", url: "", fileId: "", original: raw };
}

/* ---------- the page template ---------- */

const esc = (value) => text(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/* A calm, readable title size for the public member pages. This style lives
   inside each page's content so it overrides Blogger theme headings only on
   pages that have been updated; the general blog theme is left alone. */
const PAGE_DISPLAY_STYLE_ID = "acti-page-display-overrides";
const PAGE_DISPLAY_CSS = ".post-title, .post-title a, .entry-title, .entry-title a, .page-title { font-size: clamp(1.2rem, 3vw, 1.5rem) !important; line-height: 1.25 !important; }";
function applyPageDisplayStyle(content) {
  const original = String(content || "");
  const wanted = `<style id="${PAGE_DISPLAY_STYLE_ID}">${PAGE_DISPLAY_CSS}</style>`;
  const existing = new RegExp(`<style\\b[^>]*\\bid=[\"']${PAGE_DISPLAY_STYLE_ID}[\"'][^>]*>[\\s\\S]*?<\\/style>`, "i");
  if (existing.test(original)) {
    const next = original.replace(existing, wanted);
    return { content: next, changed: next !== original };
  }
  const head = /<\/head>/i;
  const next = head.test(original) ? original.replace(head, wanted + "</head>") : wanted + original;
  return { content: next, changed: true };
}
function hasPageDisplayStyle(content) {
  const re = new RegExp(`<style\\b[^>]*\\bid=[\"']${PAGE_DISPLAY_STYLE_ID}[\"'][^>]*>[\\s\\S]*?\\.post-title[\\s\\S]*?font-size:\\s*clamp\\(1\\.2rem,\\s*3vw,\\s*1\\.5rem\\)[\\s\\S]*?<\\/style>`, "i");
  return re.test(String(content || ""));
}
function hasCompactStudentImage(content) {
  const image = (String(content || "").match(STUDENT_IMAGE_TAG) || String(content || "").match(STUDENT_IMAGE_ALT) || [""])[0];
  const style = getTagAttribute(image, "style");
  return Boolean(image && /max-width:\s*240px\s*!important/i.test(style) && /height:\s*auto\s*!important/i.test(style));
}

/* Remove only the visible Notice of Rating download control. This is applied
   to the template for new pages and during updates to existing page content. */
function removeNoticeOfRatingButton(content) {
  const original = String(content || "");
  const out = original.replace(/<button\b([^>]*)>([\s\S]*?)<\/button\s*>/gi, (whole, attrs, inner) => {
    const isRatingControl = /\bid\s*=\s*[\"']downloadBtn[\"']/i.test(attrs) ||
      /\bclass\s*=\s*[\"'][^\"']*\bdownload-button\b[^\"']*[\"']/i.test(attrs) ||
      /\bonclick\s*=\s*[\"'][^\"']*downloadNotice\s*\(/i.test(attrs) ||
      /DOWNLOAD\s+NOTICE\s+OF\s+RATING/i.test(inner);
    return isRatingControl ? "" : whole;
  });
  return { content: out, changed: out !== original };
}

function unesc(value) {
  return text(value)
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&amp;/g, "&");
}

function getTagAttribute(tag, name) {
  const pattern = new RegExp("\\s" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i");
  const match = String(tag).match(pattern);
  if (!match) return "";
  if (match[1] !== undefined) return match[1];
  if (match[2] !== undefined) return match[2];
  return match[3] || "";
}

function setTagAttribute(tag, name, value) {
  const pattern = new RegExp("\\s" + name + "\\s*=\\s*(?:\"[^\"]*\"|'[^']*'|[^\\s>]+)", "i");
  const attribute = " " + name + '="' + String(value).replace(/"/g, "&quot;") + '"';
  if (pattern.test(tag)) return tag.replace(pattern, () => attribute);
  return tag.replace(/(\s*\/?>)$/, (_, ending) => attribute + ending);
}

/* Sets style declarations on a tag, replacing the ones it already has. */
function setTagStyle(tag, declarations) {
  const styleMatch = tag.match(/\sstyle\s*=\s*(["'])([\s\S]*?)\1/i);
  let styleText = styleMatch ? styleMatch[2] : "";
  for (const property of Object.keys(declarations)) {
    const escaped = property.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    styleText = styleText.replace(new RegExp("(^|;)\\s*" + escaped + "\\s*:[^;]*", "gi"), "$1");
  }
  styleText = styleText.replace(/;+/g, ";").replace(/^\s*;|\s*;\s*$/g, "").trim();
  const parts = [];
  if (styleText) parts.push(styleText.replace(/;?\s*$/, ";"));
  for (const property of Object.keys(declarations)) parts.push(property + ": " + declarations[property] + ";");
  return setTagAttribute(tag, "style", parts.join(" "));
}

const STUDENT_IMAGE_TAG = /<img\b[^>]*\bclass=["'][^"']*student-image[^"']*["'][^>]*>/i;
const STUDENT_IMAGE_ALT = /<img\b[^>]*\balt=["']Student Image["'][^>]*>/i;
const LOGO_TAG = /<img\b[^>]*\bid=["']certificationLogo["'][^>]*>/i;

/* <td>LABEL:</td><td>value</td> — the label may sit at the start of its cell
   and may be wrapped in a tag. strict: the label must be the whole text of
   its cell, so "NAME" never lands on a "FULL NAME" cell. */
function cellPattern(label, strict) {
  const words = label.split(/\s+/).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s*");
  const prefix = "(?:<td[^>]*>\\s*(?:<[^>]+>\\s*)*)" + (strict ? "" : "?");
  return new RegExp("(" + prefix + words + ":\\s*<\\/td>\\s*<td[^>]*>)([^<]*)", "i");
}

/* Sets the value next to a label. -> { content, found, changed } */
function setCell(content, label, value) {
  const original = String(content === null || content === undefined ? "" : content);
  const re = cellPattern(label, true);
  const m = re.exec(original);
  if (!m) return { content: original, found: false, changed: false };
  const wanted = esc(value);
  if (m[2] === wanted) return { content: original, found: true, changed: false };
  return { content: original.replace(re, (_, prefix) => prefix + wanted), found: true, changed: true };
}

function readCell(content, label) {
  const m = cellPattern(label).exec(String(content || ""));
  return m ? unesc(m[2]).trim() : "";
}

/* Sets the picture of the student. Returns what changed. */
function applyStudentPicture(content, src, options) {
  const opts = options || {};
  const target = STUDENT_IMAGE_TAG.test(content) ? STUDENT_IMAGE_TAG : STUDENT_IMAGE_ALT;
  if (!target.test(content)) return { content, found: false, changed: false };
  let changed = false;
  const out = content.replace(target, (tag) => {
    let next = tag;
    if (src && getTagAttribute(next, "src") !== src) {
      next = setTagAttribute(next, "src", src);
      changed = true;
    }
    if (opts.fit !== false) {
      const before = next;
      /* The box a page written before this rule carries has to be taken off,
         not only overridden: a leftover "aspect-ratio: 1200 / 630" and its
         "object-fit: contain" still flatten a portrait poster, because the
         style a browser applies is the last one it reads. */
      next = removeTagStyle(next, ["aspect-ratio", "object-fit"]);
      next = setTagStyle(next, STUDENT_IMAGE_STYLE);
      /* The width attribute is a hint for the box before the file loads; a
         fixed height would print the television shape again, so it is taken
         off the tag (the style's height:auto is what the page follows). */
      next = setTagAttribute(next, "width", PICTURE_WIDTH);
      next = removeTagAttribute(next, "height");
      if (next !== before) changed = true;
    }
    return next;
  });
  return { content: out, found: true, changed };
}

/* Two links show the same picture: the same address, or the same Drive file
   with another width (=w400 against =w1200). */
function samePhoto(a, b) {
  const left = text(a);
  const right = text(b);
  if (!left || !right) return false;
  if (left === right) return true;
  const leftId = driveFileId(left);
  return !!leftId && leftId === driveFileId(right);
}

function removeTagAttribute(tag, name) {
  const pattern = new RegExp("\\s" + name + "\\s*=\\s*(?:\"[^\"]*\"|'[^']*'|[^\\s>]+)", "gi");
  return String(tag).replace(pattern, "");
}

/* Removes style declarations from a tag; the attribute goes when nothing is left. */
function removeTagStyle(tag, properties) {
  const styleMatch = String(tag).match(/\sstyle\s*=\s*(["'])([\s\S]*?)\1/i);
  if (!styleMatch) return tag;
  let styleText = styleMatch[2];
  for (const property of properties) {
    const escaped = property.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    styleText = styleText.replace(new RegExp("(^|;)\\s*" + escaped + "\\s*:[^;]*", "gi"), "$1");
  }
  styleText = styleText.replace(/;+/g, ";").replace(/^\s*;|\s*;\s*$/g, "").trim();
  if (!styleText) return removeTagAttribute(tag, "style");
  if (!/;\s*$/.test(styleText)) styleText += ";";
  return setTagAttribute(tag, "style", styleText);
}

/* Size declarations that belong to a student picture, never to the logo. */
const LOGO_STYLE_PROPS = ["width", "height", "max-width", "max-height", "object-fit", "object-position", "aspect-ratio"];

/* The certification logo is a different picture. It is never replaced with the
   student's photo:
     - a logo that shows the student's photo was overwritten by an earlier run
       and is put back when a logo address is configured;
     - a configured logo address replaces whatever logo the page has;
     - width / height attributes and size styles that a student picture left on
       the logo are removed.
   options.photo: the student's picture on this page. */
function applyLogo(content, logoUrl, options) {
  const opts = options || {};
  if (!LOGO_TAG.test(content)) return { content, found: false, changed: false, restored: false, overwritten: false };
  let changed = false;
  let restored = false;
  let overwritten = false;
  const out = content.replace(LOGO_TAG, (tag) => {
    let next = tag;
    const current = getTagAttribute(next, "src");
    if (opts.photo && samePhoto(current, opts.photo)) {
      overwritten = true;
      if (logoUrl) {
        next = setTagAttribute(next, "src", logoUrl);
        changed = true;
        restored = true;
      }
    } else if (logoUrl && current !== logoUrl) {
      next = setTagAttribute(next, "src", logoUrl);
      changed = true;
    }
    const before = next;
    next = removeTagStyle(removeTagAttribute(removeTagAttribute(next, "width"), "height"), LOGO_STYLE_PROPS);
    if (next !== before) changed = true;
    return next;
  });
  return { content: out, found: true, changed, restored, overwritten };
}

/* Everything "Update Details" changes on a page.
   data: { photo, membershipNo, finalGrade, password } — an empty field is left
   as it is on the page. */
function replaceDetails(content, data, options) {
  const opts = options || {};
  const original = String(content || "");
  let out = original;
  const fields = [];
  const notes = [];

  if (data.photo) {
    const picture = applyStudentPicture(out, data.photo);
    out = picture.content;
    if (!picture.found) notes.push("no student picture on the page");
    else if (picture.changed) fields.push("picture");
  }

  if (data.membershipNo) {
    const re = cellPattern("MEMBERSHIP NUMBER");
    const m = re.exec(out);
    if (!m) notes.push("no MEMBERSHIP NUMBER on the page");
    else if (m[2] !== esc(data.membershipNo)) {
      out = out.replace(re, (_, prefix) => prefix + esc(data.membershipNo));
      fields.push("membership number");
    }
  }

  if (data.finalGrade) {
    const re = cellPattern("FINAL GRADE");
    const m = re.exec(out);
    if (!m) notes.push("no FINAL GRADE on the page");
    else if (m[2] !== esc(data.finalGrade)) {
      out = out.replace(re, (_, prefix) => prefix + esc(data.finalGrade));
      fields.push("final grade");
    }
  }

  if (data.password) {
    const re = /correctPassword\s*=\s*(?:"[^"]*"|'[^']*')/;
    const wanted = "correctPassword = " + JSON.stringify(String(data.password));
    const m = re.exec(out);
    if (!m) notes.push("no correctPassword on the page");
    else if (m[0] !== wanted) {
      out = out.replace(re, () => wanted);
      fields.push("password");
    }
  }

  const logo = applyLogo(out, opts.logoUrl, { photo: data.photo });
  out = logo.content;
  if (!logo.found) { if (opts.logoUrl) notes.push("no certification logo on the page"); }
  else if (logo.changed) fields.push("logo");
  if (logo.overwritten && !opts.logoUrl) {
    notes.push("the certification logo shows the student's picture; set BLOGGER_LOGO_URL to put the logo back");
  }

  const ratingButton = removeNoticeOfRatingButton(out);
  out = ratingButton.content;
  if (ratingButton.changed) fields.push("Notice of Rating button");

  const display = applyPageDisplayStyle(out);
  out = display.content;
  if (display.changed) fields.push("page title size");

  return { content: out, fields, notes, changed: out !== original };
}

/* Everything "Update Dates" changes on a page: SINCE and DATE OF MEMBERSHIP
   get the start date, VALID UNTIL gets the end date. */
function replaceDates(content, sinceText, untilText) {
  const original = String(content || "");
  let out = original;
  const fields = [];
  const rules = [
    ["SINCE", sinceText, "SINCE"],
    ["VALID UNTIL", untilText, "VALID UNTIL"],
    ["DATE OF MEMBERSHIP", sinceText, "DATE OF MEMBERSHIP"]
  ];
  let found = 0;
  for (const [label, value, name] of rules) {
    if (!value) continue;
    const re = cellPattern(label);
    const m = re.exec(out);
    if (!m) continue;
    found++;
    if (m[2] !== esc(value)) {
      out = out.replace(re, (_, prefix) => prefix + esc(value));
      fields.push(name);
    }
  }
  const notes = found ? [] : ["no SINCE / VALID UNTIL / DATE OF MEMBERSHIP on the page"];
  return { content: out, fields, notes, changed: out !== original };
}

/* What a page shows right now (for the preview and the page inspector). */
function readPageFields(content) {
  const html = String(content || "");
  const image = (html.match(STUDENT_IMAGE_TAG) || html.match(STUDENT_IMAGE_ALT) || [""])[0];
  const logo = (html.match(LOGO_TAG) || [""])[0];
  const pw = /correctPassword\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(html);
  return {
    photo: getTagAttribute(image, "src"),
    logo: getTagAttribute(logo, "src"),
    name: readCell(html, "NAME"),
    program: readCell(html, "CERTIFICATION PROGRAM"),
    membershipNo: readCell(html, "MEMBERSHIP NUMBER"),
    since: readCell(html, "SINCE"),
    validUntil: readCell(html, "VALID UNTIL"),
    dateOfMembership: readCell(html, "DATE OF MEMBERSHIP"),
    finalGrade: readCell(html, "FINAL GRADE"),
    password: pw ? (pw[1] !== undefined ? pw[1] : pw[2]) : ""
  };
}

/* ---------- a new page ---------- */

/* "QR UPLOADING" in the Drive of management@actinst.com: one folder per
   program and batch with the QR picture of every page. */
const DEFAULT_QR_FOLDER_ID = "135kJ6uzuOXWnLm6hi2FHzJAFOoVI6CT5";
const DEFAULT_QR_SIZE = 600;

/* Shown until the picture of the student is set: one transparent pixel. */
const BLANK_IMAGE = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/* The page every new page starts from, the same HTML as the template page of
   the blog. BLOGGER_TEMPLATE_PAGE_ID names that page; this is what is used
   when it is not set or cannot be read. */
const PAGE_TEMPLATE = `<!DOCTYPE html>
<html lang="en">
<head>
<style id="blogger-comments-css">
body { font-family: Arial, sans-serif; text-align: center; padding: 20px; background-color: #f9f9f9; }
.tabs { display: flex; justify-content: center; margin-bottom: 20px; }
.tab-button { background: #444; color: white; border: none; padding: 10px 20px; margin: 0 5px; cursor: pointer; font-size: 16px; border-radius: 5px; }
.tab-button.active { background: #d9534f; }
.tab-content { display: none; background: white; padding: 20px; border-radius: 10px; box-shadow: 0 0 10px rgba(0,0,0,0.1); max-width: 500px; margin: auto; text-align: left; }
.tab-content.active { display: block; }
.membership-table { width: 100%; max-width: 400px; margin: 10px auto; border-collapse: collapse; }
.membership-table td { padding: 3px 5px; vertical-align: middle; }
.membership-table td:first-child { font-weight: bold; text-align: right; padding-right: 10px; }
.membership-table td:last-child { text-align: left; }
#passwordContainer { display: none; margin-top: 10px; }
#passwordInput { padding: 10px; width: 100px; font-size: 14px; text-align: center; border: 1px solid #ccc; border-radius: 6px; margin-top: 10px; }
#submitButton { background-color: #28a745; color: white; border: none; padding: 6px 12px; font-size: 12px; border-radius: 5px; cursor: pointer; margin-top: 5px; }
#submitButton:hover { background-color: #218838; }
.validity-note { font-style: italic; font-weight: bold; margin-top: 10px; text-align: center; }
.certification-logo { display: block; width: 96px; height: 96px; margin: 10px auto; }
#comments, .comments, .comments-block, .comment-thread, #comment-holder, .comment-form, .comment-replybox-thread, .comment-footer, #comment-post-message, iframe[src*='comment'] { display: none !important; }
</style>
<style id="acti-page-display-overrides">.post-title, .post-title a, .entry-title, .entry-title a, .page-title { font-size: clamp(1.2rem, 3vw, 1.5rem) !important; line-height: 1.25 !important; }</style>
</head>
<body>
<div class="tabs">
  <button class="tab-button active" onclick="openTab('student', this)">Member Profile</button>
  <button class="tab-button" id="membershipBtn" onclick="showPasswordInput()">Membership Information</button>
</div>
<div class="tab-content active" id="student">
  <img class="student-image" src="https://lh3.googleusercontent.com/d/1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy=w400" alt="Student Image">
  <table class="membership-table">
    <tr><td>MEMBERSHIP STATUS:</td><td>In Good Standing</td></tr>
    <tr><td>SINCE:</td><td>December 15, 2026</td></tr>
    <tr><td>VALID UNTIL:</td><td>December 15, 2028</td></tr>
  </table>
</div>
<div class="tab-content" id="membership">
  <img id="certificationLogo" class="certification-logo" src="https://i.imgur.com/kcPdz7E.png" alt="Certification Logo" style="display: block;">
  <table class="membership-table">
    <tr><td>NAME:</td><td>LINY O. YSITA</td></tr>
    <tr><td>CERTIFICATION PROGRAM:</td><td id="certificationProgram">National Certified Bookkeeper</td></tr>
    <tr><td>MEMBERSHIP NUMBER:</td><td>pending</td></tr>
    <tr><td>DATE OF MEMBERSHIP:</td><td>December 15, 2026</td></tr>
    <tr><td>MEMBERSHIP STATUS:</td><td>In Good Standing</td></tr>
    <tr><td>FINAL GRADE:</td><td>Updating…(%)</td></tr>
  </table>
  <p class="validity-note"><strong>Valid for two (2) years from the date of membership or renewal.</strong></p>
</div>
<div id="passwordContainer">
  <p>Enter the password from your exam results email.</p>
  <input type="password" id="passwordInput" placeholder="Enter password">
  <button id="submitButton" onclick="checkPassword()">Submit</button>
</div>
<script>
let passwordEntered = false;
let attempts = 0;
function showPasswordInput() {
  if (!passwordEntered) {
    document.getElementById("passwordContainer").style.display = "block";
  } else {
    openTab('membership', document.getElementById("membershipBtn"));
  }
}
function checkPassword() {
  let passwordInput = document.getElementById("passwordInput");
  let membershipBtn = document.getElementById("membershipBtn");
  let passwordContainer = document.getElementById("passwordContainer");
  const correctPassword = '123123';
  if (passwordInput.value === correctPassword) {
    alert("Access Granted! Showing Membership Information.");
    passwordContainer.style.display = "none";
    passwordInput.value = "";
    passwordEntered = true;
    openTab('membership', membershipBtn);
    attempts = 0;
  } else {
    attempts++;
    alert("Incorrect password. You have " + (3 - attempts) + " attempts left.");
    if (attempts >= 3) {
      alert("Too many failed attempts. Please try again later.");
      membershipBtn.disabled = true;
      setTimeout(() => { membershipBtn.disabled = false; attempts = 0; }, 86400000);
    }
    passwordInput.value = "";
  }
}
function openTab(tabId, button) {
  document.querySelectorAll(".tab-content").forEach(tab => tab.classList.remove("active"));
  document.getElementById(tabId).classList.add("active");
  document.querySelectorAll(".tab-button").forEach(btn => btn.classList.remove("active"));
  button.classList.add("active");
}
</script>
</body>
</html>`;

/* The content of a new page: the template with this student's details.
   data: { photo, name, programName, membershipNo, finalGrade, password,
           since, until } — an empty field keeps what the template says.
   options: { logoUrl, template } — template is the content of the template
   page of the blog when it could be read.
   -> { content, notes } */
function newPageContent(data, options) {
  const opts = options || {};
  const d = data || {};
  const notes = [];
  let out = String(opts.template || PAGE_TEMPLATE);
  out = removeNoticeOfRatingButton(out).content;

  const picture = applyStudentPicture(out, text(d.photo) || BLANK_IMAGE);
  out = picture.content;
  if (!picture.found) notes.push("no student picture on the template");

  const cells = [
    ["NAME", d.name],
    ["CERTIFICATION PROGRAM", d.programName],
    ["MEMBERSHIP NUMBER", d.membershipNo],
    ["FINAL GRADE", d.finalGrade],
    ["SINCE", d.since],
    ["VALID UNTIL", d.until],
    ["DATE OF MEMBERSHIP", d.since]
  ];
  for (const [label, value] of cells) {
    if (!text(value)) continue;
    const set = setCell(out, label, value);
    out = set.content;
    if (!set.found) notes.push(`no ${label} on the template`);
  }

  if (text(d.password)) {
    const re = /correctPassword\s*=\s*(?:"[^"]*"|'[^']*')/;
    if (!re.test(out)) notes.push("no correctPassword on the template");
    else out = out.replace(re, () => "correctPassword = " + JSON.stringify(String(d.password)));
  }

  const logo = applyLogo(out, opts.logoUrl, { photo: text(d.photo) });
  out = logo.content;
  if (opts.logoUrl && !logo.found) notes.push("no certification logo on the template");

  return { content: out, notes };
}

/* The number at the end of a batch name ("153" of "NCB BATCH 153", "09" of
   "CBLP BATCH 09"); "" when it has none. A note in parentheses is not a
   batch number. */
function batchNumber(value) {
  const raw = normBatch(value).replace(/\s*\([^)]*\)\s*$/, "").trim();
  const m = /(\d+)\s*$/.exec(raw);
  return m ? String(Number(m[1])) : "";
}

/* Two ways of writing the same batch: "153", "BATCH 153" and "NCB BATCH 153"
   are one batch, "NCB BATCH 151" and "NCB BATCH 152" are two. */
function sameBatch(a, b) {
  const x = normBatch(a);
  const y = normBatch(b);
  if (!x || !y) return !x && !y;
  if (x === y) return true;
  const nx = batchNumber(x);
  const ny = batchNumber(y);
  if (!nx || !ny || nx !== ny) return false;
  const tx = x.replace(/\d+\s*$/, "").trim();
  const ty = y.replace(/\d+\s*$/, "").trim();
  return !tx || !ty || tx === ty || tx.endsWith(ty) || ty.endsWith(tx);
}

/* The BLOG DATES row of a program and batch:
     1. the batch as it is written ("NCB BATCH" = "NCB BATCH");
     2. the batch with a number ("NCB BATCH" ~ "NCB BATCH 153");
     3. the same batch number ("153" ~ "NCB BATCH 153", "BATCH 09" ~ "CBLP BATCH 09");
     4. the row without a number: the batch that comes after the numbered ones.
   null when the tab has no row for the program. */
function dateRowFor(program, batch, dateRows) {
  const wanted = normProgram(program);
  if (!wanted) return null;
  const rows = (dateRows || []).filter(r => normProgram(r.program) === wanted);
  if (!rows.length) return null;
  const exact = rows.find(r => batchRelation(batch, r.batch) === "exact");
  if (exact) return exact;
  const numbered = rows.find(r => batchRelation(batch, r.batch) === "numbered");
  if (numbered) return numbered;
  const number = batchNumber(batch);
  if (number) {
    const same = rows.find(r => batchNumber(r.batch) === number && sameBatch(batch, r.batch));
    if (same) return same;
  }
  const plain = rows.find(r => { const b = normBatch(r.batch); return !b || b === "ALL" || !batchNumber(b); });
  if (!plain) return null;
  /* An older batch never falls back on the row of the next one: its number
     must be newer than every numbered row. */
  if (!number) return plain;
  const newest = rows.map(r => Number(batchNumber(r.batch))).filter(n => n > 0).reduce((a, b) => Math.max(a, b), 0);
  return Number(number) > newest ? plain : null;
}

/* Only what Blogger accepts on a page update. The read-only fields of the
   answer (etag, author, blog, published, updated, url, selfLink, replies,
   status) make it refuse the request. */
function pagePayload(page, content) {
  return { title: text(page && page.title), content: String(content || "") };
}

/* ---------- what to work on ---------- */

const isDone = (status) => /^UPDATED$/i.test(text(status));

/* The BLOG UPDATES rows a run starts with, in sheet order.
   mode "pending": every row that is not marked UPDATED yet (NO CHANGE rows are
   checked again, like the Apps Script does); "all": every row, even the ones
   already marked UPDATED. `only` limits the run to the given row numbers. */
function planDetails(rows, options) {
  const opts = options || {};
  const cursor = Number(opts.cursor) || 0;
  const only = Array.isArray(opts.only) ? new Set(opts.only.map(Number)) : null;
  const plan = [];
  let skipped = 0;
  for (const row of rows || []) {
    if (row.row <= cursor) continue;
    if (only && !only.has(row.row)) continue;
    if (!only && opts.mode !== "all" && isDone(row.status)) continue;
    if (!row.pageId) { skipped++; continue; }
    plan.push(row);
  }
  return { plan, skipped };
}

/* What is still missing on a row before its page can be completed */
function missingFields(row) {
  const missing = [];
  if (!text(row.photo)) missing.push("photo");
  if (!text(row.membershipNo)) missing.push("membership number");
  if (text(row.finalGrade) === "") missing.push("final grade");
  if (!text(row.password)) missing.push("password");
  return missing;
}

/* The names a scan looked for, in the words a person can check against the
   folder: the same candidates the matcher built, plus the order a hand types
   them in ("LASTNAME, FIRSTNAME"). Nothing here decides anything; it is what
   the screen shows beside a student whose poster was not found. */
function missingKeys(row) {
  const out = [];
  const add = (value) => { const t = text(value); if (t && !out.includes(t)) out.push(t); };
  const full = normName(row && row.fullName);
  const last = normName(row && row.lastName);
  if (last && full.endsWith(" " + last)) {
    const first = full.slice(0, full.length - last.length).trim();
    add(last.toUpperCase() + ", " + first);
    add(first);
  }
  add(full);
  add(last);
  return out.filter(Boolean).slice(0, 4);
}

/* What a run would put on the page of one student, in the words of the page
   itself, so the screen can show it before anything is written: the numbers
   that travel with a result and the picture that goes on it. A field left
   empty is not a change, and is said that way. */
function previewFields(row, extra) {
  const r = row || {};
  const e = extra || {};
  const clean = (v) => (v === null || v === undefined ? "" : String(v).replace(/\s+/g, " ").trim());
  return [
    { label: "MEMBERSHIP NUMBER", value: clean(r.certNumber) || clean(e.membershipNo), note: "from the result" },
    { label: "FINAL GRADE", value: clean(e.finalGrade) || clean(r.grade), note: "from the result" },
    { label: "PASSWORD", value: clean(e.password), note: "the Del-rule password" },
    { label: "PICTURE", value: clean(e.pictureFrom) === "poster" ? "the poster" : clean(e.pictureFrom) ? "the 2x2" : "", note: "the picture of the page" },
    { label: "SINCE / VALID UNTIL", value: [clean(e.since), clean(e.until)].filter(Boolean).join(" / "), note: "the dates of the batch" }
  ].filter(f => f.value);
}

module.exports = {
  DEFAULT_SHEET_ID,
  DEFAULT_BLOG_ID,
  DEFAULT_PHOTO_WIDTH,
  DEFAULT_PHOTO_FOLDER_ID,
  DEFAULT_QR_FOLDER_ID,
  DEFAULT_QR_SIZE,
  TABS,
  MONTHS,
  PICTURE_WIDTH,
  STUDENT_IMAGE_STYLE,
  fail,
  text,
  normHeader,
  normProgram,
  normBatch,
  normEmail,
  colLetter,
  cellRange,
  columns,
  parseUpdates,
  parseDates,
  parsePages,
  parseStudents,
  parseSettings,
  studentsByEmail,
  batchRelation,
  matchPages,
  normName,
  assignByTitle,
  photoCandidates,
  fileBase,
  noPostFile,
  matchPhotos,
  sameNameButInitial,
  missingKeys,
  previewFields,
  toDate,
  formatDate,
  isoDate,
  addYears,
  generatePassword,
  sanitizePassword,
  sanitizeText,
  formatGrade,
  driveFileId,
  normalizePhoto,
  photoWidthOf,
  samePhoto,
  esc,
  PAGE_DISPLAY_STYLE_ID,
  PAGE_DISPLAY_CSS,
  applyPageDisplayStyle,
  removeNoticeOfRatingButton,
  hasPageDisplayStyle,
  hasCompactStudentImage,
  unesc,
  getTagAttribute,
  setTagAttribute,
  removeTagAttribute,
  setTagStyle,
  removeTagStyle,
  LOGO_STYLE_PROPS,
  cellPattern,
  setCell,
  readCell,
  applyStudentPicture,
  applyLogo,
  replaceDetails,
  replaceDates,
  readPageFields,
  PAGE_TEMPLATE,
  BLANK_IMAGE,
  newPageContent,
  batchNumber,
  sameBatch,
  dateRowFor,
  pagePayload,
  isDone,
  planDetails,
  missingFields
};
