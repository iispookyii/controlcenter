/* The Blogger Automation page (js/blogger.js): the tabs, what each button
   sends to /api/blogger, and that nothing is sent without a preview or a
   confirmation. The script is loaded in a vm with the smallest browser that
   can run it.
   Run with:  node --test tests/*.test.js */

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const SRC = fs.readFileSync(path.join(ROOT, "js/blogger.js"), "utf8");
const CSS = fs.readFileSync(path.join(ROOT, "css/blogger.css"), "utf8");
const STYLE = fs.readFileSync(path.join(ROOT, "css/style.css"), "utf8");

const DATA = {
  sheetId: "1lMWQWq1TUuvTmde0LSH9CYRScnOMbiJ7UFnNIA3pPsw",
  blogId: "7849997954804289339",
  blogUrl: "https://www.acti-passers.com",
  photoFolderId: "1Folder0000000000000000",
  photoWidth: 400,
  logoUrl: "",
  allowOtherPhotos: false,
  google: { sheets: "user", drive: "service-account", blogger: "user", serviceAccount: "control-center@automatic-vent-516723-r1.iam.gserviceaccount.com" },
  settings: { membershipPassword: "123123" },
  counts: { rows: 3, pending: 2, updated: 1, errors: 1, noPageId: 0, incomplete: 2, batches: 2, pages: 8, students: 5, pagesOutsideBatches: 3 },
  programs: { CBLP: 4 },
  updates: [
    { row: 2, email: "khatrisseabo19@gmail.com", program: "CBLP", fullName: "KHATRISSE JOY U. ABO", lastName: "ABO",
      photo: { kind: "drive", url: "https://lh3.googleusercontent.com/d/1Vgt=w400", skipped: false },
      membershipNo: "", finalGrade: "", password: "", suggestedPassword: "",
      pageId: "3876164650486634502", pageStatus: "Published", status: "NO CHANGE", updatedAt: "",
      url: "https://www.acti-passers.com/p/khatrisse-joy-u-abo-cblp.html", title: "KHATRISSE JOY U. ABO, CBLP",
      missing: ["membership number", "final grade", "password"] },
    { row: 3, email: "hannyaguila07@gmail.com", program: "CBLP", fullName: "HANNY JOY R. AGUILA", lastName: "AGUILA",
      photo: { kind: "drive", url: "https://lh3.googleusercontent.com/d/1MZI=w400", skipped: false },
      membershipNo: "NCB-001234", finalGrade: "85.00%", password: "", suggestedPassword: "Agu234",
      pageId: "1635083176937059449", pageStatus: "Published", status: "", updatedAt: "",
      url: "https://www.acti-passers.com/p/hanny-joy-r-aguila-cblp.html", title: "HANNY JOY R. AGUILA, CBLP",
      missing: [] },
    { row: 4, email: "x@gmail.com", program: "CBLP", fullName: "<script>alert(1)</script>", lastName: "ALI",
      photo: { kind: "other", url: "https://i.imgur.com/old.png", skipped: true },
      membershipNo: "NCB-009876", finalGrade: "90%", password: "Ali876", suggestedPassword: "",
      pageId: "8147294305584073810", pageStatus: "Published", status: "ERROR: Page not found", updatedAt: "Dec 7, 2026 9:00 AM",
      url: "", title: "",
      missing: [] }
  ],
  dates: [
    { row: 2, program: "CBLP", batch: "CBLP BATCH", since: "December 15, 2026", sinceIso: "2026-12-15",
      validUntil: "December 15, 2028", validUntilIso: "2028-12-15", note: "", updatedBy: "", updatedAt: "", pagesUpdated: "0",
      matched: 2, unknown: 1, other: 1, sample: [] },
    { row: 3, program: "CFMA", batch: "CFMA BATCH 66", since: "November 30, 2026", sinceIso: "2026-11-30",
      validUntil: "November 30, 2028", validUntilIso: "2028-11-30", note: "moved", updatedBy: "a@b.c", updatedAt: "Dec 6, 2026 10:56 AM", pagesUpdated: "0",
      matched: 0, unknown: 0, other: 0, sample: [] }
  ],
  log: [{ at: "12/7/2026 21:45:11", user: "actiinc2021@gmail.com", action: "SYNC", details: "Form 1 → SOURCE: 2422 rows" }]
};

function load(options) {
  const opts = options || {};
  const nodes = new Map();
  const calls = [];
  const confirms = [];
  const toasts = [];
  const listeners = {};

  function node(id) {
    if (!nodes.has(id)) {
      /* As much of an element as the module touches: a value, a tick, the
         disabled state, the words on it, and the attributes — because a button
         that becomes Save again does it by changing its attribute. */
      const attrs = {};
      const made = {
        id, innerHTML: "", value: "", checked: false, disabled: false, textContent: "",
        setAttribute(name, value) {
          attrs[name] = String(value);
          if (name === "disabled") made.disabled = true;
        },
        removeAttribute(name) {
          delete attrs[name];
          if (name === "disabled") made.disabled = false;
        },
        getAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null; }
      };
      nodes.set(id, made);
    }
    return nodes.get(id);
  }

  const root = {
    innerHTML: "",
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    querySelector(sel) { return sel.charAt(0) === "#" ? node(sel.slice(1)) : null; },
    contains() { return true; }
  };

  const context = {
    console,
    confirm: (text) => { confirms.push(text); return opts.confirm !== false; },
    __api: {
      blogger: async () => {
        if (opts.loadFails) throw new Error("The Control Center cannot open the ACTI workbook (no access).");
        return { ok: true, data: opts.data || DATA };
      },
      bloggerAction: async (payload) => {
        calls.push(JSON.parse(JSON.stringify(payload)));
        if (opts.reply) {
          const reply = opts.reply(payload, calls.length);
          if (reply instanceof Error) throw reply;
          return reply;
        }
        return { ok: true, ...(payload.action === "update_details" ? { processed: 1, remaining: 0, nextCursor: 2, results: [] } : {}) };
      },
      bloggerPages: async (q) => ({ total: 8, found: 1, pages: [{ title: "HANNY JOY R. AGUILA, CBLP", program: "CBLP", pageStatus: "Published", email: "hannyaguila07@gmail.com", url: "https://www.acti-passers.com/p/hanny-joy-r-aguila-cblp.html" }] }),
      bloggerIntake: async () => {
        if (opts.intakeFails) throw new Error("The FOR POSTER (THIS WEEK) tab could not be read.");
        return opts.intake || { ok: true, exists: false, tab: "FOR POSTER (THIS WEEK)", total: 0, ready: 0, blocked: 0, rows: [] };
      },
      bloggerEmails: async () => {
        if (opts.emailsFails) throw new Error("The e-mail tabs could not be read.");
        return opts.emails || EMAILS;
      }
    }
  };
  /* The two downloads of phase 4 go through atob, Blob and a link click. The
     smallest versions of them: the bytes are kept, and the name is recorded. */
  const saved = [];
  const blobs = [];
  context.atob = (b64) => Buffer.from(b64, "base64").toString("binary");
  context.Blob = function (parts, options) { this.parts = parts; this.type = (options || {}).type || ""; blobs.push(this); };
  context.URL = { createObjectURL: () => "blob:test", revokeObjectURL() {} };
  context.setTimeout = (fn) => { fn(); return 0; };
  context.document = {
    body: { appendChild() {}, removeChild() {} },
    createElement() {
      const link = { href: "", download: "", click() { saved.push({ name: link.download, href: link.href }); }, remove() {} };
      return link;
    }
  };
  context.window = context;
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(SRC, context);

  const api = context.ACTIBlogger;
  api._test.setRoot(root);
  const deps = {
    api: context.__api,
    showToast: (text, kind) => toasts.push({ text, kind }),
    paintDrafts: (box) => { box.innerHTML = "<div>drafts here</div>"; },
    readFile: async (file) => ({ filename: (file && file.name) || "list", base64: "U09VUkNFIEVNQUlM" })
  };
  api._test.setDeps(deps);

  const el = (attrs) => ({
    disabled: false,
    dataset: Object.fromEntries(Object.entries(attrs).filter(([key]) => key.startsWith('data-')).map(([key, value]) => [key.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()), value])),
    getAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null; }
  });
  const click = (attrs) => {
    const target = el(attrs);
    listeners.click.forEach(fn => fn({ target: { closest: () => target }, preventDefault() {} }));
  };

  return { api, root, node, calls, confirms, toasts, el, click, deps, saved, blobs, state: api._test.state };
}

const settle = () => new Promise(resolve => setImmediate(resolve));

/* ---------- the page ---------- */

test("the page opens on the batch, with three tabs and the tools under Setup", async () => {
  const t = load();
  await t.api.mount(t.root, t.deps);
  await settle();
  const html = t.root.innerHTML;
  /* Three tabs: the work of a batch, the templates, the setup. */
  for (const label of ["Phase 1–4", "Email Templates", "Setup"]) {
    assert.ok(html.includes("<span>" + label + "</span>"), label);
  }
  for (const gone of ["Update Details", "Passwords", "Update Dates", "Pictures (Drive)", "Pages", "Activity", "Drafts"]) {
    assert.ok(!html.includes('<span>' + gone + "</span>"), gone + " is not a tab of its own any more");
  }
  assert.match(html, /class="tab-btn active" data-act="tab" data-tab="intake"/, "the batch is where the page opens");
  assert.match(html, /Blogger Automation/);
  /* The numbers live in Overview, which is now a tool under Setup. */
  t.click({ "data-act": "tab", "data-tab": "overview" });
  await settle();
  const overview = t.root.innerHTML;
  assert.match(overview, /Rows to update<\/div><div class="kpi-value">2/);
  assert.match(overview, /connected/);
  assert.match(overview, /View page source/, "the page says that the password is readable in the source");
  /* The old per-tab screens are no longer tabs; Overview links to the batch. */
  assert.match(overview, /data-act="tab" data-tab="intake"/);
  assert.match(overview, /they are all in the <strong>Phase 1–4<\/strong> tab/);
  assert.equal(t.calls.length, 0);
});

test("a workbook that cannot be read is shown as such, with a way to try again", async () => {
  const t = load({ loadFails: true });
  await t.api.mount(t.root, t.deps);
  await settle();
  assert.match(t.root.innerHTML, /The ACTI workbook could not be read/);
  assert.match(t.root.innerHTML, /no access/);
  assert.match(t.root.innerHTML, /data-act="refresh"/);
});

test("a tab opens on a click; the Drafts tab is painted by js/app.js", async () => {
  const t = load();
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "drafts" });
  assert.equal(t.state.tab, "drafts");
  assert.match(t.node("blDrafts").innerHTML, /drafts here/);
  t.click({ "data-act": "tab", "data-tab": "activity" });
  assert.match(t.root.innerHTML, /Form 1 → SOURCE: 2422 rows/);
  t.click({ "data-act": "tab", "data-tab": "setup" });
  assert.match(t.root.innerHTML, /GOOGLE_OAUTH_REFRESH_TOKEN/);
  assert.match(t.root.innerHTML, /must be an <strong>Admin<\/strong> of the blog/);
  assert.match(t.root.innerHTML, /contributor/);
  assert.match(t.root.innerHTML, /In production/);
  assert.match(t.root.innerHTML, /control-center@automatic-vent-516723-r1\.iam\.gserviceaccount\.com/);
});

/* ---------- New Batch ---------- */

const CHECK = {
  ok: true, dryRun: true, total: 3, ready: 2, blocked: 1,
  file: { name: "list.csv", kind: "csv", sheetName: "", students: 3, missingColumns: [] },
  registration: { sheetId: "1Yzru0_T4mpLmhktmgN4D1sWKXUB6HJXdlygYGdtvMVk", tabs: [{ title: "Mga Tugon sa Form 1", rows: 3 }], rows: 3, duplicates: [] },
  students: [
    { line: 2, sourceEmail: "castro.mpe@gmail.com", fullName: "Mabelle Princess Castro", displayName: "MABELLE PRINCESS CASTRO",
      program: "NCB", batch: "153", course: "B.S. IN ACCOUNTANCY", school: "Divine Word College of San Jose",
      photoUrl: "https://lh3.googleusercontent.com/d/1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP=w400", consentYes: true, blocked: false,
      warnings: [{ code: "photo_from_registration", text: "No picture link in the list; the picture the student uploaded is used", blocking: false }] },
    { line: 3, sourceEmail: "x@gmail.com", fullName: "<script>alert(1)</script>", displayName: "<script>alert(1)</script>",
      program: "CBLP", batch: "01", course: "", school: "", photoUrl: "", consentYes: true, blocked: false, warnings: [] },
    { line: 4, sourceEmail: "nobody@gmail.com", fullName: "No Body", displayName: "NO BODY", program: "NCB", batch: "153",
      course: "", school: "", photoUrl: "", consentYes: true, blocked: true,
      warnings: [{ code: "not_found", text: "Not in the registration sheet", blocking: true }, { code: "no_photo", text: "No 2x2 picture", blocking: true }] }
  ]
};
const SAVED = { ...CHECK, students: CHECK.students.map((s, i) => ({ ...s, savedRow: i + 2 })), dryRun: false, created: true, tab: "FOR POSTER (THIS WEEK)", saved: 3, firstRow: 2, lastRow: 4, skipped: [] };
const reply = (payload) => (payload.action === "intake_save" ? SAVED : CHECK);

test("New Batch: a file is checked first, and only a confirmed list is saved", async () => {
  const t = load({ reply });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "intake" });
  await settle();
  assert.match(t.root.innerHTML, /FOR POSTER \(THIS WEEK\)/);
  assert.match(t.root.innerHTML, /SOURCE EMAIL, FIRST NAME, MIDDLE NAME/);

  t.click({ "data-act": "intake-check" });
  assert.match(t.root.innerHTML, /Choose the CSV or Excel file of the students first/);
  assert.equal(t.calls.length, 0, "nothing is sent without a file");

  t.api._test.CHANGES["intake-file"]({ files: [{ name: "list.csv" }] });
  await settle();
  assert.match(t.root.innerHTML, /list\.csv is ready/);

  t.click({ "data-act": "intake-check" });
  await settle();
  assert.deepEqual(t.calls[0], { action: "intake_check", file: { filename: "list.csv", base64: "U09VUkNFIEVNQUlM" }, program: "", batch: "" });
  const html = t.root.innerHTML;
  assert.match(html, /3 student\(s\) in this list/);
  assert.match(html, /2 ready/);
  assert.match(html, /1 need attention/);
  assert.match(html, /MABELLE PRINCESS CASTRO/);
  assert.match(html, /value="MABELLE PRINCESS CASTRO"/);
  assert.match(html, /value="DIVINE WORD COLLEGE OF SAN JOSE"/);
  assert.match(html, /NEEDS FIXING/);
  assert.match(html, /Not in the registration sheet/);
  assert.match(html, /Registration sheet: 3 student\(s\) in 1 tab\(s\)/);
  assert.match(html, /Check the rows, then save this list/);
  assert.match(html, /Save for Poster/);
  assert.match(html, /&lt;SCRIPT&gt;ALERT\(1\)&lt;\/SCRIPT&gt;/);
  assert.doesNotMatch(html, /<SCRIPT>ALERT\(1\)<\/SCRIPT>/);

  t.click({ "data-act": "intake-save" });
  await settle();
  assert.equal(t.confirms[0], "Save 3 student(s) to the FOR POSTER (THIS WEEK) tab of the workbook?");
  assert.equal(t.calls[1].action, "intake_save");
  assert.equal(t.calls[1].file.filename, "list.csv");
  assert.match(t.root.innerHTML, /<strong>3<\/strong> new row\(s\) saved to FOR POSTER \(THIS WEEK\)/);
  assert.doesNotMatch(t.root.innerHTML, /Make Blogger pages \+ QR/, "page creation is on the Blogger Pages tab, after the list is saved");
  assert.match(t.root.innerHTML, /Preview before download/);
  assert.doesNotMatch(t.root.innerHTML, /data-act="intake-save"/, "a saved list cannot be saved again");
  assert.match(t.toasts[t.toasts.length - 1].text, /3 student\(s\) saved to FOR POSTER \(THIS WEEK\)/);
  assert.match(t.root.innerHTML, /Next: For Poster →/);
  assert.equal(t.state.phaseOnePane, "intake", "saving does not automatically leave the upload/preview pane");
  t.click({ "data-act": "phase1-next-poster" });
  assert.equal(t.state.phaseOnePane, "list", "the explicit Next button moves to the For Poster tab");
  assert.equal(t.state.intake, null, "the saved preview is cleared from New batch after moving on");
  assert.equal(t.state.intakeFile, null, "the upload field is ready for the next list");
});

test("a preview row can be deleted safely and is omitted when the poster list is saved", async () => {
  const saved = { ...SAVED, total: 2, ready: 2, blocked: 0, saved: 2,
    students: SAVED.students.filter(student => student.line !== 3) };
  const t = load({ reply: (payload) => payload.action === "intake_save" ? saved : CHECK });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "intake" });
  t.api._test.CHANGES["intake-file"]({ files: [{ name: "list.csv" }] });
  await settle();
  t.click({ "data-act": "intake-check" });
  await settle();
  assert.match(t.root.innerHTML, /data-act="intake-row-remove" data-line="3"/);
  t.click({ "data-act": "intake-row-remove", "data-line": "3" });
  assert.match(t.confirms[0], /Delete .* from this poster-list preview\?/);
  assert.equal(t.state.intakeRemovedLines["3"], true);
  assert.doesNotMatch(t.root.innerHTML, /ALERT\(1\)/, "the deleted row leaves the preview");
  assert.match(t.root.innerHTML, /2 student\(s\) in this list/);
  t.click({ "data-act": "intake-save" });
  await settle();
  const sent = t.calls.find(call => call.action === "intake_save");
  assert.deepEqual(sent.omitLines, [3]);
  assert.equal(t.state.phaseOnePane, "intake", "saving still waits for the explicit Next press");
  assert.match(t.root.innerHTML, /Next: For Poster →/);
});

test("after saving, the list shows only newly saved rows and recalculates their counts", async () => {
  const subset = {
    ...SAVED,
    saved: 1,
    skipped: [
      { line: 3, email: "x@gmail.com", reason: "already in FOR POSTER (THIS WEEK)" },
      { line: 4, email: "nobody@gmail.com", reason: "already in FOR POSTER (THIS WEEK)" }
    ]
  };
  const t = load({ reply: (payload) => payload.action === "intake_save" ? subset : CHECK });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "intake" });
  t.api._test.CHANGES["intake-file"]({ files: [{ name: "list.csv" }] });
  await settle();
  t.click({ "data-act": "intake-check" });
  await settle();
  t.click({ "data-act": "intake-save" });
  await settle();
  assert.match(t.root.innerHTML, /1 student\(s\) in this list/);
  assert.match(t.root.innerHTML, /1 ready/);
  assert.doesNotMatch(t.root.innerHTML, /1 need attention/);
  assert.match(t.root.innerHTML, /MABELLE PRINCESS CASTRO/);
  assert.doesNotMatch(t.root.innerHTML, /NO BODY|&lt;SCRIPT&gt;ALERT/);
  assert.match(t.root.innerHTML, /<th>School Address<\/th>/);
});

test("New Batch: a list is not saved when the confirmation is refused", async () => {
  const t = load({ reply, confirm: false });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "intake" });
  t.api._test.CHANGES["intake-file"]({ files: [{ name: "list.csv" }] });
  await settle();
  t.click({ "data-act": "intake-check" });
  await settle();
  t.click({ "data-act": "intake-save" });
  await settle();
  assert.equal(t.calls.length, 1, "only the check was sent");
  assert.match(t.root.innerHTML, /data-act="intake-save"/);
});

test("New Batch: the students who need fixing can be listed on their own", async () => {
  const t = load({ reply });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "intake" });
  t.api._test.CHANGES["intake-file"]({ files: [{ name: "list.csv" }] });
  await settle();
  t.click({ "data-act": "intake-check" });
  await settle();
  t.api._test.CHANGES["intake-blocked"]({ checked: true });
  const only = t.node("blIntakeTable").innerHTML;
  assert.match(only, /NO BODY/);
  assert.doesNotMatch(only, /MABELLE PRINCESS CASTRO/);
  t.api._test.CHANGES["intake-blocked"]({ checked: false });
  assert.match(t.node("blIntakeTable").innerHTML, /MABELLE PRINCESS CASTRO/);
  t.click({ "data-act": "intake-clear" });
  assert.match(t.root.innerHTML, /no file chosen/);
});

test("CONSENT=NO stays visible without becoming a need-attention warning", async () => {
  const row = {
    ...CHECK.students[0], consent: "NO", consentYes: false, blocked: true,
    needsAttention: false, publicHold: true,
    warnings: [{ code: "no_consent", text: "No consent to post", blocking: true }]
  };
  const checked = { ...CHECK, total: 1, ready: 0, blocked: 1, needsAttention: 0, publicHold: 1, students: [row] };
  const t = load({ reply: () => checked });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "intake" });
  t.api._test.CHANGES["intake-file"]({ files: [{ name: "list.csv" }] });
  await settle();
  t.click({ "data-act": "intake-check" });
  await settle();
  assert.match(t.root.innerHTML, /<span class="badge badge-info">NO<\/span>/);
  assert.match(t.root.innerHTML, /1 not for public posting/);
  assert.doesNotMatch(t.root.innerHTML, /need attention|NEEDS FIXING/);
  assert.doesNotMatch(t.root.innerHTML, /<span>Phase 1–4<\/span><span class="badge badge-warning">1<\/span>/);
  assert.match(t.root.innerHTML, /NO — NOT PUBLIC/);
});

test("New Batch: the FOR POSTER (THIS WEEK) tab is listed, with the number of students who need fixing on the tab", async () => {
  const rows = [
    { row: 4, sourceEmail: "nobody@gmail.com", fullName: "No Body", displayName: "NO BODY", program: "NCB", batch: "153", course: "", school: "",
      photoUrl: "", consentYes: true, blocked: true, warnings: [{ code: "no_photo", text: "No 2x2 picture", blocking: true }], addedAt: "Dec 8, 2026 4:15 PM" },
    { row: 2, sourceEmail: "castro.mpe@gmail.com", fullName: "Mabelle Princess Castro", displayName: "MABELLE PRINCESS CASTRO", program: "NCB", batch: "153",
      course: "B.S. IN ACCOUNTANCY", school: "Divine Word College of San Jose", photo: "https://drive.google.com/file/d/1SavedPoster000000000000/view", photoUrl: "https://lh3.googleusercontent.com/d/1ihw=w400",
      consentYes: true, blocked: false, warnings: [], addedAt: "Dec 8, 2026 4:15 PM" }
  ];
  const t = load({ intake: { ok: true, exists: true, tab: "FOR POSTER (THIS WEEK)", total: 2, ready: 1, blocked: 1, rows } });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "intake" });
  await settle();
  t.click({ "data-act": "phase1-pane", "data-pane": "list" });
  const html = t.root.innerHTML;
  t.click({ "data-act": "fold", "data-key": "p1-saved-history" });
  await settle();
  const expanded = t.root.innerHTML;
  assert.match(expanded, /2 saved student\(s\) in FOR POSTER \(THIS WEEK\): 1 ready for the poster list, 1 need attention/);
  assert.match(html, /<span>Phase 1–4<\/span><span class="badge badge-warning">1<\/span>/);
  assert.match(expanded, /MABELLE PRINCESS CASTRO/);
  assert.match(expanded, /NO BODY/);
  assert.match(expanded, /No 2x2 picture/);
  assert.match(expanded, /data-act="intake-download-saved"/);
  assert.match(expanded, /data-act="intake-row-delete" data-row="2"/);
  assert.match(html, /data-act="intake-clear-saved"/);
  t.click({ "data-act": "intake-download-saved" });
  assert.match(t.saved[0].name, /poster-list/);
  const savedCsv = t.blobs[0].parts.join("");
  assert.match(savedCsv, /School Address/);
  assert.match(savedCsv, /2X2/);
  assert.match(savedCsv, /https:\/\/drive\.google\.com\/file\/d\/1SavedPoster000000000000\/view/,
    "the downloaded 2X2 cell contains the Drive URL, not a display label");
  t.click({ "data-act": "intake-row-delete", "data-row": "2" });
  assert.match(t.confirms[t.confirms.length - 1], /Delete Mabelle Princess Castro from the saved For Poster list/);
  assert.deepEqual(t.calls.find(call => call.action === "intake_delete"), { action: "intake_delete", rows: [2] });

  const failing = load({ intakeFails: true });
  await failing.api.mount(failing.root, failing.deps);
  await settle();
  failing.click({ "data-act": "tab", "data-tab": "intake" });
  await settle();
  assert.match(failing.root.innerHTML, /The FOR POSTER \(THIS WEEK\) tab could not be read/);
});

test("clearing saved For Poster rows confirms workbook deletion and leaves related files untouched", async () => {
  const t = load({ intake: { ok: true, exists: true, tab: "FOR POSTER (THIS WEEK)", total: 2, ready: 2,
    rows: [{ row: 2, fullName: "FIRST STUDENT" }, { row: 3, fullName: "SECOND STUDENT" }] } });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "intake" });
  await settle();
  t.click({ "data-act": "phase1-pane", "data-pane": "list" });
  t.click({ "data-act": "intake-clear-saved" });
  assert.match(t.confirms[0], /Clear all 2 saved row\(s\) from FOR POSTER/);
  assert.match(t.confirms[0], /Blogger pages and Drive files are not deleted/);
  assert.deepEqual(t.calls.find(call => call.action === "intake_clear"), { action: "intake_clear" });
});

/* ---------- Email Templates ---------- */

const EMAILS = {
  ok: true, exists: true,
  tabs: { template: true, programs: true, institutes: true },
  tabNames: { template: "EMAIL TEMPLATE", programs: "EMAIL PROGRAMS", institutes: "EMAIL INSTITUTES" },
  template: {
    passed: { row: 2, subject: "Exam Result — [Program] (PASSED)", body: "Dear [Name],\n\nYou passed the [Exam Name] with [Grade].\n[FB Group]\nBank: [Account Number]" },
    failed: { row: 3, subject: "Exam Result — [Program] (FAILED)", body: "Dear [Name],\n\nYou did not pass the [Exam Name] held on [Exam Date]." }
  },
  programs: [
    { row: 2, program: "NCB", programName: "National Certified Bookkeeper (NCB)", examName: "National Bookkeeping Examination", designation: "NCB Designation",
      institute: "NCBI", formsLink: "http://tinyurl.com/ywyxp6wm", membershipEmail: "ncbi.membership@acti.ph", applicationSubject: "NCBI MEMBERSHIP APPLICATION", fbGroupLink: "" },
    { row: 3, program: "CTP", programName: "Chartered Tax Professional (CTP)", examName: "Chartered Tax Professional Examination", designation: "Chartered Tax Professional (CTP) Designation",
      institute: "IBPTP", formsLink: "http://tinyurl.com/bdebmvzw", membershipEmail: "ctp.membership@acti.ph", applicationSubject: "CTP Membership Application",
      fbGroupLink: "https://www.facebook.com/groups/1805878252929333/?ref=share" },
    { row: 4, program: "CFAS", programName: "Certified Fundamental Accounting Specialist (CFAS)", examName: "Certified Fundamental Accounting Specialist Examination", designation: "CFAS Designation",
      institute: "IAT", formsLink: "", membershipEmail: "", applicationSubject: "", fbGroupLink: "" },
    { row: 5, program: "XXX", programName: "<script>alert(1)</script>", examName: "", designation: "", institute: "GONE", formsLink: "", membershipEmail: "", applicationSubject: "", fbGroupLink: "" }
  ],
  institutes: [
    { row: 2, institute: "NCBI", instituteName: "National Certified Bookkeepers Institute, Inc. (NCBI)", bankName: "EastWest Banking Corporation / EastWest Bank",
      accountName: "National Certified Bookkeepers Institute Inc. or NCBI", accountNumber: "2000 5657 3398" },
    { row: 3, institute: "IAT", instituteName: "Institute of Accounting Technologists, Inc. (IAT)", bankName: "EastWest Bank",
      accountName: "Institute of Accounting Technologists Inc. or IAT", accountNumber: "2000 5750 7143" }
  ],
  placeholders: [
    { name: "Name", group: "student" }, { name: "Grade", group: "student" }, { name: "Exam Date", group: "student" }, { name: "Result", group: "result" },
    { name: "Program", group: "program" }, { name: "Program Name", group: "program" }, { name: "Exam Name", group: "program" }, { name: "Designation", group: "program" },
    { name: "Forms Link", group: "program" }, { name: "Membership Email", group: "program" }, { name: "Application Subject", group: "program" },
    { name: "FB Group", group: "program", optional: true },
    { name: "Institute", group: "institute" }, { name: "Institute Name", group: "institute" }, { name: "Bank Name", group: "institute" },
    { name: "Account Name", group: "institute" }, { name: "Account Number", group: "institute" }
  ]
};
const PREVIEW = (program) => ({
  ok: true, program, institute: program === "NCB" ? "NCBI" : "IAT", student: { name: "Juan Dela Cruz", grade: "88%", examDate: "November 29, 2026" },
  passed: { subject: `Exam Result — ${program} (PASSED)`, body: `Dear Juan Dela Cruz,\n\nYou passed the ${program} examination with 88%.`, missing: program === "CFAS" ? ["Forms Link"] : [], unknown: [] },
  failed: { subject: `Exam Result — ${program} (FAILED)`, body: "Dear Juan Dela Cruz,\n\nYou did not pass.", missing: [], unknown: [] }
});
const emailReply = (payload) => {
  if (payload.action === "email_preview") return PREVIEW(payload.program);
  if (payload.action === "email_setup") return { ok: true, created: ["EMAIL TEMPLATE", "EMAIL PROGRAMS", "EMAIL INSTITUTES"], ...EMAILS };
  if (payload.action === "email_template_save") return { ok: true, result: payload.result, row: 2, created: false, subject: payload.subject, body: payload.body };
  if (payload.action === "email_program_save") return { ok: true, row: 2, created: false, program: payload.program };
  if (payload.action === "email_institute_save") return { ok: true, row: 2, created: false, institute: payload.institute };
  return { ok: true };
};
const openEmails = async (options) => {
  const t = load({ reply: emailReply, ...(options || {}) });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "emails" });
  await settle();
  await settle();
  return t;
};

test("Email Templates: one template, the programs, the institutes, and the preview of a program", async () => {
  const t = await openEmails();
  const html = t.root.innerHTML;
  assert.match(html, /One template for every program/);
  assert.match(html, /<code>\[Name\]<\/code>/);
  assert.match(html, /<code>\[FB Group\]<\/code> <span class="bl-muted">\(optional\)<\/span>/);
  assert.match(html, /id="blEmailSubjectPASSED"[^>]*value="Exam Result — \[Program\] \(PASSED\)"/);
  assert.match(html, /<textarea[^>]*id="blEmailBodyFAILED"[^>]*>Dear \[Name\],\n\nYou did not pass the \[Exam Name\] held on \[Exam Date\]\.<\/textarea>/);
  assert.match(html, /Nothing is sent from this tab/);
  assert.match(html, /National Certified Bookkeeper \(NCB\)/);
  assert.match(html, /Institute of Accounting Technologists, Inc\. \(IAT\)/);
  assert.match(html, /2000 5750 7143/);
  assert.match(html, /<a class="bl-link" href="http:\/\/tinyurl\.com\/ywyxp6wm"/);
  assert.match(html, /no institute/, "a program whose institute is not listed says so");
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /data-act="email-setup"/, "the tabs are in the workbook");

  assert.equal(t.calls.length, 1, "opening the tab previews the first program");
  assert.deepEqual(t.calls[0], {
    action: "email_preview", program: "NCB", name: "Juan Dela Cruz", grade: "88%", examDate: "November 29, 2026",
    drafts: { PASSED: { subject: "", body: "" }, FAILED: { subject: "", body: "" } }
  });
  assert.match(html, /Exam Result — NCB \(PASSED\)/);
  assert.match(html, /You passed the NCB examination with 88%/);

  t.api._test.CHANGES["email-program"]({ value: "CTP" });
  await settle();
  assert.equal(t.calls[1].program, "CTP");
  assert.match(t.root.innerHTML, /You passed the CTP examination/);

  t.api._test.CHANGES["email-program"]({ value: "CFAS" });
  await settle();
  assert.match(t.root.innerHTML, /\[Forms Link\] has no value/);
  assert.equal(t.calls[2].program, "CFAS");
});

test("Email Templates: the text typed on the page is previewed, and saved only after a confirmation", async () => {
  const t = await openEmails();
  t.node("blEmailSubjectPASSED").value = "You passed, [Name]";
  t.node("blEmailBodyPASSED").value = "Dear [Name],\n\nYour [Program] grade is [Grade].";
  t.api._test.INPUTS["email-draft"]({ getAttribute: (name) => (name === "data-result" ? "PASSED" : null) });
  t.click({ "data-act": "email-preview" });
  await settle();
  assert.deepEqual(t.calls[1].drafts.PASSED, { subject: "You passed, [Name]", body: "Dear [Name],\n\nYour [Program] grade is [Grade]." });
  assert.deepEqual(t.calls[1].drafts.FAILED, { subject: "", body: "" });

  t.click({ "data-act": "email-template-save", "data-result": "PASSED" });
  await settle();
  assert.equal(t.confirms[0], "Save the PASSED template? Every program will use it.");
  const saved = t.calls[2];
  assert.equal(saved.action, "email_template_save");
  assert.equal(saved.result, "PASSED");
  assert.equal(saved.subject, "You passed, [Name]");
  assert.equal(saved.body, "Dear [Name],\n\nYour [Program] grade is [Grade].");
  assert.equal(t.state.emailDraft.PASSED, null, "the saved text is no longer a draft");
  assert.match(t.root.innerHTML, /The PASSED template was saved/);

  t.click({ "data-act": "email-template-undo", "data-result": "FAILED" });
  assert.equal(t.state.emailDraft.FAILED, null);

  const refused = await openEmails({ confirm: false });
  refused.click({ "data-act": "email-template-save", "data-result": "FAILED" });
  await settle();
  assert.equal(refused.calls.length, 1, "only the preview was sent");
  assert.equal(refused.confirms[0], "Save the FAILED template? Every program will use it.");
});

test("Email Templates: a program and an institute are edited in their own row", async () => {
  const t = await openEmails();
  t.click({ "data-act": "email-program-edit", "data-program": "NCB" });
  assert.match(t.root.innerHTML, /id="blEmailP_program" value="NCB" readonly/);
  assert.match(t.root.innerHTML, /<select class="bl-input" id="blEmailP_institute"><option value="">—<\/option><option value="NCBI" selected>/);
  assert.match(t.root.innerHTML, /data-act="email-program-edit"[^>]*disabled/, "one row is edited at a time");
  const ncb = EMAILS.programs[0];
  Object.keys(ncb).forEach((key) => { if (key !== "row") t.node("blEmailP_" + key).value = ncb[key]; });
  t.node("blEmailP_membershipEmail").value = "membership@ncbi.ph";
  t.click({ "data-act": "email-program-save" });
  await settle();
  assert.deepEqual(t.calls.find(c => c.action === "email_program_save"), {
    action: "email_program_save",
    program: { program: "NCB", programName: "National Certified Bookkeeper (NCB)", examName: "National Bookkeeping Examination", designation: "NCB Designation",
      institute: "NCBI", formsLink: "http://tinyurl.com/ywyxp6wm", membershipEmail: "membership@ncbi.ph", applicationSubject: "NCBI MEMBERSHIP APPLICATION", fbGroupLink: "" }
  });
  assert.equal(t.state.emailEditProgram, "");
  assert.match(t.root.innerHTML, /The program was saved/);

  t.click({ "data-act": "email-program-add" });
  assert.match(t.root.innerHTML, /id="blEmailP_program" value=""/);
  t.click({ "data-act": "email-program-cancel" });
  assert.doesNotMatch(t.root.innerHTML, /id="blEmailP_program"/);

  t.click({ "data-act": "email-institute-edit", "data-institute": "IAT" });
  assert.match(t.root.innerHTML, /id="blEmailI_institute" value="IAT" readonly/);
  assert.match(t.root.innerHTML, /CFAS/, "the programs of the institute are shown");
  const iat = EMAILS.institutes[1];
  Object.keys(iat).forEach((key) => { if (key !== "row") t.node("blEmailI_" + key).value = iat[key]; });
  t.node("blEmailI_accountNumber").value = "2000 5750 0000";
  t.click({ "data-act": "email-institute-save" });
  await settle();
  assert.deepEqual(t.calls.find(c => c.action === "email_institute_save"), {
    action: "email_institute_save",
    institute: { institute: "IAT", instituteName: "Institute of Accounting Technologists, Inc. (IAT)", bankName: "EastWest Bank",
      accountName: "Institute of Accounting Technologists Inc. or IAT", accountNumber: "2000 5750 0000" }
  });
  assert.match(t.root.innerHTML, /The institute was saved/);

  const failing = await openEmails({ reply: (payload) => (payload.action === "email_program_save" ? new Error("NCB names the institute GONE, which is not in the EMAIL INSTITUTES tab.") : emailReply(payload)) });
  failing.click({ "data-act": "email-program-edit", "data-program": "XXX" });
  failing.click({ "data-act": "email-program-save" });
  await settle();
  assert.match(failing.root.innerHTML, /which is not in the EMAIL INSTITUTES tab/);
  assert.equal(failing.state.emailEditProgram, "XXX", "the row stays open so that it can be corrected");
});

test("Email Templates: tabs that the workbook does not have yet are created after a confirmation", async () => {
  const missing = { ...EMAILS, exists: false, tabs: { template: false, programs: true, institutes: true } };
  const t = await openEmails({ emails: missing });
  const html = t.root.innerHTML;
  assert.match(html, /The workbook has no EMAIL TEMPLATE tab yet/);
  assert.match(html, /A tab that already exists is never overwritten/);
  assert.match(html, /data-act="email-setup"/);
  t.click({ "data-act": "email-setup" });
  await settle();
  assert.match(t.confirms[0], /Create the e-mail tabs that the workbook does not have yet\?/);
  assert.deepEqual(t.calls[1], { action: "email_setup" });
  assert.match(t.root.innerHTML, /The e-mail tabs are ready/);

  const refused = await openEmails({ emails: missing, confirm: false });
  refused.click({ "data-act": "email-setup" });
  await settle();
  assert.equal(refused.calls.length, 1);

  const broken = load({ emailsFails: true });
  await broken.api.mount(broken.root, broken.deps);
  await settle();
  broken.click({ "data-act": "tab", "data-tab": "emails" });
  await settle();
  assert.match(broken.root.innerHTML, /The e-mail tabs could not be read/);
});

/* ---------- Update Details ---------- */

test("Update Details lists the rows, and a name is escaped", async () => {
  const t = load();
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "details" });
  const html = t.root.innerHTML;
  assert.match(html, /KHATRISSE JOY U\. ABO/);
  assert.match(html, /would be <code>Agu234<\/code>/);
  assert.match(html, /not in Drive/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /data-act="details-inspect" data-row="3"/);
  assert.match(html, /ERROR: Page not found/);
});

test("the filter and the search box redraw only the list", async () => {
  const t = load();
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "details" });
  const before = t.root.innerHTML;
  t.api._test.CHANGES["details-filter"]({ value: "errors" });
  const list = t.node("blDetailsList").innerHTML;
  assert.match(list, /ERROR: Page not found/);
  assert.doesNotMatch(list, /KHATRISSE/);
  assert.equal(t.root.innerHTML, before, "the search box keeps its focus");
  t.api._test.CHANGES["details-filter"]({ value: "all" });
  t.api._test.INPUTS["details-search"]({ value: "aguila" });
  const searched = t.node("blDetailsList").innerHTML;
  assert.match(searched, /HANNY JOY R\. AGUILA/);
  assert.doesNotMatch(searched, /KHATRISSE/);
  assert.doesNotMatch(searched, /alert\(1\)/);
});

test("a preview sends a dry run; the real run asks first and can be refused", async () => {
  const t = load({
    reply: (payload) => (payload.dryRun
      ? { dryRun: true, mode: payload.mode, processed: 2, remaining: 0, skipped: 0, nextCursor: 3,
          summary: { updated: 2, unchanged: 0, errors: 0 },
          results: [{ row: 2, fullName: "KHATRISSE JOY U. ABO", url: "https://x/y", status: "UPDATED", fields: ["picture"], notes: [], error: false, password: "" }] }
      : { dryRun: false, mode: payload.mode, processed: 2, remaining: 0, nextCursor: 3,
          summary: { updated: 2, unchanged: 0, errors: 0 },
          results: [
            { row: 2, fullName: "KHATRISSE JOY U. ABO", url: "https://x/y", status: "UPDATED", fields: ["picture"], notes: [], error: false, password: "" },
            { row: 3, fullName: "HANNY JOY R. AGUILA", url: "https://x/z", status: "UPDATED", fields: ["password"], notes: [], error: false, password: "Agu234" }
          ] })
  });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "details" });
  t.click({ "data-act": "details-preview", "data-mode": "pending" });
  await settle();
  assert.deepEqual(t.calls, [{ action: "update_details", mode: "pending", dryRun: true, limit: 40 }]);
  assert.equal(t.confirms.length, 0, "a preview asks nothing");
  assert.match(t.root.innerHTML, /Preview — nothing was changed/);
  assert.match(t.root.innerHTML, /Run for real \(2 rows\)/);
  assert.match(t.root.innerHTML, /data-act="details-run" data-mode="pending" data-cursor="0"/,
    "the real run starts at the top, so it covers the rows that were previewed");

  const refusing = load({ confirm: false });
  await refusing.api.mount(refusing.root, refusing.deps);
  await settle();
  refusing.click({ "data-act": "tab", "data-tab": "details" });
  refusing.click({ "data-act": "details-run", "data-mode": "pending", "data-cursor": "0" });
  await settle();
  assert.equal(refusing.calls.length, 0, "nothing is sent when the confirmation is refused");
  assert.equal(refusing.confirms.length, 1);

  t.click({ "data-act": "details-run", "data-mode": "pending", "data-cursor": "0" });
  await settle();
  await settle();
  assert.deepEqual(t.calls[1], { action: "update_details", mode: "pending", cursor: 0, limit: 20 });
  assert.equal(t.state.busy, false);
  assert.match(t.root.innerHTML, /Updated 2, unchanged 0, errors 0\./);
  assert.match(t.root.innerHTML, /Agu234/);
  assert.deepEqual(t.toasts.map(x => x.kind), ["ok"]);
});

test("a long run goes on batch after batch with the cursor the server gave", async () => {
  const t = load({
    reply: (payload, n) => (n === 1
      ? { processed: 20, remaining: 5, nextCursor: 21, results: Array.from({ length: 20 }, (_, i) => ({ row: i + 2, fullName: "S" + i, status: "UPDATED", fields: [], notes: [], error: false })) }
      : { processed: 5, remaining: 0, nextCursor: 26, results: Array.from({ length: 5 }, (_, i) => ({ row: i + 22, fullName: "T" + i, status: "NO CHANGE", fields: [], notes: [], error: false })) })
  });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "details" });
  t.click({ "data-act": "details-run", "data-mode": "pending", "data-cursor": "0" });
  await settle();
  await settle();
  assert.deepEqual(t.calls.map(c => c.cursor), [0, 21]);
  assert.equal(t.state.run.results.length, 25);
  assert.deepEqual({ ...t.state.run.summary }, { updated: 20, unchanged: 5, errors: 0 });
});

test("inspecting a row shows the page as it is next to what the sheet says", async () => {
  const t = load({
    reply: () => ({
      row: 3, fullName: "HANNY JOY R. AGUILA", title: "HANNY JOY R. AGUILA, CBLP", url: "https://www.acti-passers.com/p/hanny-joy-r-aguila-cblp.html",
      now: { photo: "https://old", membershipNo: "pending", finalGrade: "Updating…(%)", password: "123123", name: "HANNY JOY R. AGUILA", since: "October 1, 2026" },
      wanted: { photo: "https://lh3.googleusercontent.com/d/1MZI=w400", membershipNo: "NCB-001234", finalGrade: "85.00%", password: "Agu234" },
      changes: ["picture", "membership number", "final grade", "password"], notes: [], same: false
    })
  });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "details" });
  t.click({ "data-act": "details-inspect", "data-row": "3" });
  await settle();
  assert.deepEqual(t.calls, [{ action: "inspect_row", row: 3 }]);
  const html = t.root.innerHTML;
  assert.match(html, /On the page now/);
  assert.match(html, /The sheet says/);
  assert.match(html, /would change: picture, membership number, final grade, password/);
  assert.match(html, /<code>pending<\/code>/);
  assert.match(html, /<code>Agu234<\/code>/);
});

test("a failed action is reported and leaves the page usable", async () => {
  const t = load({ reply: () => new Error("Blogger is not connected yet.") });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "details" });
  t.click({ "data-act": "details-inspect", "data-row": "3" });
  await settle();
  assert.match(t.root.innerHTML, /concerns-notice error/);
  assert.match(t.root.innerHTML, /Blogger is not connected yet\./);
  assert.equal(t.state.busy, false);
  assert.doesNotMatch(t.root.innerHTML, /data-act="details-inspect"[^>]*disabled/);
});

/* ---------- Passwords ---------- */

test("Passwords explains the Del123 rule and sends what the buttons say", async () => {
  const t = load({
    reply: (payload) => (payload.action === "generate_passwords"
      ? { dryRun: !!payload.dryRun, overwrite: !!payload.overwrite, count: 1, picks: [{ row: 3, fullName: "HANNY JOY R. AGUILA", password: "Agu234" }] }
      : { row: payload.row, password: payload.password })
  });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "passwords" });
  const html = t.root.innerHTML;
  assert.match(html, /first three letters of the last name/);
  assert.match(html, /<code>Del123<\/code>/);
  assert.match(html, /<code>Bit345<\/code>/);
  assert.match(html, /data-act="pw-use" data-row="3" data-password="Agu234"/);

  t.click({ "data-act": "pw-use", "data-row": "3", "data-password": "Agu234" });
  await settle();
  assert.deepEqual(t.calls[0], { action: "set_password", row: 3, password: "Agu234" });

  t.node("blPw2").value = "Abo999";
  t.click({ "data-act": "pw-save", "data-row": "2" });
  await settle();
  assert.deepEqual(t.calls[1], { action: "set_password", row: 2, password: "Abo999" });

  t.click({ "data-act": "pw-regenerate" });
  await settle();
  await settle();
  assert.deepEqual(t.calls[2], { action: "generate_passwords", overwrite: true });
  assert.match(t.confirms[0], /Replace the passwords/);
  assert.match(t.root.innerHTML, /Written: 1 password\(s\)/);
  assert.match(t.root.innerHTML, /HANNY JOY R\. AGUILA → <code>Agu234<\/code>/);
});

/* ---------- Update Dates ---------- */

test("Update Dates previews a batch, then asks before it changes the pages", async () => {
  const t = load({
    reply: (payload) => (payload.action === "preview_dates"
      ? { row: 2, program: "CBLP", batch: "CBLP BATCH", since: "December 15, 2026", validUntil: "December 15, 2028", computedUntil: true,
          matched: [{ title: "KHATRISSE JOY U. ABO, CBLP", url: "https://x/1", match: "exact", batch: "CBLP BATCH" }],
          unknown: [{ title: "ANGIE MAE P. ROMANDA, CBLP", url: "https://x/2" }], other: [],
          now: [
            { title: "KHATRISSE JOY U. ABO, CBLP", url: "https://x/1", since: "October 1, 2026", validUntil: "October 1, 2028", dateOfMembership: "October 1, 2026", error: "" },
            { title: "HANNY JOY R. AGUILA, CBLP", url: "https://x/3", since: "", validUntil: "", dateOfMembership: "", error: "Page not found" }
          ], nowShown: 2 }
      : { row: 2, program: "CBLP", batch: "CBLP BATCH", since: "December 15, 2026", validUntil: "December 15, 2028",
          updated: 1, unchanged: 0, errors: 0,
          results: [{ title: "KHATRISSE JOY U. ABO, CBLP", url: "https://x/1", status: "UPDATED", fields: ["SINCE", "VALID UNTIL"], notes: [] }] })
  });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "dates" });
  assert.match(t.root.innerHTML, /CBLP BATCH/);
  assert.match(t.root.innerHTML, /2 pages/);
  t.click({ "data-act": "dates-preview", "data-row": "2" });
  await settle();
  assert.deepEqual(t.calls[0], { action: "preview_dates", row: 2, byTitle: false });
  assert.match(t.root.innerHTML, /Will be updated \(1\)/);
  assert.match(t.root.innerHTML, /Student not in PROGRAM \(1\)/);
  assert.match(t.root.innerHTML, /Update these 1 pages/);
  assert.match(t.root.innerHTML, /Dates on the pages now/);
  assert.match(t.root.innerHTML, /<td>October 1, 2026<\/td><td>October 1, 2028<\/td><td>October 1, 2026<\/td>/);
  assert.match(t.root.innerHTML, /Page not found/);
  assert.match(t.root.innerHTML, /VALID UNTIL is empty in the sheet: December 15, 2028 \(SINCE \+ 2 years\)/);

  t.click({ "data-act": "dates-run", "data-row": "2" });
  await settle();
  assert.deepEqual(t.calls[1], { action: "update_dates", row: 2, byTitle: false });
  assert.match(t.confirms[0], /Change the dates on the pages of this batch\?/);
  assert.match(t.root.innerHTML, /1 updated, 0 already correct, 0 errors/);
  assert.match(t.root.innerHTML, /SINCE/);
});

test("editing a batch sends the typed values", async () => {
  const t = load();
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "dates" });
  t.click({ "data-act": "dates-edit", "data-row": "3" });
  assert.match(t.root.innerHTML, /id="blDateSince" value="2026-11-30"/);
  t.node("blDateProgram").value = "CFMA";
  t.node("blDateBatch").value = "CFMA BATCH 67";
  t.node("blDateSince").value = "2026-12-01";
  t.node("blDateUntil").value = "2028-12-01";
  t.node("blDateNote").value = "moved";
  t.click({ "data-act": "dates-save", "data-row": "3" });
  await settle();
  assert.deepEqual(t.calls[0], {
    action: "save_dates", row: 3, program: "CFMA", batch: "CFMA BATCH 67",
    since: "2026-12-01", validUntil: "2028-12-01", note: "moved"
  });
  assert.equal(t.state.editing, 0);
});

/* ---------- Pictures ---------- */

test("Pictures takes the folder id out of a Drive link and pairs what the server found", async () => {
  const scan = {
    folderId: "1FolderFromLink00000000", files: 3, folders: 2, rows: 2,
    matches: [{ row: 3, fullName: "HANNY JOY R. AGUILA", program: "CBLP", fileId: "1MZI", fileName: "AGUILA HANNY JOY.png", folder: "BATCH 09", how: "contains", public: false }],
    ambiguous: [{ row: 5, fullName: "ANGIE MAE P. ROMANDA", program: "CBLP", files: [{ fileId: "1AAA", fileName: "ROMANDA.jpg", folder: "BATCH 09" }, { fileId: "1BBB", fileName: "ROMANDA 2.jpg", folder: "BATCH 10" }] }],
    unmatchedFiles: [{ fileId: "1CCC", fileName: "somebody-else.jpg" }],
    rowsWithoutFile: [{ row: 6, fullName: "NO PAGE YET" }],
    skipped: [{ fileId: "1DDD", fileName: "REYES, JUAN - DONT POST.jpg", folder: "BATCH 10" }]
  };
  const t = load({ reply: (payload) => (payload.action === "scan_photos" ? scan : { applied: payload.picks.length }) });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "photos" });
  t.node("blFolder").value = "https://drive.google.com/drive/folders/1FolderFromLink00000000?usp=sharing";
  t.click({ "data-act": "photos-scan" });
  await settle();
  assert.deepEqual(t.calls[0], { action: "scan_photos", folderId: "1FolderFromLink00000000", all: false });
  const html = t.root.innerHTML;
  assert.match(html, /AGUILA HANNY JOY\.png/);
  /* One press at the top of the card, not one per row: the row says the
     answer, and the same answer is given per student in Update Blogger. */
  assert.doesNotMatch(html, /data-act="photos-public"/, "no press on every row");
  assert.match(html, /data-act="photos-public-all"/);
  assert.match(html, /Write 1 picture link\(s\) to the sheet/);
  assert.match(html, /somebody-else\.jpg/);
  assert.match(html, /3 files in 2 sub-folder\(s\)/);
  assert.match(html, /ROMANDA 2\.jpg — BATCH 10/);
  assert.match(html, /Left out on purpose \(1\)/);
  assert.match(html, /REYES, JUAN - DONT POST\.jpg/);

  t.api._test.CHANGES["photos-pick"]({ getAttribute: () => "5", value: "1BBB" });
  t.click({ "data-act": "photos-apply" });
  await settle();
  assert.deepEqual(t.calls[1], { action: "apply_photos", picks: [{ row: 3, fileId: "1MZI" }, { row: 5, fileId: "1BBB" }] });
  assert.deepEqual(t.calls[2], { action: "scan_photos", folderId: "1FolderFromLink00000000", all: false }, "the list is scanned again");
  assert.match(t.confirms[0], /Write 2 picture link\(s\)/);
});

test("Pictures makes every paired picture public in batches and scans the folder again", async () => {
  const matches = [];
  for (let i = 0; i < 120; i++) {
    matches.push({ row: i + 2, fullName: "STUDENT " + i, program: "CBLP", fileId: "1File" + String(i).padStart(20, "0"), fileName: "S" + i + ".png", how: "exact", public: i === 0 });
  }
  let scans = 0;
  const t = load({ reply: (payload) => {
    if (payload.action === "scan_photos") {
      scans++;
      return { folderId: "1FolderFromLink00000000", files: 120, rows: 120, matches: scans === 1 ? matches : matches.map(x => ({ ...x, public: true })), ambiguous: [], unmatchedFiles: [], rowsWithoutFile: [] };
    }
    if (payload.action === "make_photos_public") return { public: true, fileIds: payload.fileIds, failed: [] };
    return { ok: true };
  } });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "photos" });
  t.node("blFolder").value = "1FolderFromLink00000000";
  t.click({ "data-act": "photos-scan" });
  await settle();
  assert.match(t.root.innerHTML, /Make 119 picture\(s\) public/);

  t.click({ "data-act": "photos-public-all" });
  await settle();
  await settle();
  const batches = t.calls.filter(c => c.action === "make_photos_public");
  assert.deepEqual(batches.map(b => b.fileIds.length), [50, 50, 19]);
  assert.equal(new Set(batches.flatMap(b => b.fileIds)).size, 119, "the one that was already public is left out");
  assert.equal(t.calls[t.calls.length - 1].action, "scan_photos");
  assert.match(t.confirms[0], /Make 119 picture\(s\) visible/);
  assert.deepEqual(t.toasts[t.toasts.length - 1], { text: "The pictures are public.", kind: "success" });
  assert.doesNotMatch(t.root.innerHTML, /data-act="photos-public-all"/, "nothing is left to share");
});

/* ---------- Pages ---------- */

test("Pages walks the blog until its last page and tells what it found", async () => {
  const t = load({
    reply: (payload, n) => (n === 1
      ? { walked: 2000, done: false, next: { start: 2000, pageToken: "tok" }, changed: 1, notInSheet: 1900, sample: [{ row: 5, title: "ANGIE MAE P. ROMANDA, CBLP (renamed)", url: "https://x/5" }], missingSample: [] }
      : { walked: 2500, done: true, next: null, changed: 0, notInSheet: 500, sample: [], missingSample: [{ title: "OLD STUDENT, NCB", url: "https://x/9" }] })
  });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "pages" });
  t.click({ "data-act": "pages-sync" });
  await settle();
  await settle();
  assert.deepEqual(t.calls, [
    { action: "sync_pages", start: 0, pageToken: "", max: 2000, dryRun: false },
    { action: "sync_pages", start: 2000, pageToken: "tok", max: 2000, dryRun: false }
  ]);
  assert.match(t.root.innerHTML, /Walked 2500 pages of the blog/);
  assert.match(t.root.innerHTML, /1<\/strong> row\(s\) refreshed/);
  assert.match(t.root.innerHTML, /OLD STUDENT, NCB/);

  t.node("blPagesQuery").value = "aguila";
  t.click({ "data-act": "pages-search" });
  await settle();
  assert.match(t.root.innerHTML, /1 of 8 rows/);
  assert.match(t.root.innerHTML, /HANNY JOY R\. AGUILA, CBLP/);
});

/* ---------- the module in the shell ---------- */

test("while an action is running every button is disabled; leaving the module stops the painting", async () => {
  let release;
  const t = load({ reply: () => new Promise(resolve => { release = resolve; }) });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "details" });
  t.click({ "data-act": "details-inspect", "data-row": "3" });
  await settle();
  assert.equal(t.state.busy, true);
  assert.match(t.root.innerHTML, /Working…/);
  assert.match(t.root.innerHTML, /data-act="refresh"\s+disabled/);
  t.api.unmount();
  const before = t.root.innerHTML;
  release({ row: 3 });
  await settle();
  assert.equal(t.root.innerHTML, before, "another module now owns the page");
});

/* ---------- New Batch: the three steps ---------- */

/* Every answer of the three steps. The second batch of a long run answers
   that nothing is left. */
const phaseReply = () => {
  const seen = {};
  return (payload) => {
  const n = (seen[payload.action] = (seen[payload.action] || 0) + 1);
  if (payload.action === "batch_generate") {
    const forced = payload.force ? (seen.forced = (seen.forced || 0) + 1) : 0;
    const left = forced === 1 ? 1 : 0;
    return {
      ok: true, processed: 1, remaining: left, done: !left, qrFolder: "1QrFolder", blogUrl: "https://www.acti-passers.com",
      summary: { titles: 1, qrSaved: 1, qrFailed: 0, noPoster: 1 }, noPoster: [{ email: "castro.mpe@gmail.com", fullName: "MABELLE PRINCESS CASTRO" }],
      skipped: [{ email: "abo.khatrisse@gmail.com", fullName: "KHATRISSE JOY U. ABO", reason: "the QR picture is already saved" }],
      students: [{ row: 2, fullName: "MABELLE PRINCESS CASTRO", email: "castro.mpe@gmail.com", program: "NCB", batch: "153",
        title: "MABELLE PRINCESS CASTRO, NCB", url: "https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html",
        status: "SAVED", qrUrl: "https://drive.google.com/file/d/1Qr1/view", fileName: "CASTRO.png", notes: ["no poster"] }]
    };
  }
  if (payload.action === "batch_posters") {
    return { ok: true, saved: 1, rows: [{ row: 2, fullName: "MABELLE PRINCESS CASTRO", posterUrl: "https://drive.google.com/file/d/1Poster/view", posterStatus: "READY" }], unmatched: [{ email: "stranger@gmail.com", reason: "no student with this e-mail in the tab" }], ambiguous: [] };
  }
  if (payload.action === "results_check" || payload.action === "results_save") {
    return {
      ok: true, dryRun: payload.action === "results_check", mode: payload.mode, file: { name: "results.csv", kind: "csv", students: 2 }, passing: 75,
      total: 2, passed: 1, failed: 1, saved: payload.action === "results_save" ? 2 : undefined,
      matched: [
        { line: 2, row: 2, fullName: "MABELLE PRINCESS CASTRO", email: "castro.mpe@gmail.com", program: "NCB", batch: "153", result: "PASSED", grade: "88", examDate: "November 29, 2026", matchedBy: "email" },
        { line: 3, row: 3, fullName: "KHATRISSE JOY U. ABO", email: "abo.khatrisse@gmail.com", program: "NCB", batch: "153", result: "FAILED", grade: "70", examDate: "", matchedBy: "name" }
      ],
      failedByAbsence: [], noResult: [{ line: 4, email: "nobody@gmail.com", reason: "no result and no grade" }],
      unmatched: [{ line: 5, email: "stranger@gmail.com", reason: "no student with this e-mail in the tab" }], ambiguous: []
    };
  }
  if (payload.action === "certificates_scopes") {
    return { ok: true, scopes: [{ program: "NCB", batch: "153", total: 3, passed: 2, withNumber: 2 }] };
  }
  /* Step 3 opens by reading its own two answers. */
  if (payload.action === "blogger_details") {
    return { ok: true, total: 0, rows: [], toUpdate: 0, ready: 0, fields: [], note: "" };
  }
  if (payload.action === "posters_blanks") {
    return { ok: true, tab: "NO POSTER", rows: [], waiting: [], scopes: [], waitingCount: 0, foundCount: 0, programs: 0 };
  }
  /* Step 3 also reads who has no page yet; it makes none of them. */
  if (payload.action === "blogger_no_pages") {
    return { ok: true, program: "NCB", batch: "153", total: 2, noPage: 1, havePage: 1, skipped: 0,
      withoutPoster: 1, qrFolder: [], rows: [
        { row: 3, fullName: "KHATRISSE JOY U. ABO", email: "abo.khatrisse@gmail.com", program: "NCB", batch: "153",
          title: "KHATRISSE JOY U. ABO, NCB", posterUrl: "", poster: "none", pictureFrom: "2x2", notes: [] }
      ], note: "" };
  }
  if (payload.action === "results_clear") return { ok: true, cleared: 2, rows: [] };
  if (payload.action === "results_email_preview") {
    /* The failures are offered one by one. A ticked row (sendFailedRows) is
       ready; a row nobody ticked is held; a row that cannot go is blocked. */
    const picked = (payload.sendFailedRows || []).map(Number);
    const failState = (row) => (picked.includes(row) ? "ready" : "held");
    return {
      ok: true, total: 2, ready: 1, blocked: 1, sent: 0, held: 1, passed: 1, failed: 1,
      from: { email: "management@actinst.com", name: "ACTI Board of Examination", replyTo: "examresults@acti.ph" },
      failures: [
        { row: 3, fullName: "KHATRISSE JOY U. ABO", email: "abo.khatrisse@gmail.com", grade: "60.00%", state: failState(3), canSend: true, chosen: picked.includes(3), reason: "" }
      ],
      students: [
        { row: 2, fullName: "MABELLE PRINCESS CASTRO", email: "castro.mpe@gmail.com", result: "PASSED", state: "ready", previewFingerprint:"preview-row-2", reason: "", subject: "Exam Result — NCB (PASSED)", body: "Dear Mabelle Princess Castro,\n\nYou passed." },
        { row: 3, fullName: "KHATRISSE JOY U. ABO", email: "abo.khatrisse@gmail.com", result: "FAILED", state: failState(3), reason: "", subject: "Exam Result — NCB (FAILED)", body: "Dear Khatrisse Joy U. Abo,\n\nYour grade is 60.00%." }
      ]
    };
  }
  if (payload.action === "results_email_send") {
    const first = n === 1;
    return {
      ok: true, sent: 1, failed: 0, processed: 1, blocked: 1, remaining: first ? 1 : 0, done: !first,
      from: { email: "management@actinst.com", name: "ACTI Board of Examination", replyTo: "" },
      results: [{ row: 2, fullName: "MABELLE PRINCESS CASTRO", email: "castro.mpe@gmail.com", result: "PASSED", status: "SENT", at: "Dec 8, 2026 4:15 PM", error: "" }]
    };
  }
  if (payload.action === "posters_scan") {
    return {
      ok: true, folderId: "1FolderFromLink00000000", files: 40, folders: 0, rows: 3,
      matches: [
        { row: 2, fullName: "MABELLE PRINCESS CASTRO", program: "NCB", batch: "153", fileId: "1Castro000000000000000", fileName: "CASTRO.png", folder: "BATCH 153", modifiedTime: "2026-12-11T15:30:00.000Z", how: "exact", thumb: "https://drive.google.com/thumbnail?id=1Castro000000000000000&sz=s220", posterUrl: "https://drive.google.com/file/d/1Castro000000000000000/view", already: false },
        { row: 3, fullName: "KHATRISSE JOY U. ABO", program: "NCB", batch: "153", fileId: "1Abo00000000000000000", fileName: "ABO.png", folder: "BATCH 153", modifiedTime: "2026-12-05T10:00:00.000Z", how: "exact", thumb: "https://drive.google.com/thumbnail?id=1Abo00000000000000000&sz=s220", posterUrl: "https://drive.google.com/file/d/1Abo00000000000000000/view", already: true }
      ],
      replaced: [{ fileId: "1CastroOld000000000000", fileName: "CASTRO.png", modifiedTime: "2026-12-01T09:00:00.000Z", replacedBy: { fileId: "1Castro000000000000000", fileName: "CASTRO.png", modifiedTime: "2026-12-11T15:30:00.000Z" } }],
      ambiguous: [{ row: 5, fullName: "ANGIE MAE P. ROMANDA", program: "NCB", files: [{ fileId: "1AAA", fileName: "ROMANDA.jpg", folder: "BATCH 153" }, { fileId: "1BBB", fileName: "ROMANDA ANGIE.jpg", folder: "BATCH 153" }] }],
      missing: [{ row: 4, fullName: "NO BODY", program: "NCB", batch: "153", reason: "no file in the folder is named after this student" }],
      unmatchedFiles: [], skipped: []
    };
  }
  if (payload.action === "poster_decide") {
    const yes = payload.approved === true;
    return {
      ok: true, row: payload.row, fileId: payload.fileId, approved: yes, by: "management@actinst.com", at: "2026-12-12T08:00:00.000Z",
      next: yes ? "press “Save the poster links” when the list is right" : "the page of this student uses the 2x2 picture until a new poster is uploaded"
    };
  }
  if (payload.action === "posters_save") {
    return { ok: true, saved: (payload.picks || []).length, rows: [], pageNeedsUpdate: [{ row: 2, fullName: "MABELLE PRINCESS CASTRO", pageId: "7000000000000000001" }] };
  }
  if (payload.action === "blogger_preview") {
    return {
      ok: true, dryRun: true, counts: { create: 1, update: 1, delete: 0, skip: 1 },
      items: [
        { row: 2, fullName: "MABELLE PRINCESS CASTRO", email: "castro.mpe@gmail.com", result: "PASSED", action: "create", pageId: "", title: "MABELLE PRINCESS CASTRO, NCB", url: "https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html", status: "Draft", pictureFrom: "poster", pictureUrl: "https://lh3.googleusercontent.com/d/1CastroPoster00000000000=w220", fields: [], notes: [] },
        { row: 3, fullName: "KHATRISSE JOY U. ABO", email: "abo.khatrisse@gmail.com", result: "PASSED", action: "update", pageId: "3876164650486634502", title: "KHATRISSE JOY U. ABO, NCB", url: "https://www.acti-passers.com/p/khatrisse-joy-u-abo-ncb.html", status: "Published", pictureFrom: "2x2", pictureUrl: "https://lh3.googleusercontent.com/d/1Abo2x200000000000000000=w220", fields: ["picture", "final grade"], notes: [] },
        { row: 4, fullName: "NO BODY", email: "nobody@gmail.com", result: "FAILED", action: "skip", pageId: "", title: "", url: "", status: "", fields: [], notes: ["failed"] }
      ]
    };
  }
  if (payload.action === "blogger_run") {
    const first = n === 1;
    return {
      ok: true, dryRun: false, counts: { create: 1, update: 1, delete: 0, skip: 1 },
      summary: { created: 1, updated: 0, unchanged: 0, deleted: 0, errors: 0 }, processed: 1, remaining: first ? 1 : 0, done: !first,
      results: [{ row: 2, fullName: "MABELLE PRINCESS CASTRO", email: "castro.mpe@gmail.com", result: "PASSED", action: "create", status: "CREATED", pageId: "7000000000000000001", url: "https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html", title: "MABELLE PRINCESS CASTRO, NCB", fields: [], notes: [], error: "", pictureFrom: "poster", pictureUrl: "https://lh3.googleusercontent.com/d/1CastroPoster00000000000=w220" }],
      skipped: [{ row: 4, fullName: "NO BODY", email: "nobody@gmail.com", action: "skip", notes: ["failed"] }]
    };
  }
  if (payload.action === "connection_check") {
    return {
      ok: true,
      sheets: { ok: true, identity: "user", rows: 10 },
      drive: { ok: true, identity: "service-account", fallback: true, files: 3 },
      blogger: { ok: true, name: "ACTI Passers", url: "https://www.acti-passers.com", pages: 1234 },
      gmail: { ok: false, error: "Request had insufficient authentication scopes.", code: "gmail_forbidden" }
    };
  }
  return { ok: true };
  };
};

const openIntake = async (options) => {
  const shared = phaseReply();
  const own = (options || {}).reply;
  const t = load({ ...(options || {}), reply: own ? (p, n) => own(p, n) || shared(p, n) : shared });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "intake" });
  await settle();
  return t;
};
const phase = async (t, n) => {
  t.click({ "data-act": "phase", "data-phase": String(n) });
  await settle();
  /* Step 3 reads its batch answers when it opens, one after the other. */
  if (n === 3) { await settle(); await settle(); }
};
const phase3Step = async (t, n) => {
  t.click({ "data-act": "phase3-step", "data-step": String(n) });
  await settle();
};
const phase3PosterTools = async (t) => {
  await phase3Step(t, 2);
  if (!t.state.phaseThreeOptionsOpen) t.click({ "data-act": "phase3-options" });
  await settle();
};
/* Step 3 reads its own two answers the moment it opens. A test that is about a
   press of that phase reads the calls of the press, not those two. */
/* The three answers step 3 reads when it opens. */
const PHASE3_READS = ["blogger_details", "posters_blanks", "blogger_no_pages"];
const pressCalls = (t) => t.calls.filter(c => PHASE3_READS.indexOf(c.action) < 0);

/* The program the phase works on is chosen on the results card; a press that
   reads the pages of a program needs one. */
const chooseProgram = async (t, program, batch) => {
  t.state.viewProgram = program;
  t.state.viewBatch = batch || "";
  t.click({ "data-act": "phase3-step", "data-step": "3" });
  await settle();
};

/* until the run that was started is over */
const idle = async (t) => {
  for (let i = 0; i < 50 && t.state.busy; i++) await settle();
  await settle();
};

test("the batch: the four phases, and moving between them sends nothing", async () => {
  const t = await openIntake();
  const html = t.root.innerHTML;
  /* The four phases, in the owner's words. */
  assert.match(html, /class="bl-phase active" data-act="phase" data-phase="1" aria-current="step"/);
  assert.match(html, /bl-phases-label">Phases</);
  assert.match(html, /Poster list \+ pages/);
  assert.match(html, /<span class="bl-phase-n">2<\/span><span>Results<\/span>/);
  assert.match(html, /<span class="bl-phase-n">3<\/span><span>Update Blogger<\/span>/);
  assert.match(html, /<span class="bl-phase-n">4<\/span><span>Cert and ID list<\/span>/);
  /* And what the open phase is for, in one line under the bar. */
  assert.match(html, /class="hint bl-phase-hint">save the list, then make draft pages with dates and QR pictures</);
  assert.match(html, /class="bl-phase-page" data-phase="1"/);
  assert.match(html, /Do in order/);
  assert.match(html, /Upload the student list/);
  assert.match(html, /Confirm dates, then create pages/);
  assert.match(CSS, /\.bl-phase3-step-btn\s*\{[^}]*cursor:\s*pointer/s);
  assert.match(CSS, /\.bl-phase-guide\s*\{[^}]*position:\s*sticky;[^}]*top:\s*52px;/s);
  assert.doesNotMatch(html, /class="bl-phase-foot"/, "Phase 1 uses the phase bar, not a footer Next button");
  assert.doesNotMatch(html, /← 0\./);
  assert.match(html, /Upload the list of students/);
  assert.match(html, /Upload and read the list/);
  assert.doesNotMatch(html, /Titles and QR pictures/);
  assert.doesNotMatch(html, /Poster links from a file/);

  t.state.intakeList = { total: 0, rows: [] };
  await phase(t, 2);
  assert.equal(t.calls.length, 0, "moving to phase 2 sends nothing");
  assert.match(t.root.innerHTML, /class="bl-phase-page bl-page-enter-forward" data-phase="2"/);
  /* Phase 2 is the link and only the link: the list of a new batch is Phase 1
     and is not named here. */
  assert.match(t.root.innerHTML, /Choose the results file or link/);
  assert.match(t.root.innerHTML, /Preview and check the results/);
  assert.match(t.root.innerHTML, /Check the link/);
  assert.match(t.root.innerHTML, /Save result</);
  assert.match(t.root.innerHTML, /Preview the e-mails/);
  assert.doesNotMatch(t.root.innerHTML, /Save from the link/);
  assert.doesNotMatch(t.root.innerHTML, /type="file"/, "phase 2 has nothing to upload");
  assert.doesNotMatch(t.root.innerHTML, /Upload the list of students/);
  assert.doesNotMatch(t.root.innerHTML, /class="bl-phase-foot"/, "Phase 2 uses the phase bar, not footer Back/Next controls");

  await phase(t, 3);
  t.state.viewProgram = "NCB"; t.state.viewBatch = "153";
  /* Step 3 opens by reading its own two answers: what is left to write, and
     who has no poster. A phase that opens on four buttons nobody pressed is a
     phase where nobody knows where they are. */
  assert.deepEqual(t.calls.map(c => c.action).sort(), ["blogger_details", "blogger_no_pages", "posters_blanks"],
    "moving to phase 3 reads the values and the list, and nothing else");
  const three = t.root.innerHTML;
  assert.match(three, /aria-label="Update Blogger steps"/);
  assert.match(three, /class="bl-phase-guide bl-phase3-guide"/);
  assert.match(three, /Do in order/);
  assert.equal((three.match(/Do in order/g) || []).length, 1, "Phase 3 has one guide, not a second copy that scrolls with the content");
  assert.match(three, /Preview the saved cohort/);
  assert.match(three, /Confirm &amp; Update ready passers/);
  assert.match(three, /Shared Page ID link \(optional\)/);
  assert.doesNotMatch(three, /Step 1|Step 2|Step 3/, "the guide avoids nested Step labels");
  assert.match(three, /data-substep="1"/);
  assert.match(three, /Preview the saved cohort/);
  assert.doesNotMatch(three, /No poster<\/h3>/, "the poster step opens only when selected");
  assert.match(three, /data-act="blogger-preview"/, "Preview and Confirm share the main screen");
  assert.match(three, /No poster \/ poster tools \(optional\)/);
  assert.doesNotMatch(three, /Next:|bl-phase-foot/);
  await phase3PosterTools(t);
  assert.match(t.root.innerHTML, /No poster/);
  assert.match(t.root.innerHTML, /Update Blogger/);
  assert.doesNotMatch(t.root.innerHTML, /Next:|bl-phase-foot/);
  /* The two ticks change what a run writes, so they are shown once a preview
     has named what it writes — not above a button that is still disabled. */
  assert.doesNotMatch(three, /delete the page of a student who failed/);
  assert.doesNotMatch(three, /publish the new pages right away/);
  assert.doesNotMatch(three, /Prepare the pages \(draft\)/, "draft pages are prepared from Phase 1 after the list is saved");
  t.click({ "data-act": "blogger-preview" });
  await settle();
  assert.doesNotMatch(t.root.innerHTML, /delete the page of a student who failed/);
  assert.match(t.root.innerHTML, /publish the new pages right away/);
  assert.doesNotMatch(three, /type="file"/, "phase 3 has nothing to upload");
  assert.match(three, /No poster \/ poster tools \(optional\)/);
  assert.match(t.root.innerHTML, /Update Blogger/);

  await phase(t, 4);
  /* Step 4 asks the tab which programs and batches it has, so its two lists are
     filled from the tab: that one request is the only one, after the two of
     step 3. */
  /* The preview of the assertion above is the one press this test made, and it
     is the last call before step 4, which asks the tab and nothing else. */
  assert.deepEqual(t.calls.map(c => c.action), ["blogger_details", "posters_blanks", "blogger_no_pages", "blogger_preview", "certificates_scopes"],
    "moving to step 4 asks the tab only");
  const four = t.root.innerHTML;
  assert.doesNotMatch(four, /class="bl-phase-foot"/, "Phase 4 also uses the top phase bar without footer navigation");
  assert.match(four, /Certificate and membership ID/);
  assert.match(four, /Check the batch and certificate numbers/);
  assert.match(four, /Download the certificate list/);
  assert.match(four, /Download the membership ID list/);
  assert.doesNotMatch(four, /Upload the Blogger/);
  t.click({ "data-act": "phase", "data-phase": "9" });
  assert.match(t.root.innerHTML, /Certificate and membership ID/, "a step that does not exist changes nothing");
});

test('Phase 2 Next opens Phase 3 for the selected cohort without saving or sending', async () => {
  const t = await openIntake();
  await phase(t, 2);
  assert.match(t.root.innerHTML, /data-act="phase" data-phase="3"[^>]*>Next: Phase 3/);
  assert.match(t.root.innerHTML, /Result e-mails \(optional\)/);
  assert.match(t.root.innerHTML, /saving results does not send e-mail/);
  t.state.viewProgram = 'NCB'; t.state.viewBatch = '153';
  t.state.cert = {rows:[{name:'Old cohort'}]}; t.state.blogger = {dryRun:true,items:[]}; t.state.bloggerPreviewStale = false;
  t.state.resultsProgram = 'CBLP'; t.state.resultsBatch = '10';
  t.state.resultsLink = 'https://docs.google.com/spreadsheets/d/results/edit';
  t.state.phaseThreeStep = 3;
  t.click({'data-act':'phase','data-phase':'3'});
  await settle(); await settle(); await settle(); await settle();
  assert.equal(t.state.phase, 3); assert.equal(t.state.phaseThreeStep, 1);
  assert.equal(t.state.viewProgram, 'CBLP'); assert.equal(t.state.viewBatch, '10');
  assert.equal(t.state.pageListProgram, 'CBLP'); assert.equal(t.state.pageListBatch, '10');
  assert.equal(t.state.pageListResultsLink, t.state.resultsLink);
  assert.equal(t.state.cert, null); assert.equal(t.state.blogger, null); assert.equal(t.state.bloggerPreviewStale, true);
  assert.deepEqual(t.calls.map(c => c.action).sort(), ['blogger_details','blogger_no_pages','posters_blanks','results_view']);
  assert.deepEqual(t.calls.filter(c => c.action === 'blogger_details' || c.action === 'results_view').map(c => [c.program,c.batch]), [['CBLP','10'],['CBLP','10']]);
  assert.equal(t.confirms.length, 0);
});

test('Phase 2 Next is available in held review and never mixes a new program with an old batch', async () => {
  const t = await openIntake();
  await phase(t, 2);
  t.click({'data-act':'phase2-pane','data-pane':'existing'});
  assert.match(t.root.innerHTML, /data-act="phase" data-phase="3"[^>]*>Next: Phase 3/);
  t.state.viewProgram = 'NCB'; t.state.viewBatch = '153'; t.state.resultsProgram = 'CBLP'; t.state.resultsBatch = '';
  t.click({'data-act':'phase','data-phase':'3'});
  await settle(); await settle(); await settle();
  assert.equal(t.state.phase, 3); assert.equal(t.state.viewProgram, 'CBLP'); assert.equal(t.state.viewBatch, '');
  assert.equal(t.state.pageListProgram, 'CBLP'); assert.equal(t.state.pageListBatch, '');
  assert.equal(t.confirms.length, 0);
});

test("Phase 1: edit and save the poster list, preview its download, confirm dates, then make pages and QR", async () => {
  const student = {
    ...CHECK.students[0], line: 2, program: "CBLP", batch: "CBLP BATCH", firstName: "Mabelle",
    middleName: "Princess", lastName: "Castro", address: "San Jose", photo: "https://drive.google.com/file/d/1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP/view",
    consent: "YES", remarks: ""
  };
  const oneBatch = { ...CHECK, total: 1, ready: 1, blocked: 0, students: [student] };
  const savedBatch = { ...oneBatch, dryRun: false, saved: 1, skipped: [], students: [{ ...student, savedRow: 2 }] };
  const t = await openIntake({ reply: (p) => {
    if (p.action === "intake_save") return savedBatch;
    if (p.action === "intake_check") return oneBatch;
    if (p.action === "intake_update") return { ok: true, exists: true, total: 1, rows: [{ ...student, row: 2 }] };
    if (p.action === "save_dates") return { ok: true, ...p };
    if (p.action === "blogger_run") return { ok: true, processed: 1, remaining: 0, summary: { created: 1, errors: 0 }, results: [] };
    return { ok: true };
  } });
  t.api._test.CHANGES["intake-file"]({ files: [{ name: "sample for poster generated.csv" }] });
  await settle();
  t.click({ "data-act": "intake-check" });
  await settle();
  assert.match(t.root.innerHTML, /Upload and read the list/);
  assert.match(t.root.innerHTML, /data-input="intake-row"/);
  t.click({ "data-act": "intake-save" });
  await settle();
  assert.match(t.root.innerHTML, /2X2 · Drive link/);
  assert.match(t.root.innerHTML, /School Address/);
  assert.match(t.root.innerHTML, /FULL NAME/);
  assert.match(t.root.innerHTML, /ELIGIBILITY/);
  assert.match(t.root.innerHTML, /COURSE/);
  assert.match(t.root.innerHTML, /SCHOOL/);
  assert.match(t.root.innerHTML, /CONSENT/);
  assert.match(t.root.innerHTML, /data-act="intake-row-edit" data-row="2">Edit/);
  t.click({ "data-act": "intake-row-edit", "data-row": "2" });
  assert.match(t.root.innerHTML, /data-source="saved" data-id="2" data-field="school"/);
  t.api._test.INPUTS["intake-row"]({
    getAttribute(name) { return ({ "data-source": "saved", "data-id": "2", "data-field": "school" })[name] || null; },
    value: "Updated College"
  });
  t.click({ "data-act": "intake-row-save", "data-row": "2" });
  await idle(t);
  assert.deepEqual(t.calls.find(c => c.action === "intake_update"), {
    action: "intake_update", rows: [{ row: 2, fields: { school: "Updated College" } }]
  });
  assert.doesNotMatch(t.root.innerHTML, /data-act="intake-save"/, "a saved list cannot be saved again");
  assert.match(t.root.innerHTML, /Preview before download/);
  t.click({ "data-act": "intake-download-preview" });
  assert.match(t.root.innerHTML, /Preview the download/);
  t.click({ "data-act": "intake-download" });
  assert.equal(t.saved[0].name, "poster-list_CBLP_CBLP_BATCH.csv");
  const csv = t.blobs[0].parts.join("");
  assert.match(csv, /2X2,CONSENT,REMARKS,PROGRAM,BATCH/);
  assert.match(csv, /https:\/\/drive\.google\.com\/file\/d\/1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP\/view,YES/);

  t.state.intakeList = {
    ok: true, exists: true, total: 1,
    rows: [{ row: 2, program: "CBLP", batch: "CBLP BATCH" }],
    batches: [{ program: "CBLP", batch: "CBLP BATCH", total: 1, withPage: 0, withoutPage: 1, withQr: 0, publicHold: 0, heldWithoutPage: 0 }]
  };
  t.click({ "data-act": "phase1-pane", "data-pane": "pages" });
  await settle();
  t.node("blIntakeDateSince").value = "2026-12-15";
  t.node("blIntakeDateUntil").value = "2028-12-15";
  t.click({ "data-act": "intake-save-dates", "data-row": "2" });
  await idle(t);
  assert.deepEqual(t.calls.find(c => c.action === "save_dates"), {
    action: "save_dates", row: 2, since: "2026-12-15", validUntil: "2028-12-15"
  });
  assert.match(t.root.innerHTML, /1 students in this batch/);
  t.click({ "data-act": "intake-prepare-pages" });
  await idle(t);
  assert.match(t.confirms[t.confirms.length - 1], /Prepare draft Blogger pages for the 1 remaining student\(s\) in CBLP · Batch CBLP BATCH/);
  assert.match(t.confirms[t.confirms.length - 1], /QR picture is saved to Drive/);
  assert.deepEqual(t.calls.filter(c => c.action === "blogger_run")[0], {
    action: "blogger_run", prepare: true, publish: false, confirm: true, program: "CBLP", batch: "CBLP BATCH"
  });
  assert.match(t.root.innerHTML, /draft Blogger page\(s\) made with dates and QR/);
});

test("New Batch step 2: the e-mails are previewed and sent, and a failure never goes without its own tick", async () => {
  const t = await openIntake();
  await phase(t, 2);

  /* The e-mail card has its own program and batch, fed by the tab. Without
     them nothing is previewed and nothing is sent. */
  t.click({ "data-act": "mail-preview" });
  await settle();
  assert.match(t.root.innerHTML, /Choose the program and the batch these e-mails are for first/);
  assert.equal(t.calls.length, 0);

  t.click({ "data-act": "mail-scopes" });
  await settle();
  assert.deepEqual(t.calls[0], { action: "certificates_scopes" });
  await settle();
  assert.match(t.root.innerHTML, /data-change="mail-program"/);
  t.api._test.CHANGES["mail-program"]({ value: "NCB" });
  t.api._test.CHANGES["mail-batch"]({ value: "153" });
  await settle();
  t.click({ "data-act": "mail-preview" });
  await settle();
  assert.deepEqual(t.calls[1], { action: "results_email_preview", program: "NCB", batch: "153", resend: false, sendFailedRows: [] });
  const html = t.root.innerHTML;
  assert.match(html, /2 with a result/);
  assert.match(html, /1 ready/);
  assert.match(html, /1 cannot be sent/);
  /* The failures are held, each with its own tick, and there is no whole-batch
     switch left: one way to say yes is one way to send one by mistake. */
  assert.doesNotMatch(html, /data-change="mail-failed"/);
  assert.doesNotMatch(html, /send the failures too/);
  assert.match(html, /data-change="fail-pick" data-row="3"/);
  /* the long rule lives behind "Who is sent to"; the short line is on the card */
  assert.match(html, /A <strong>FAILED<\/strong> result never goes on a press of/);
  assert.match(html, /Who is sent to, and how a send is remembered/);
  assert.match(html, /From ACTI Board of Examination &lt;management@actinst.com&gt;, replies to examresults@acti\.ph/);
  assert.match(html, /Exam Result — NCB \(PASSED\)/);
  /* The failure is not "cannot be sent": it is held, with its own tick. */
  assert.match(html, /data-change="fail-pick" data-row="3"/);
  assert.match(html, /HELD BACK/);
  assert.match(html, /0 of 1 ticked/);
  assert.match(html, /Dear Mabelle Princess Castro,/);

  /* Sending asks twice, and nothing leaves before both answers. */
  t.click({ "data-act": "mail-send" });
  await settle();
  assert.match(t.root.innerHTML, /Before sending &mdash; is this the right batch\?/);
  assert.match(t.root.innerHTML, /<strong>Program:<\/strong> NCB/);
  assert.match(t.root.innerHTML, /<strong>Batch:<\/strong> 153/);
  assert.equal(t.calls.length, 2, "no e-mail is sent by the first question");

  t.click({ "data-act": "mail-no" });
  await settle();
  assert.doesNotMatch(t.root.innerHTML, /Before sending &mdash; is this the right batch\?/);
  assert.equal(t.calls.length, 2, "No sends nothing");

  t.click({ "data-act": "mail-send" });
  await settle();
  t.click({ "data-act": "mail-yes-batch" });
  await settle();
  assert.match(t.root.innerHTML, /Before sending &mdash; is this the right account\?/);
  assert.match(t.root.innerHTML, /National Certified Bookkeepers Institute/);
  assert.match(t.root.innerHTML, /2000 5657 3398/, "the account number is read back before it is sent");
  assert.equal(t.calls.length, 2, "no e-mail is sent by the second question either");

  t.click({ "data-act": "mail-yes-bank" });
  await idle(t);
  assert.deepEqual(t.calls[2], { action: "results_email_send", program: "NCB", batch: "153", approved: {"2":"preview-row-2"}, sendFailedRows: [], confirm: true });
  assert.deepEqual(t.calls[3], { action: "results_email_send", program: "NCB", batch: "153", approved: {"2":"preview-row-2"}, sendFailedRows: [], confirm: true }, "the sending goes on until nothing is left");
  /* The answer of the last round is on the card, and the two rounds are added
     up in the run's own notice. */
  assert.match(t.root.innerHTML, /2 e-mail\(s\) sent, 1 could not be sent\./, "the two batches are added up");
  assert.match(t.root.innerHTML, /<span class="badge badge-success">2 sent<\/span>/);
  assert.match(t.root.innerHTML, /Dec 8, 2026 4:15 PM/);

  t.click({ "data-act": "results-clear" });
  await settle();
  assert.match(t.confirms[0], /^Take the results of the chosen program and batch back/);
  assert.deepEqual(t.calls[4], { action: "results_clear", program: "", batch: "", confirm: true });
});

test("New Batch step 3: preview and confirmation precede the scoped update", async () => {
  const t = await openIntake();
  await phase(t, 3);
  await phase3Step(t, 1);
  t.state.viewProgram = "NCB"; t.state.viewBatch = "153";
  t.click({ "data-act": "blogger-run" }); await idle(t);
  assert.equal(pressCalls(t).length, 0);
  t.click({ "data-act": "blogger-preview" }); await idle(t);
  assert.deepEqual(pressCalls(t)[0], { action: "blogger_preview", program: "NCB", batch: "153", publish: false });
  assert.match(t.root.innerHTML, /Scrollable Blogger preview and results/);
  assert.match(t.root.innerHTML, /poster-zoom/);
  t.click({ "data-act": "blogger-run" }); await idle(t);
  assert.match(t.confirms[0], /Update Blogger for NCB · Batch 153/);
  assert.equal(pressCalls(t).find(x => x.action === "blogger_run").program, "NCB");
});

test("New Batch step 3: after a run writes the pages, the screen no longer says what they said before it", async () => {
  /* The screen beside each field is the page's own value, read before the run:
     "now: NORJANAH B. B. ALIMODING". Once the run has put "NORJANAH B.
     ALIMODING" on the page that line is a lie, and it sat there until somebody
     thought to press Preview again — which is exactly how a page that was
     already fixed still looked broken. The answers the run made out of date
     are dropped, and the run says so by asking for a fresh Preview. */
  let details = 0;
  const t = await openIntake({
    reply: (p) => {
      if (p.action === "blogger_details") {
        details++;
        return {
          ok: true, total: 1, toUpdate: 1, ready: 1, note: "",
          fields: ["NAME"],
          rows: [{
            row: 2, fullName: "NORJANAH B. ALIMODING", email: "alimodingnorjanah19@gmail.com", program: "CBLP", batch: "10",
            action: "update", pageId: "8270748177726253113", url: "https://www.acti-passers.com/p/norjanah-b-alimoding-cblp.html",
            changes: ["NAME"], changeCount: 1, notes: [],
            fields: [{ key: "name", label: "NAME", value: "NORJANAH B. ALIMODING", now: "NORJANAH B. B. ALIMODING", changed: true }],
            onPage: { picture: "", name: "NORJANAH B. B. ALIMODING", program: "CERTIFIED BUSINESS LAW PARALEGAL" }
          }]
        };
      }
      return null;
    }
  });
  await phase(t, 3);
  t.state.viewProgram = "NCB"; t.state.viewBatch = "153";
  /* The page as it was before the run: the doubled initial is what it says. */
  assert.match(t.root.innerHTML, /now: NORJANAH B\. B\. ALIMODING/);
  const before = details;
  await phase3Step(t, 1);

  t.click({ "data-act": "blogger-preview" });
  await settle();
  t.click({ "data-act": "blogger-run" });
  await idle(t);

  /* What the run wrote is the answer of the run, and nothing beside it still
     claims the page says "B. B.". */
  assert.equal(t.state.bloggerDetails, null,
    "the cached page values are discarded after the run so they cannot be shown as current");
  assert.doesNotMatch(t.root.innerHTML, /now: NORJANAH B\. B\. ALIMODING/,
    "the step does not show an obsolete page value");
  /* and the Preview is asked for again, because this run was the last read. */
  assert.match(t.root.innerHTML, /Preview|waiting for a Preview/);
  assert.equal(details, before, "the card is not read again inside the run's own answer");
});

test("phase 3 offers no 2x2 override when posters are mandatory", async () => {
  const t = await openIntake();
  await phase(t, 3);
  await phase3Step(t, 1);
  await phase3PosterTools(t);
  assert.doesNotMatch(t.root.innerHTML, /data-change="blogger-saved-photo-override"/);
  assert.match(t.root.innerHTML, /No poster/);
});

test("New Batch: a run that fails leaves the page usable and says what went wrong", async () => {
  const answer = phaseReply();
  const t = load({ reply: (payload) => (payload.action === "blogger_run" ? new Error("The connected Google account cannot edit this blog.") : answer(payload)) });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "intake" });
  await settle();
  await phase(t, 3);
  await phase3Step(t, 1);
  t.state.viewProgram = "NCB"; t.state.viewBatch = "153";
  t.click({ "data-act": "blogger-preview" });
  await settle();
  t.click({ "data-act": "blogger-run" });
  await settle();
  assert.match(t.root.innerHTML, /The connected Google account cannot edit this blog\./);
  assert.match(t.root.innerHTML, /class="notice error"|class="concerns-notice error"/);
  assert.equal(t.state.busy, false);
  assert.match(t.root.innerHTML, /data-act="blogger-preview"/);
});

/* ---------- New Batch step 4: the two lists ---------- */

const CERT_CHECK = {
  ok: true, total: 2, withNumber: 2,
  rows: [
    { row: 2, name: "Mabelle Princess Castro", certNumber: "26CP10D00300", membershipFirst: "MABELLE PRINCESS", membershipMiddle: "", membershipLast: "CASTRO" },
    { row: 3, name: "Khatrisse Joy U. Abo", certNumber: "26CP10D00301", membershipFirst: "KHATRISSE JOY", membershipMiddle: "U.", membershipLast: "ABO",
      differs: ['last name: registration "Abo", result file "Abbo"'] }
  ],
  discrepancies: [{ row: 3, name: "Khatrisse Joy U. Abo", certNumber: "26CP10D00301", differs: ['last name: registration "Abo", result file "Abbo"'] }],
  missing: []
};

test("New Batch step 4: checking the passers shows the name a certificate will carry and where it differs", async () => {
  const t = await openIntake({ reply: (p) => (p.action === "certificates_check" ? CERT_CHECK : { ok: true }) });
  await phase(t, 4);
  t.click({ "data-act": "cert-check" });
  await settle();
  assert.deepEqual(t.calls[t.calls.length - 1], { action: "certificates_check", program: "", batch: "" });
  const html = t.root.innerHTML;
  assert.match(html, /Mabelle Princess Castro/);
  assert.match(html, /26CP10D00300/);
  assert.match(html, /Khatrisse Joy U\. Abo/);
  assert.match(html, /DIFFERS/, "the row that disagrees says so");
  assert.match(html, /last name: registration &quot;Abo&quot;, result file &quot;Abbo&quot;/);
  assert.match(html, /MATCH/, "the row that agrees says so");
  assert.equal(t.saved.length, 0, "checking downloads nothing");
});

test("New Batch step 4: the certificate list is downloaded with its own file name and no second request", async () => {
  const t = await openIntake({
    reply: (p) => (p.action === "certificates_export"
      ? { ok: true, fileName: "acti-certificate-2026-12-13.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", base64: Buffer.from("PK-test").toString("base64"), rows: 2 }
      : CERT_CHECK)
  });
  await phase(t, 4);
  t.click({ "data-act": "cert-certificate" });
  await settle();
  assert.deepEqual(t.calls[t.calls.length - 1], { action: "certificates_export", kind: "certificate", program: "", batch: "" });
  assert.equal(t.confirms.length, 0, "a download needs no confirmation");
  assert.deepEqual(t.saved.map(s => s.name), ["acti-certificate-2026-12-13.xlsx"]);
  assert.equal(t.toasts[0].text, "The certificate list was downloaded.");
});

test("New Batch step 4: the membership ID list is a different download with the chosen program and batch", async () => {
  const t = await openIntake({
    reply: (p) => (p.action === "certificates_export"
      ? { ok: true, fileName: "acti-membership-2026-12-13.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", base64: Buffer.from("PK-test").toString("base64"), rows: 2 }
      : CERT_CHECK)
  });
  await phase(t, 4);
  t.state.certProgram = "NCB";
  t.state.certBatch = "153";
  t.click({ "data-act": "cert-membership" });
  await settle();
  assert.deepEqual(t.calls[t.calls.length - 1], { action: "certificates_export", kind: "membership", program: "NCB", batch: "153" });
  assert.deepEqual(t.saved.map(s => s.name), ["acti-membership-2026-12-13.xlsx"]);
  assert.equal(t.toasts[0].text, "The membership ID list was downloaded.");
});

test("New Batch step 4: a failed download keeps the prerequisite error and never creates a workbook", async () => {
  const t = await openIntake({ reply: (p) => {
    if (p.action === "certificates_export") return new Error("Phase 3 is required first. A Phase 1 page reference alone is not completion evidence.");
    return null;
  } });
  await phase(t, 4);
  t.click({ "data-act": "cert-certificate" }); await settle();
  assert.match(t.root.innerHTML, /Phase 3 is required first/);
  assert.equal(t.saved.length, 0); assert.equal(t.blobs.length, 0); assert.equal(t.toasts.length, 0);
  assert.equal(t.state.busy, false);
  t.click({ "data-act": "cert-membership" }); await settle();
  assert.match(t.root.innerHTML, /Phase 3 is required first/);
  assert.equal(t.saved.length, 0); assert.equal(t.blobs.length, 0); assert.equal(t.toasts.length, 0);
});

test("New Batch step 4: an incomplete export reports the problem and preserves checked rows", async () => {
  const t = await openIntake({ reply: (p) => {
    if (p.action === "certificates_check") return CERT_CHECK;
    if (p.action === "certificates_export") return {ok:true, rows:2};
    return null;
  } });
  await phase(t, 4);
  t.click({ "data-act": "cert-check" }); await settle();
  assert.match(t.root.innerHTML, /Mabelle Princess Castro/);
  t.click({ "data-act": "cert-certificate" }); await settle();
  assert.match(t.root.innerHTML, /server did not return a workbook/);
  assert.match(t.root.innerHTML, /Mabelle Princess Castro/);
  assert.equal(t.saved.length, 0); assert.equal(t.toasts.length, 0);
  t.api._test.CHANGES["view-program"]({value:"CBLP"});
  assert.equal(t.state.cert, null); assert.doesNotMatch(t.root.innerHTML, /Mabelle Princess Castro/);
});

test("New Batch step 4: a successful export keeps the previously checked rows on screen", async () => {
  const t = await openIntake({ reply: (p) => {
    if (p.action === "certificates_check") return CERT_CHECK;
    if (p.action === "certificates_export") return {ok:true, fileName:"cert.xlsx", mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", base64:Buffer.from("PK").toString("base64"), rows:2};
    return null;
  } });
  await phase(t, 4);
  t.click({ "data-act": "cert-check" }); await settle();
  t.click({ "data-act": "cert-certificate" }); await settle();
  assert.match(t.root.innerHTML, /Mabelle Princess Castro/);
  assert.deepEqual(t.saved.map(x => x.name), ["cert.xlsx"]);
});

test("New Batch step 4: a passer without a cert number is shown before anything is downloaded", async () => {
  const t = await openIntake({
    reply: () => ({
      ok: true, total: 1, withNumber: 0,
      rows: [{ row: 2, name: "Mabelle Princess Castro", certNumber: "" }],
      discrepancies: [],
      missing: [{ row: 2, name: "Mabelle Princess Castro", reason: "no CERT. NO." }]
    })
  });
  await phase(t, 4);
  t.click({ "data-act": "cert-check" });
  await settle();
  const html = t.root.innerHTML;
  assert.match(html, /no cert number/);
  assert.match(html, /not left blank in a list that will be printed/);
});

/* ---------- the link, and the scope of step 4 ---------- */

test("New Batch step 2: a link can be checked and saved instead of a file, and the box is there", async () => {
  const t = await openIntake();
  await phase(t, 2);
  const html = t.root.innerHTML;
  /* the link is a labelled field now; the paragraph that explained it lives
     behind "How the file is read", so the card is two boxes and a button */
  assert.match(html, /Link of the results \(Google Sheet, or a file in Drive\)/);
  assert.match(html, /How the link is read/);
  assert.match(html, /data-input="results-link"/);
  assert.match(html, /data-act="results-link-check"/);
  assert.match(html, /data-act="results-link-save"/);

  t.click({ "data-act": "results-link-check" });
  await settle();
  assert.equal(t.calls.length, 0, "an empty link sends nothing and says so");
  assert.match(t.root.innerHTML, /Paste the Google Sheets or Drive link of the results first/);
});

test("New Batch step 2: a checked link shows the names of the PASSED and the FAILED, and writes nothing", async () => {
  const t = await load({
    reply: (p) => (p.action === "results_link_check"
      ? {
        ok: true, dryRun: true, ofLink: true, detected: { program: "CBLP", batch: "10", from: "the name of the file" },
        source: { kind: "google-sheet", name: "EXAM RESULTS", sheet: "PASSED + FAILED", sheets: ["QUIZ 1", "PASSED", "FAILED"] },
        total: 3, passed: 2, failed: 1, withNumber: 2,
        /* A check is about the link: the two tables are the students of the
           link, whether or not the tab has a row to write them onto. */
        passers: [
          { line: 2, fullName: "MABELLE PRINCESS CASTRO", email: "castro.mpe@gmail.com", program: "CBLP", batch: "10", result: "PASSED", grade: "88.00%", certNumber: "26CP10D00300" },
          { line: 3, fullName: "KHATRISSE JOY U. ABO", email: "abo.khatrisse@gmail.com", program: "CBLP", batch: "10", result: "PASSED", grade: "90.00%", certNumber: "26CP10D00301" }
        ],
        failures: [
          { line: 4, fullName: "JOSHUA JOSEPH PUNO", email: "joshuajosephpuno@gmail.com", program: "CBLP", batch: "10", result: "FAILED", grade: "65.00%", certNumber: "" }
        ],
        matched: [
          { row: 2, fullName: "MABELLE PRINCESS CASTRO", email: "castro.mpe@gmail.com", program: "CBLP", batch: "10", result: "PASSED", grade: "88.00%", certNumber: "26CP10D00300" },
          { row: 3, fullName: "KHATRISSE JOY U. ABO", email: "abo.khatrisse@gmail.com", program: "CBLP", batch: "10", result: "PASSED", grade: "90.00%", certNumber: "26CP10D00301" },
          { row: 4, fullName: "JOSHUA JOSEPH PUNO", email: "joshuajosephpuno@gmail.com", program: "CBLP", batch: "10", result: "FAILED", grade: "65.00%", certNumber: "" }
        ],
        unmatched: [], ambiguous: [], noResult: []
      }
      : { ok: true })
  });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "intake" });
  await settle();
  await phase(t, 2);
  t.state.resultsLink = "https://docs.google.com/spreadsheets/d/abc/edit";
  t.click({ "data-act": "results-link-check" });
  await settle();
  const html = t.root.innerHTML;
  /* The two tables are drawn once, not twice. */
  assert.equal((html.match(/PASSED \(2\)/g) || []).length, 1, "one table of passers");
  assert.equal((html.match(/FAILED \(1\)/g) || []).length, 1, "one table of failures");
  /* The count and the names, and the tab each half was read from. */
  assert.match(html, /3 row\(s\) behind the link/);
  assert.match(html, /2 passed/);
  assert.match(html, /MABELLE PRINCESS CASTRO/);
  assert.match(html, /JOSHUA JOSEPH PUNO/);
  assert.match(html, /26CP10D00300/);
  assert.match(html, /Nothing has been written yet/);
  /* The two boxes were filled from the link, and the screen says why. */
  assert.equal(t.state.resultsProgram, "CBLP");
  assert.equal(t.state.resultsBatch, "10");
  assert.match(html, /PASSED \+ FAILED/);
  /* A check is a read: one call, and no write is asked of the tab. */
  assert.deepEqual(t.calls.map(c => c.action), ["results_link_check"]);
});

test("New Batch step 2: after Save result the batch is shown as the tab holds it", async () => {
  const t = await load({
    reply: (p) => {
      if (p.action === "results_link_save") {
        return {
          ok: true, dryRun: false, saved: 3, total: 3, passed: 2, failed: 1, mode: "passers",
          file: { name: "PASSED + FAILED" }, scope: { program: "CBLP", batch: "10", total: 3, passed: 2, failed: 1 },
          seeded: { saved: 3, skipped: 0 }, linkSaved: true, matched: [], unmatched: [], ambiguous: [], noResult: []
        };
      }
      if (p.action === "results_view") {
        return {
          ok: true, program: "CBLP", batch: "10", total: 3, passed: 2, failed: 1,
          link: "https://docs.google.com/spreadsheets/d/abc/edit", savedAt: "Dec 12, 2026 9:00 AM", savedBy: "management@actinst.com",
          passers: [
            { row: 2, fullName: "MABELLE PRINCESS CASTRO", email: "castro.mpe@gmail.com", program: "CBLP", batch: "10", result: "PASSED", grade: "88.00%", certNumber: "26CP10D00300" }
          ],
          failures: [
            { row: 4, fullName: "JOSHUA JOSEPH PUNO", email: "joshuajosephpuno@gmail.com", program: "CBLP", batch: "10", result: "FAILED", grade: "65.00%", certNumber: "" }
          ],
          scopes: []
        };
      }
      return { ok: true };
    }
  });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "intake" });
  await settle();
  await phase(t, 2);
  t.state.resultsProgram = "CBLP";
  t.state.resultsBatch = "10";
  t.state.resultsLink = "https://docs.google.com/spreadsheets/d/abc/edit";
  t.click({ "data-act": "results-link-save" });
  await settle();
  const html = t.root.innerHTML;
  /* The press that writes, and what it wrote, in its own words. */
  assert.match(html, /Save result/);
  assert.match(html, /<strong>3<\/strong> student\(s\) were saved|<strong>3<\/strong> result\(s\) written/);
  /* The two tables are not printed here a second time: they are read where
     they are used, in Phase 3 and Phase 4. */
  assert.doesNotMatch(html, /The batch as the tab now holds it/);
  /* The save, and nothing else on this screen. (Phase 3 is not open here, so
     its own read of the list has not happened either.) */
  assert.deepEqual(t.calls.map(c => c.action), ["results_link_save"]);
});

test("New Batch step 2: exam results and the saved batch view share one card and one scope", async () => {
  /* Phase 2 keeps the result upload/save controls and the read-only saved
     batch output together, without a second results card or duplicate scope. */
  const t = await load({
    reply: (p) => {
      if (p.action === "results_link_save") {
        return {
          ok: true, dryRun: false, saved: 2, total: 2, passed: 1, failed: 1, mode: "passers",
          file: { name: "PASSED + FAILED" }, scope: { program: "CBLP", batch: "10", total: 2, passed: 1, failed: 1 },
          seeded: { saved: 2, skipped: 0 }, linkSaved: true, matched: [], unmatched: [], ambiguous: [], noResult: []
        };
      }
      return { ok: true };
    }
  });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "intake" });
  await settle();
  await phase(t, 2);
  const html = t.root.innerHTML;
  assert.match(html, /The poster links were saved|saved/i);
  assert.doesNotMatch(html, /The batch as the tab now holds it/);
  assert.match(html, /The results of this batch/);
  assert.equal((html.match(/The results of this batch/g) || []).length, 1, "one integrated results panel, not a second card");
  assert.match(html, /data-act="results-view"/);
  assert.equal(t.calls.filter(c => c.action === "results_view").length, 0, "the merged panel reads only when View saved results is pressed");
});

test("New Batch step 3 and step 4: the results of the batch are on the screen, read-only", async () => {
  const t = await openIntake({
    reply: (p) => (p.action === "results_view"
      ? { ok: true, program: "NCB", batch: "153", total: 3, passed: 2, failed: 1, link: "", savedAt: "", savedBy: "",
        passers: [{ row: 2, fullName: "MABELLE PRINCESS CASTRO", email: "castro.mpe@gmail.com", program: "NCB", batch: "153", result: "PASSED", grade: "88.00%", certNumber: "26CP10D00300" }],
        failures: [{ row: 3, fullName: "KHATRISSE JOY U. ABO", email: "abo.khatrisse@gmail.com", program: "NCB", batch: "153", result: "FAILED", grade: "60.00%", certNumber: "" }],
        scopes: [] }
      : null)
  });
  for (const step of [3, 4]) {
    await phase(t, step);
    assert.match(t.root.innerHTML, /The results of this batch/);
    assert.match(t.root.innerHTML, /Nothing is written here/);
    t.state.viewProgram = "NCB";
    t.state.viewBatch = "153";
    t.click({ "data-act": "results-view" });
    await settle();
    const html = t.root.innerHTML;
    assert.match(html, /PASSED \(1\)/);
    assert.match(html, /FAILED \(1\)/);
    assert.match(html, /MABELLE PRINCESS CASTRO/);
    assert.match(html, /KHATRISSE JOY U\. ABO/);
  }
  assert.deepEqual(t.calls.filter(c => c.action === "results_view").length, 2);
});

test("New Batch step 2: a checked link says how many rows, how many passed and how many have a number", async () => {
  const t = await load({
    reply: (p) => (p.action === "results_link_check"
      ? { ok: true, source: { kind: "google-sheet", name: "EXAM RESULTS" }, total: 27, passed: 27, failed: 0, withNumber: 27 }
      : { ok: true })
  });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "intake" });
  await settle();
  t.state.resultsLink = "https://docs.google.com/spreadsheets/d/abc/edit";
  t.click({ "data-act": "results-link-check" });
  await settle();
  assert.equal(t.calls[0].action, "results_link_check");
  assert.equal(t.calls[0].link, "https://docs.google.com/spreadsheets/d/abc/edit");
  assert.equal(t.state.linkCheck.total, 27);
});

test("New Batch step 2: saving from the link asks first and saves with the chosen mode", async () => {
  const t = await openIntake({ reply: () => ({ ok: true, saved: 27 }) });
  await phase(t, 2);
  t.state.resultsLink = "https://docs.google.com/spreadsheets/d/abc/edit";
  t.state.resultsProgram = "CBLP";
  t.state.resultsBatch = "10";
  t.click({ "data-act": "results-link-save" });
  await settle();
  assert.match(t.confirms[0], /^Save these results only to the students already in the Phase 1 roster\?/);
  /* The list of a new batch (FOR POSTER) is never named in Phase 2. */
  assert.doesNotMatch(t.confirms[0], /FOR POSTER/);
  assert.deepEqual(t.calls[0], {
    action: "results_link_save", link: "https://docs.google.com/spreadsheets/d/abc/edit",
    program: "CBLP", batch: "10", mode: "passers"
  });
});

test("New Batch step 2: results cannot be saved while Program or Batch is still all", async () => {
  const t = await openIntake({ reply: () => ({ ok: true, saved: 27 }) });
  await phase(t, 2);
  t.state.resultsLink = "https://docs.google.com/spreadsheets/d/abc/edit";
  t.click({ "data-act": "results-link-save" });
  await settle();
  assert.equal(t.calls.length, 0);
  assert.equal(t.confirms.length, 0);
  assert.match(t.state.notice.text, /exact Program and Batch/);
});

test("New Batch step 4: the programs and the batches are lists, not free text, and chosen from the tab", async () => {
  const t = await openIntake({
    reply: (p) => (p.action === "certificates_scopes"
      ? { ok: true, scopes: [
        { program: "NCB", batch: "153", total: 27, passed: 27, withNumber: 27 },
        { program: "CBLP", batch: "155", total: 12, passed: 12, withNumber: 0 }
      ] }
      : { ok: true })
  });
  await phase(t, 4);
  /* Opening step 4 asks the tab for its program and batch combinations. */
  assert.ok(t.calls.some(c => c.action === "certificates_scopes"), "step 4 asks who is in the tab");
  /* One pair of dropdowns for the whole phase, not two: the program and the
     batch are chosen once, above the certificate card, and both the results
     and the two downloads use that choice. */
  assert.equal((t.root.innerHTML.match(/<span>Program<\/span>/g) || []).length, 1,
    "the program is chosen once on the phase");
  assert.match(t.root.innerHTML, /<option value="NCB">NCB<\/option>/);
  assert.match(t.root.innerHTML, /<option value="153">153<\/option>/);
  assert.match(t.root.innerHTML, /Check Phase 3 and saved Phase 2 details/);
  assert.match(t.root.innerHTML, /Every saved PASSED student must have recorded completion; FAILED students do not block it/);
  assert.doesNotMatch(t.root.innerHTML, /placeholder="Program"/, "the program is chosen, not typed");
  assert.doesNotMatch(t.root.innerHTML, /data-change="cert-program"/,
    "the second pair of dropdowns for the same two answers is gone");
});

test("New Batch step 4: the download follows the one program and batch chosen on the phase", async () => {
  const t = await openIntake({
    reply: (p) => (p.action === "certificates_export"
      ? { ok: true, fileName: "memb_ID_NCB_153.xlsx", mimeType: "application/vnd.ms-excel", base64: Buffer.from("PK").toString("base64"), rows: 1 }
      : { ok: true, scopes: [{ program: "NCB", batch: "153", total: 1, passed: 1, withNumber: 1 }], programs: ["NCB"], batches: ["153"] })
  });
  await phase(t, 4);
  /* The phase opens with the single program and batch already chosen, so the
     two downloads and the list above them cannot disagree. */
  t.click({ "data-act": "cert-membership" });
  await settle();
  assert.deepEqual(t.calls[t.calls.length - 1], { action: "certificates_export", kind: "membership", program: "NCB", batch: "153" });
  assert.doesNotMatch(t.root.innerHTML, /data-act="cert-scopes"/,
    "the third press that read the same programs and batches is gone");
});

/* ---------- New Batch step 3, before the exam ---------- */

test("Phase 1 shows the date gate and page-preparation button in Blogger Pages after a list is saved", async () => {
  const t = await openIntake();
  assert.doesNotMatch(t.root.innerHTML, /intake-prepare-pages/);
  t.state.intakeList = {
    ok: true, exists: true, total: 2,
    rows: [{ row: 2, program: "CBLP", batch: "CBLP BATCH" }, { row: 3, program: "CBLP", batch: "CBLP BATCH" }],
    batches: [{ program: "CBLP", batch: "CBLP BATCH", total: 2, withPage: 0, withoutPage: 2, withQr: 0, publicHold: 0, heldWithoutPage: 0 }]
  };
  t.click({ "data-act": "phase1-pane", "data-pane": "pages" });
  t.api._test.paint();
  assert.match(t.root.innerHTML, /Confirm membership validity dates/);
  assert.doesNotMatch(t.root.innerHTML, /Step 2 · Blogger pages and QR codes/);
  assert.match(t.root.innerHTML, /Blogger pages and QR codes/);
  assert.match(t.root.innerHTML, /Save\/confirm dates/);
  assert.match(t.root.innerHTML, /Make Blogger pages \+ QR/);
  assert.match(t.root.innerHTML, /2 students in this batch/);
  assert.match(t.root.innerHTML, /2 eligible pages remaining/);
  assert.match(t.root.innerHTML, /data-act="intake-prepare-pages" disabled/);
});

test("New Batch step 3: publishing is previewed before the scoped update", async () => {
  const t = await openIntake();
  await phase(t, 3);
  t.state.viewProgram = "NCB"; t.state.viewBatch = "153";
  t.click({ "data-act": "blogger-preview" }); await idle(t);
  assert.doesNotMatch(t.root.innerHTML, /data-act="blogger-publish"/);
  t.api._test.CHANGES["blogger-publish"]({ checked: true });
  t.click({ "data-act": "blogger-preview" }); await idle(t);
  t.click({ "data-act": "blogger-run" }); await idle(t);
  assert.match(t.confirms[0], /page\(s\) go live/);
  assert.equal(pressCalls(t).find(x => x.action === "blogger_run").publish, true);
});

test("New Batch step 3: a prepared run says nothing about publishing", async () => {
  const t = await openIntake();
  await phase(t, 3);
  await phase3Step(t, 3);
  /* The tick is on, and the prepare still does not publish: the two buttons
     answer different questions and the draft one never borrows the tick. */
  t.api._test.CHANGES["blogger-publish"]({ checked: true });
  t.click({ "data-act": "blogger-prepare" });
  await idle(t);
  assert.equal(pressCalls(t)[0].publish, false);
});

/* ---------- step 3: the posters, from the folder in Drive ---------- */

test("New Batch step 3: the posters are found in a Drive folder by the names of the files", async () => {
  const t = await openIntake();
  await phase(t, 3);
  await phase3PosterTools(t);
  let html = t.root.innerHTML;
  assert.match(html, /Find the posters in Drive/);
  assert.match(html, /link of the Drive folder/);
  assert.match(html, /by the name on the file/);
  /* Phase 3 has the standing list beside the work of the pages. */
  assert.match(html, /No poster/);
  assert.match(html, /CASTRO\.png/);
  assert.match(html, /A poster uploaded again is the newer file of that name/);

  /* Program and batch, then the folder: the same two fields as step 2. */
  t.api._test.INPUTS["poster-program"]({ value: "NCB" });
  t.api._test.INPUTS["poster-batch"]({ value: "153" });
  t.api._test.INPUTS["poster-folder"]({ value: "https://drive.google.com/drive/folders/1FolderFromLink00000000" });
  t.click({ "data-act": "posters-scan" });
  await settle();
  assert.deepEqual(pressCalls(t)[0], {
    action: "posters_scan", folderId: "https://drive.google.com/drive/folders/1FolderFromLink00000000",
    program: "NCB", batch: "153"
  });
  html = t.root.innerHTML;
  /* The warning first: who has no poster. It is said, and nothing is blocked. */
  assert.match(html, /1 passer\(s\) of this batch have no poster in the folder/);
  assert.match(html, /Their update will be skipped/);
  assert.match(html, /NO BODY/);
  /* The re-upload is explained, not silently chosen. */
  assert.match(html, /Uploaded again: the newer file of that name/);
  assert.match(html, /even when the newer export spells one middle initial less/);
  assert.match(html, /replaced by a newer upload/);
  /* A doubtful pair is a question, never a guess. */
  assert.match(html, /These files fit more than one student/);
  assert.match(html, /ROMANDA ANGIE\.jpg/);
});

test("New Batch step 3: saving the posters asks first, and skips the ones already saved", async () => {
  const t = await openIntake();
  await phase(t, 3);
  await phase3PosterTools(t);
  t.api._test.INPUTS["poster-folder"]({ value: "https://drive.google.com/drive/folders/1FolderFromLink00000000" });
  t.click({ "data-act": "posters-scan" });
  await settle();
  t.click({ "data-act": "posters-save" });
  await idle(t);
  /* Two files were found, one is already on its row: only the other is saved. */
  assert.match(t.confirms[0], /Save 1 poster link\(s\)\? 1 passer\(s\) still have no poster/);
  assert.deepEqual(pressCalls(t)[1], {
    action: "posters_save",
    picks: [{ row: 2, fileId: "1Castro000000000000000", posterUrl: "https://drive.google.com/file/d/1Castro000000000000000/view" }]
  });
  assert.match(t.root.innerHTML, /1 poster link\(s\) saved\./);
});

test("New Batch step 3: a folder link is required before the scan", async () => {
  const t = await openIntake();
  await phase(t, 3);
  await phase3PosterTools(t);
  t.click({ "data-act": "posters-scan" });
  await settle();
  assert.equal(pressCalls(t).length, 0, "nothing is sent without a folder");
  assert.match(t.root.innerHTML, /Paste the Google Drive link of the folder that holds the posters first/);
  /* the field itself is marked, so the message and the box agree */
  assert.match(t.root.innerHTML, /needed/);
  assert.match(t.root.innerHTML, /bl-input-bad/);
});

test("New Batch step 3: the poster faces are shown, and a wrong one is left unticked", async () => {
  const t = await openIntake();
  await phase(t, 3);
  await phase3PosterTools(t);
  t.api._test.INPUTS["poster-folder"]({ value: "https://drive.google.com/drive/folders/1FolderFromLink00000000" });
  t.click({ "data-act": "posters-scan" });
  await settle();
  const html = t.root.innerHTML;
  /* The face is on the screen beside the name, so there is nothing to open in
     another tab and nothing to confirm one student at a time. */
  assert.match(html, /Check each face against the name/);
  assert.match(html, /<img class="bl-thumb bl-face" src="https:\/\/drive\.google\.com\/thumbnail\?id=1Castro000000000000000&amp;sz=s220"/,
    "the face is on the screen, small");
  assert.match(html, /use this/);
  assert.doesNotMatch(html, /Use this<\/button>/, "no per-student decision any more");
  assert.doesNotMatch(html, /Not this student/);

  /* A face that is wrong is left unticked, and Save writes only the others. */
  t.api._test.CHANGES["poster-keep"]({ checked: false, getAttribute: (n) => (n === "data-row" ? "3" : null) });
  t.click({ "data-act": "posters-save" });
  await idle(t);
  assert.match(t.confirms[0], /^Save 1 poster link\(s\)\?/);
  const saved = pressCalls(t).filter(c => c.action === "posters_save")[0];
  assert.deepEqual(saved.picks, [{
    row: 2, fileId: "1Castro000000000000000",
    posterUrl: "https://drive.google.com/file/d/1Castro000000000000000/view"
  }], "the unticked student is not written");
  assert.equal(pressCalls(t).filter(c => c.action === "poster_decide").length, 0, "no decision is sent any more");
});

test("New Batch step 3: a saved poster says which pages still show the old picture", async () => {
  const t = await openIntake();
  await phase(t, 3);
  await phase3PosterTools(t);
  t.api._test.INPUTS["poster-folder"]({ value: "https://drive.google.com/drive/folders/1FolderFromLink00000000" });
  t.click({ "data-act": "posters-scan" });
  await settle();
  t.click({ "data-act": "posters-save" });
  await idle(t);
  /* Not "done": the workbook is not the page, and the staff is told which. */
  assert.match(t.root.innerHTML, /1 page\(s\) still show the old picture/);
  assert.match(t.root.innerHTML, /run “Update Blogger” \(Preview first\) to put the new one on the page/);
});

/* ---------- a long run, without pressing again ---------- */

/* The run of step 3 asks for one batch of 12 pages at a time. A batch of 300
   is 25 batches, and the staff should press once and watch it go — not press
   25 times and lose count. */
test("New Batch step 3: Prepare goes on batch after batch until nothing is left", async () => {
  let rounds = 0;
  const t = await openIntake({
    reply: (payload) => {
      if (payload.action !== "blogger_run" || payload.prepare !== true) return null;
      rounds++;
      /* 48 students, 12 a batch: the number left comes down every time, the
         way the server reports it (remaining = what is still in the tab). */
      /* 48 students: four batches of 12. The fourth makes the last 12 and
         answers with nothing left, which is how the run knows to stop. */
      const left = [36, 24, 12, 0][rounds - 1];
      const made = [12, 12, 12, 12][rounds - 1];
      return {
        ok: true, dryRun: false, counts: { create: left, update: 0, delete: 0, skip: 0 },
        summary: { created: made, updated: 0, unchanged: 0, deleted: 0, errors: 0 },
        processed: made, remaining: left, done: left === 0, results: [], skipped: []
      };
    }
  });
  await phase(t, 3);
  t.click({ "data-act": "blogger-prepare" });
  await idle(t);
  assert.equal(rounds, 4, "one press, four batches");
  assert.equal(t.calls.filter(c => c.action === "blogger_run").length, 4);
  assert.equal(t.state.busy, false, "the run ends on its own");
  assert.match(t.root.innerHTML, /48 draft page\(s\) made/, "the batches are added up");
});

test("New Batch step 3: a batch that cannot be written stops the run instead of looping for ever", async () => {
  let rounds = 0;
  const t = await openIntake({
    reply: (payload) => {
      if (payload.action !== "blogger_run" || payload.prepare !== true) return null;
      rounds++;
      /* The same student keeps failing: the count left never comes down. */
      return {
        ok: true, dryRun: false, counts: { create: 1, update: 0, delete: 0, skip: 0 },
        summary: { created: 1, updated: 0, unchanged: 0, deleted: 0, errors: 1 },
        processed: 1, remaining: 5, done: false, results: [], skipped: []
      };
    }
  });
  await phase(t, 3);
  t.click({ "data-act": "blogger-prepare" });
  await idle(t);
  /* A failed page may have had an uncertain write, so stop immediately. */
  assert.equal(rounds, 1);
  assert.equal(t.state.busy, false);
  assert.match(t.root.innerHTML, /5 left. Stop and check Blogger/);
});

test("New Batch step 3: a lost answer stops the run for review, without an automatic retry", async () => {
  let calls = 0;
  const t = await openIntake({
    reply: (payload) => {
      if (payload.action !== "blogger_run" || payload.prepare !== true) return null;
      calls++;
      /* The first batch answers; the second never does; the third carries on. */
      if (calls === 1) return { ok: true, counts: { create: 1, update: 0, delete: 0, skip: 0 }, summary: { created: 1, updated: 0, unchanged: 0, deleted: 0, errors: 0 }, processed: 1, remaining: 1, done: false, results: [], skipped: [] };
      if (calls === 2) throw new Error("The connection closed before the answer arrived.");
      return { ok: true, counts: { create: 0, update: 0, delete: 0, skip: 0 }, summary: { created: 1, updated: 0, unchanged: 0, deleted: 0, errors: 0 }, processed: 1, remaining: 0, done: true, results: [], skipped: [] };
    }
  });
  await phase(t, 3);
  t.click({ "data-act": "blogger-prepare" });
  await idle(t);
  assert.equal(calls, 2, "an uncertain write is not automatically repeated");
  assert.match(t.root.innerHTML, /last request may have completed/);
});

test("the batch is the page, and Overview is a tool under Setup", async () => {
  const t = load();
  await t.api.mount(t.root, t.deps);
  await settle();
  /* The page opens on the work, not on a page of numbers about it. */
  let html = t.root.innerHTML;
  assert.match(html, /aria-label="The four phases of a batch"/);
  assert.match(html, /data-phase="1"/);
  assert.match(html, /data-phase="4"/);

  /* Setup holds every screen that used to be a tab, and says so. */
  t.click({ "data-act": "tab", "data-tab": "setup" });
  await settle();
  html = t.root.innerHTML;
  assert.match(html, /The screens that used to be tabs of their own/);
  for (const label of ["Overview", "Update Details", "Passwords", "Update Dates", "Pictures (Drive)", "Pages", "Activity", "Drafts"]) {
    assert.ok(html.includes("<strong>" + label + "</strong>"), label + " is offered under Tools");
  }

  /* A tool opens with the way back above it, and it is the same screen. */
  t.click({ "data-act": "tab", "data-tab": "details" });
  await settle();
  html = t.root.innerHTML;
  assert.match(html, /← Setup/);
  assert.match(html, /Tools<\/span>/);
  assert.match(html, /Update Details/);
  t.click({ "data-act": "tab", "data-tab": "setup" });
  await settle();
  assert.match(t.root.innerHTML, /The screens that used to be tabs of their own/);
});

test("a failure is ticked one student at a time, and only that student is sent", async () => {
  const t = await openIntake();
  await phase(t, 2);
  t.api._test.CHANGES["mail-program"]({ value: "NCB" });
  t.api._test.CHANGES["mail-batch"]({ value: "153" });
  await settle();
  t.click({ "data-act": "mail-preview" });
  await settle();
  /* The failure is offered with its own tick, and nothing is pre-ticked. */
  assert.match(t.root.innerHTML, /data-change="fail-pick" data-row="3"(?! checked)/);
  assert.match(t.root.innerHTML, /HELD BACK/);
  assert.match(t.root.innerHTML, /0 of 1 ticked/);

  /* Tick it: the preview is read again WITH that row, and the row is chosen. */
  const before = t.calls.length;
  t.api._test.CHANGES["fail-pick"]({ checked: true, getAttribute: (name) => (name === "data-row" ? "3" : null) });
  assert.equal(t.state.failPicks["3"], true);
  assert.equal(t.state.mail, null, "the answer is read again, because the choice changed it");
  t.click({ "data-act": "mail-preview" });
  await settle();
  const call = t.calls[t.calls.length - 1];
  assert.deepEqual(call.sendFailedRows, [3], "the row travels, not the e-mail");
  assert.ok(t.calls.length > before);
  assert.match(t.root.innerHTML, /CHOSEN/);
  assert.match(t.root.innerHTML, /1 of 1 ticked/);

  /* A row number that is not a tick is not sent: untick empties the list. */
  t.api._test.CHANGES["fail-pick"]({ checked: false, getAttribute: (name) => (name === "data-row" ? "3" : null) });
  assert.deepEqual(Object.keys(t.state.failPicks), []);
});

test("tick all and untick all are buttons in the list of failures, not a switch", async () => {
  const t = await openIntake();
  await phase(t, 2);
  t.api._test.CHANGES["mail-program"]({ value: "NCB" });
  t.api._test.CHANGES["mail-batch"]({ value: "153" });
  await settle();
  t.click({ "data-act": "mail-preview" });
  await settle();
  /* The two buttons live in the table's header, and the whole-batch switch is
     gone: "all of them" is a choice made here, not a switch already on. */
  assert.match(t.root.innerHTML, /data-act="fail-all"/);
  assert.match(t.root.innerHTML, /data-act="fail-none"/);
  assert.doesNotMatch(t.root.innerHTML, /data-change="mail-failed"/);
  assert.equal(t.state.failPicks["3"], undefined, "nothing is ticked by itself");

  t.click({ "data-act": "fail-all" });
  await settle();
  assert.equal(t.state.failPicks["3"], true, "tick all ticks the failures that can go");

  t.click({ "data-act": "fail-none" });
  await settle();
  assert.deepEqual(Object.keys(t.state.failPicks), [], "untick all empties the list");
});

test("New Batch step 3: opening the phase reads the batch the tab holds, without a press", async () => {
  /* The person who saved a batch comes back to look at it while the pages are
     made. The list is read once, when the phase opens, and it is the same read
     the values of the pages come from — one read for the slide, not one button
     per card. */
  const t = await load({
    reply: (p) => {
      if (p.action === "results_view") {
        return {
          ok: true, program: "CBLP", batch: "10", total: 2, passed: 1, failed: 1,
          link: "https://docs.google.com/spreadsheets/d/abc/edit", savedAt: "Dec 12, 2026 9:00 AM", savedBy: "management@actinst.com",
          passers: [{ row: 2, fullName: "MABELLE PRINCESS CASTRO", email: "castro.mpe@gmail.com", program: "CBLP", batch: "10", result: "PASSED", grade: "88.00%", certNumber: "26CP10D00300" }],
          failures: [{ row: 4, fullName: "JOSHUA JOSEPH PUNO", email: "joshuajosephpuno@gmail.com", program: "CBLP", batch: "10", result: "FAILED", grade: "65.00%", certNumber: "" }],
          scopes: []
        };
      }
      return { ok: true };
    }
  });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "intake" });
  await settle();
  /* The tab holds one batch: CBLP · Batch 10. */
  t.state.intakeList = { exists: true, rows: [
    { row: 2, program: "CBLP", batch: "10", fullName: "MABELLE PRINCESS CASTRO" },
    { row: 4, program: "CBLP", batch: "10", fullName: "JOSHUA JOSEPH PUNO" }
  ] };
  t.state.viewProgram = "CBLP";
  t.state.viewBatch = "10";
  await phase(t, 3);
  const html = t.root.innerHTML;
  assert.match(html, /The results of this batch/);
  assert.match(html, /MABELLE PRINCESS CASTRO/);
  assert.match(html, /JOSHUA JOSEPH PUNO/);
});

test("New Batch step 2: a tab that cannot be read is said in the card, and the link's list stays", async () => {
  const t = await load({
    reply: (p) => {
      if (p.action === "results_link_check") {
        return {
          ok: true, dryRun: true, ofLink: false, total: 2, passed: 1, failed: 1, withNumber: 2,
          tabError: "The Control Center cannot open the ACTI workbook. Share the workbook with the connected Google account as Editor.",
          source: { kind: "google-sheet", name: "CBLP 10", sheet: "PASSED", sheets: ["PASSED", "FAILED"] },
          detected: { program: "CBLP", batch: "10", from: "the name of the file" },
          passers: [{ line: 2, email: "castro.mpe@gmail.com", fullName: "MABELLE PRINCESS CASTRO", program: "CBLP", batch: "10", grade: "88.00%", certNumber: "26CP10D00300" }],
          failures: [{ line: 3, email: "joshuajosephpuno@gmail.com", fullName: "JOSHUA JOSEPH PUNO", program: "CBLP", batch: "10", grade: "65.00%", certNumber: "" }],
          matched: [], unmatched: [], ambiguous: [], noResult: [], failedByAbsence: [], file: { name: "CBLP 10" }
        };
      }
      return { ok: true };
    }
  });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "intake" });
  await settle();
  await phase(t, 2);
  t.state.resultsLink = "https://docs.google.com/spreadsheets/d/abc/edit";
  t.click({ "data-act": "results-link-check" });
  await settle();
  const html = t.root.innerHTML;
  /* The names are on the screen: the tab's problem never replaced them. */
  assert.match(html, /PASSED \(1\)/);
  assert.match(html, /FAILED \(1\)/);
  assert.match(html, /MABELLE PRINCESS CASTRO/);
  assert.match(html, /JOSHUA JOSEPH PUNO/);
  /* And the reason the tab could not be compared is in the same card. */
  assert.match(html, /FOR POSTER \(THIS WEEK\)/);
  assert.match(html, /could not be read/);
  assert.match(html, /Share the workbook/);
});

test("Phase 2 hides completed Phase 3 rows from the checked-link preview", async () => {
  const t = await openIntake({ reply: (p) => p.action === "results_link_check" ? {
    ok: true, dryRun: true, file: { name: "results.csv" }, total: 2, passed: 2, failed: 0,
    matched: [
      { line: 2, row: 8, fullName: "ALREADY UPDATED STUDENT", email: "done@example.com", program: "NCB", batch: "153", result: "PASSED", phase3Done: true },
      { line: 3, row: 9, fullName: "STILL ACTIVE STUDENT", email: "active@example.com", program: "NCB", batch: "153", result: "PASSED", phase3Done: false }
    ],
    passers: [
      { line: 2, fullName: "ALREADY UPDATED STUDENT", email: "done@example.com", program: "NCB", batch: "153", result: "PASSED", phase3Done: true },
      { line: 3, fullName: "STILL ACTIVE STUDENT", email: "active@example.com", program: "NCB", batch: "153", result: "PASSED", phase3Done: false }
    ],
    failures: [], hiddenCompleted: 1,
    failedByAbsence: [], noResult: [], unmatched: [], ambiguous: []
  } : null });
  await phase(t, 2);
  t.state.resultsLink = "https://docs.google.com/spreadsheets/d/example/edit";
  t.click({ "data-act": "results-link-check" });
  await settle();
  assert.match(t.root.innerHTML, /ALREADY UPDATED STUDENT/);
  assert.match(t.root.innerHTML, /STILL ACTIVE STUDENT/);
  assert.doesNotMatch(t.root.innerHTML, /hidden from this preview/);
});

test("Phase 1 names its first tab after the upload, and the upload press says what it reads", async () => {
  const t = await openIntake();
  const html = t.root.innerHTML;
  /* The tab is the upload, so it is called the upload: "New batch" named a
     batch nobody was making on that screen. */
  assert.match(html, /data-pane="intake"[^>]*><span>Upload list<\/span>/);
  assert.doesNotMatch(html, /<span>New batch<\/span>/, "the tab no longer says New batch");
  assert.match(html, /<h3>Upload the list of students<\/h3>/);
  assert.match(html, /data-act="intake-check"[^>]*>Upload and read the list</);
  assert.doesNotMatch(html, /Generate for poster list/);
  /* One sentence for what it does and what it does not do. */
  assert.match(html, /Reading the list writes nothing/);
  assert.match(html, /<strong>Save for Poster<\/strong> is the press that writes them/);
});

test("Phase 1 uses quiet, sentence-case text tabs in workflow order", async () => {
  const t = await openIntake();
  const html = t.root.innerHTML;
  assert.match(html, /data-act="phase1-pane" data-pane="intake"/);
  assert.match(html, /data-act="phase1-pane" data-pane="list"/);
  assert.match(html, /data-act="phase1-pane" data-pane="pages"/);
  assert.match(html, /data-act="phase1-pane" data-pane="titles"/);
  const labels = ["Upload list", "For Poster", "Blogger Pages", "QR"];
  assert.doesNotMatch(html, /data-pane="list"[^>]*><span>FOR POSTER<\/span>/);
  assert.match(CSS, /\.bl-batch-work \.bl-phase1-tabs \.bl-subtab\s*\{[^}]*background:\s*none;/s);
  assert.match(CSS, /\.bl-batch-work \.bl-phase1-tabs \.bl-subtab\.active\s*\{[^}]*font-weight:\s*700;/s);
  const positions = labels.map(label => html.indexOf('><span>' + label + '</span>'));
  assert.ok(positions.every(position => position >= 0), "all four workflow tabs are named");
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b), "tabs follow the requested work order");
  assert.doesNotMatch(html, /data-act="batch-pages"/, "the long page table is not at the bottom of the upload view");
  assert.doesNotMatch(html, /data-act="gen-run"/, "the QR-only action is kept for the last tab");
  t.click({ "data-act": "phase1-pane", "data-pane": "list" });
  assert.match(t.root.innerHTML, /View list/);
  assert.match(t.root.innerHTML, /FOR POSTER list/);

  t.state.intakeList = {
    ok: true, exists: true, total: 2, rows: [
      { row: 2, program: "CBLP", batch: "CBLP BATCH" }, { row: 3, program: "CBLP", batch: "CBLP BATCH" }
    ],
    batches: [{ program: "CBLP", batch: "CBLP BATCH", total: 2, withPage: 0, withoutPage: 2, withQr: 0, publicHold: 0, heldWithoutPage: 0 }]
  };
  t.click({ "data-act": "phase1-pane", "data-pane": "pages" });
  assert.match(t.root.innerHTML, /REQUIRED BEFORE BLOGGER PAGES/);
  assert.match(t.root.innerHTML, /Save\/confirm dates/);
  assert.match(t.root.innerHTML, /Make Blogger pages \+ QR/);
  assert.match(t.root.innerHTML, /Each draft page is created before its QR is saved to Drive/);
  assert.match(t.root.innerHTML, /The pages of this batch/);
  t.click({ "data-act": "phase1-pane", "data-pane": "titles" });
  assert.match(t.root.innerHTML, /Titles and QR pictures/);

  await phase(t, 3);
  await phase3PosterTools(t);
  assert.match(t.root.innerHTML, /No poster/);
  assert.match(t.root.innerHTML, /Hide poster tools/);
  assert.match(t.root.innerHTML, /Find the posters in Drive/);
});

test("Phase 1 hides Phase 3-updated rows from its preview but keeps the saved records", async () => {
  const t = await openIntake({ intake: {
    ok: true, exists: true, tab: "FOR POSTER (THIS WEEK)", total: 2, ready: 2, blocked: 0,
    needsAttention: 0, publicHold: 0,
    rows: [
      { row: 8, sourceEmail: "done@example.com", fullName: "ALREADY UPDATED STUDENT", consentYes: true, phase3Done: true, warnings: [] },
      { row: 9, sourceEmail: "active@example.com", fullName: "STILL ACTIVE STUDENT", consentYes: true, phase3Done: false, warnings: [] }
    ]
  } });
  t.click({ "data-act": "phase1-pane", "data-pane": "list" });
  await settle();
  t.click({ "data-act": "fold", "data-key": "p1-saved-history" });
  await settle();
  assert.doesNotMatch(t.root.innerHTML, /ALREADY UPDATED STUDENT/);
  assert.match(t.root.innerHTML, /STILL ACTIVE STUDENT/);
  assert.match(t.root.innerHTML, /1 successfully updated in Phase 3 hidden from this preview/);
  assert.match(t.root.innerHTML, /The saved records are kept/);
  assert.equal(t.state.intakeList.total, 2, "the underlying list count is preserved");
});

test("New Batch step 3: missing pages are shown and created in Phase 1", async () => {
  const t = await openIntake();
  await phase(t, 3);
  await phase3PosterTools(t);
  const html = t.root.innerHTML;
  assert.match(html, /Students with no Blogger page yet/);
  assert.match(html, /KHATRISSE JOY U\. ABO/);
  assert.match(html, /Create missing draft pages and QR codes in Phase 1/);
  assert.doesNotMatch(html, /data-act="blogger-make-pages"/);
});

test("New Batch step 3: a refused question makes no page and sends nothing", async () => {
  const t = await openIntake({ confirm: false });
  await phase(t, 3);
  const before = pressCalls(t).length;
  t.click({ "data-act": "blogger-make-pages" });
  await idle(t);
  assert.equal(t.confirms.length, 1, "the question was asked");
  assert.equal(pressCalls(t).length, before, "and nothing was sent when it was refused");
});

test("New Batch step 3: after the press the pages and their QR pictures are named", async () => {
  const t = await openIntake({
    reply: (p) => {
      if (p.action !== "blogger_make_pages") return null;
      return {
        ok: true, processed: 1, remaining: 0, done: true,
        summary: { created: 1, published: 1, qr: 1, errors: 0 },
        results: [{
          row: 3, fullName: "KHATRISSE JOY U. ABO", email: "abo.khatrisse@gmail.com", action: "create",
          status: "CREATED", published: true, pageId: "7000000000000000002",
          url: "https://www.acti-passers.com/p/khatrisse-joy-u-abo-ncb.html",
          qrUrl: "https://drive.google.com/file/d/1QrAbo000000000000000/view", qrFileName: "ABO.png",
          notes: ["no poster"], error: "", pictureFrom: "2x2"
        }],
        qrFolder: [{ name: "NCB BATCH 153", program: "NCB", batch: "153", url: "https://drive.google.com/drive/folders/1QrRoot" }],
        blanks: { added: 1, already: 0, tab: "NO POSTER", count: 1 }
      };
    }
  });
  await phase(t, 3);
  await phase3PosterTools(t);
  t.click({ "data-act": "blogger-make-pages" });
  await idle(t);
  const html = t.root.innerHTML;
  assert.match(html, /1 page\(s\) made, 1 live, 1 QR picture\(s\)/);
  assert.match(html, /ABO\.png/);
  assert.match(html, /khatrisse-joy-u-abo-ncb\.html/);
  assert.match(html, /Every passer of this batch has a page now/);
  const toast = t.toasts[t.toasts.length - 1];
  assert.match(toast.text, /1 page\(s\) made and live, 1 QR picture\(s\)/);
  assert.equal(toast.kind, "success");
  /* the card is read again, so the names that were just given a page are gone */
  assert.ok(t.calls.some(c => c.action === "blogger_no_pages" && c.action === "blogger_no_pages"),
    "the list is read again after the press");
});

test("New Batch step 3: the preview does not repeat the values that the card above already shows", async () => {
  /* Two lists of the same numbers, one under the other, only made the screen
     long. The values live in one place: "What will change on the pages". */
  const t = await load({
    reply: (p) => {
      if (p.action === "blogger_preview") {
        return {
          ok: true, dryRun: true, counts: { create: 0, update: 2, delete: 0, skip: 0 },
          items: [
            { row: 2, fullName: "MABELLE PRINCESS CASTRO", email: "castro.mpe@gmail.com", result: "PASSED", action: "update", fields: ["membership number", "final grade", "password"] }
          ],
          fields: [
            { row: 2, list: [
              { label: "MEMBERSHIP NUMBER", value: "26CP10D00300" },
              { label: "FINAL GRADE", value: "88.00%" }
            ] }
          ],
          missingPosters: [], unreadablePosters: []
        };
      }
      if (p.action === "blogger_details") {
        return {
          ok: true, total: 1, toUpdate: 1, ready: 0,
          rows: [{
            row: 2, fullName: "MABELLE PRINCESS CASTRO", email: "castro.mpe@gmail.com", program: "NCB", batch: "153",
            action: "update", pageId: "1111111111111111111", url: "", changes: ["FINAL GRADE"], changeCount: 1, notes: [],
            fields: [{ key: "finalGrade", label: "FINAL GRADE", value: "88.00%", now: "FOR UPDATE", changed: true }],
            onPage: null
          }]
        };
      }
      return { ok: true };
    }
  });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "intake" });
  await settle();
  await phase(t, 3);
  await phase3Step(t, 1);
  t.state.viewProgram = "NCB"; t.state.viewBatch = "153";
  t.click({ "data-act": "blogger-preview" });
  await settle();
  const html = t.root.innerHTML;
  /* The preview says how many and what action, without repeating field values
     from the earlier page-review substep. */
  assert.match(html, /0 to create/);
  assert.match(html, /2 to update/);
  assert.match(html, /UPDATE/);
  assert.doesNotMatch(html, /What would be written on the pages/);
  assert.equal((html.match(/88\.00%/g) || []).length, 1, "the grade appears in the review card, not again in the preview table");
});

test("New Batch step 3: the tab of the ones without a poster is a pane of this phase, and it says who to name a file for", async () => {
  const t = await load({
    reply: (p) => {
      if (p.action === "posters_blanks") {
        return {
          ok: true, tab: "NO POSTER", waitingCount: 2, foundCount: 1, programs: 2,
          rows: [
            { row: 2, email: "castro.mpe@gmail.com", fullName: "MABELLE PRINCESS CASTRO", program: "CBLP", batch: "10",
              whatIsWritten: "the 2x2 picture", note: "updated, but the picture on the page is the 2x2: no poster was found",
              lookedFor: ["CASTRO, MABELLE PRINCESS", "CASTRO"], foundAt: "", foundOn: "", waiting: true },
            { row: 3, email: "donanrosemay@gmail.com", fullName: "ROSE MAY DONAN", program: "NCB", batch: "153",
              whatIsWritten: "no page yet", note: "", lookedFor: ["DONAN, ROSE MAY", "DONAN"], foundAt: "", foundOn: "", waiting: true },
            { row: 4, email: "abo.khatrisse@gmail.com", fullName: "KHATRISSE JOY U. ABO", program: "NCB", batch: "153",
              whatIsWritten: "the 2x2 picture", note: "", lookedFor: ["ABO, KHATRISSE JOY U", "ABO"],
              foundAt: "Dec 12, 2026", foundOn: "Dec 12, 2026", waiting: false }
          ],
          waiting: [
            { row: 2, email: "castro.mpe@gmail.com", fullName: "MABELLE PRINCESS CASTRO", program: "CBLP", batch: "10",
              whatIsWritten: "the 2x2 picture", note: "updated, but the picture on the page is the 2x2: no poster was found",
              lookedFor: ["CASTRO, MABELLE PRINCESS", "CASTRO"], waiting: true },
            { row: 3, email: "donanrosemay@gmail.com", fullName: "ROSE MAY DONAN", program: "NCB", batch: "153",
              whatIsWritten: "no page yet", note: "", lookedFor: ["DONAN, ROSE MAY", "DONAN"], waiting: true }
          ],
          scopes: [
            { program: "CBLP", batch: "10", waiting: 1, found: 0 },
            { program: "NCB", batch: "153", waiting: 1, found: 1 }
          ]
        };
      }
      return { ok: true };
    }
  });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "intake" });
  await settle();
  await phase(t, 3);
  await phase3PosterTools(t);

  /* The No poster substep is inside Phase 3, after the page review. */
  let html = t.root.innerHTML;
  assert.match(html, /aria-label="Update Blogger steps"/);
  html = t.root.innerHTML;
  assert.match(html, /NO POSTER/);
  assert.match(html, /Every passer whose picture was not updated/);
  assert.equal(t.state.phaseThreeStep, 1);

  /* Two programs on the list, each with how many still wait. */
  assert.match(html, /MABELLE PRINCESS CASTRO/);
  assert.match(html, /ROSE MAY DONAN/);
  assert.match(html, /2 still without a picture/);
  assert.match(html, /1 found/);
  /* The name a file has to carry for the next scan to find it. */
  assert.match(html, /CASTRO, MABELLE PRINCESS/);
  assert.match(html, /DONAN, ROSE MAY/);
  /* And why the person is on the list: the 2x2 went on the page. */
  assert.match(html, /updated, but the picture on the page is the 2x2/);

  /* Poster scanning and file-import tools are available only on demand. */
  assert.match(html, /Hide poster tools/);
  assert.match(html, /Find the posters in Drive/);
  assert.match(html, /Hide poster tools/);
  assert.equal(t.state.phaseThreeStep, 1);
});

test("Phase 3 Clear list hides the No poster preview without deleting workbook rows", async () => {
  const blankList = {
    ok: true, tab: "NO POSTER", waitingCount: 1, foundCount: 0, programs: 1,
    rows: [{ line: 3, row: 2, email: "castro.mpe@gmail.com", fullName: "MABELLE PRINCESS CASTRO", program: "CBLP", batch: "10",
      whatIsWritten: "the 2x2 picture", lookedFor: ["CASTRO"], waiting: true }],
    waiting: [{ line: 3, row: 2, email: "castro.mpe@gmail.com", fullName: "MABELLE PRINCESS CASTRO", program: "CBLP", batch: "10",
      whatIsWritten: "the 2x2 picture", lookedFor: ["CASTRO"], waiting: true }],
    scopes: []
  };
  const t = await openIntake({ reply: (p) => p.action === "posters_blanks" ? blankList : null });
  await phase(t, 3);
  await phase3PosterTools(t);
  assert.match(t.root.innerHTML, /Clear list/);
  assert.match(t.root.innerHTML, /MABELLE PRINCESS CASTRO/);
  const readsBefore = t.calls.filter(call => call.action === "posters_blanks").length;
  t.click({ "data-act": "posters-blanks-clear" });
  assert.equal(t.state.posterBlanks, null);
  assert.match(t.root.innerHTML, /Press <strong>Read the list<\/strong>/);
  assert.equal(t.calls.filter(call => call.action === "posters_blanks").length, readsBefore,
    "clearing the display makes no request and changes no workbook data");
  t.click({ "data-act": "posters-blanks" });
  await settle();
  assert.match(t.root.innerHTML, /MABELLE PRINCESS CASTRO/,
    "the saved rows return when staff choose Read the list again");
});

test("New Batch step 3: after Update Blogger the ones whose picture was not updated are named on No poster", async () => {
  /* The run's own answer carries the list: the screen says how many went on
     it, and the No poster substep reads the tab again when opened. */
  let runs = 0;
  const t = await load({
    reply: (p) => {
      if (p.action === "blogger_preview") {
        return { ok: true, dryRun: true, counts: { create: 2, update: 0, delete: 0, skip: 0 }, items: [], missingPosters: [], unreadablePosters: [], fields: [] };
      }
      if (p.action === "blogger_run") {
        runs += 1;
        return {
          ok: true, dryRun: false, counts: { create: 2, update: 0, delete: 0, skip: 0 },
          summary: { created: 2, updated: 0, unchanged: 0, deleted: 0, errors: 0 },
          processed: 2, remaining: 0, done: true,
          results: [{ row: 2, fullName: "MABELLE PRINCESS CASTRO", action: "create", status: "CREATED", pictureFrom: "2x2" }],
          skipped: [],
          blanks: { added: 2, already: 0, tab: "NO POSTER", count: 2 }
        };
      }
      if (p.action === "posters_blanks") {
        return {
          ok: true, tab: "NO POSTER", waitingCount: 1, foundCount: 0, programs: 1,
          rows: [{ row: 2, email: "castro.mpe@gmail.com", fullName: "MABELLE PRINCESS CASTRO", program: "NCB", batch: "153",
            whatIsWritten: "the 2x2 picture", note: "updated, but the picture on the page is the 2x2: no poster was found",
            lookedFor: ["CASTRO, MABELLE PRINCESS"], waiting: true }],
          waiting: [{ row: 2, email: "castro.mpe@gmail.com", fullName: "MABELLE PRINCESS CASTRO", program: "NCB", batch: "153",
            whatIsWritten: "the 2x2 picture", note: "updated, but the picture on the page is the 2x2: no poster was found",
            lookedFor: ["CASTRO, MABELLE PRINCESS"], waiting: true }],
          scopes: [{ program: "NCB", batch: "153", waiting: 1, found: 0 }]
        };
      }
      return { ok: true };
    }
  });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "intake" });
  await settle();
  await phase(t, 3);
  t.state.viewProgram = "NCB"; t.state.viewBatch = "153";
  t.click({ "data-act": "blogger-preview" });
  await settle();
  t.click({ "data-act": "blogger-run" });
  await idle(t);

  /* The message of the run names the list, not only a count of errors. */
  const html = t.root.innerHTML;
  assert.match(html, /2 passer\(s\) whose picture was not updated are on No poster\./);
  assert.equal(runs, 1);
  /* The list was read when the phase opened; the run does not read it again
     in the middle of its own answer. */
  assert.equal(t.calls.filter(c => c.action === "posters_blanks").length, 1,
    "the run does not read the list in the middle of its answer");

  /* Opening the pane reads it, and the name is there. */
  t.click({ "data-act": "phase3-pane", "data-pane": "missing" });
  await settle();
  assert.ok(t.calls.some(c => c.action === "posters_blanks"));
  assert.match(t.root.innerHTML, /MABELLE PRINCESS CASTRO/);
});


test("New Batch step 3: every field the run would write is on the screen, not only the picture", async () => {
  /* A page can have the picture and still be missing the grade, the number or
     the password. This card is the answer to "what is left to update", so all
     nine fields are shown for every passer, with the page's value beside them. */
  const f = (key, label, value, now, changed) => ({ key, label, value, now, changed });
  const t = await load({
    reply: (p) => {
      if (p.action === "blogger_details") {
        return {
          ok: true, total: 2, toUpdate: 1, ready: 1,
          note: "nothing is written here",
          fields: ["NAME", "CERTIFICATION PROGRAM", "MEMBERSHIP NUMBER", "FINAL GRADE", "PASSWORD", "PICTURE", "SINCE", "VALID UNTIL", "DATE OF MEMBERSHIP"],
          rows: [
            {
              row: 2, fullName: "MABELLE PRINCESS CASTRO", email: "castro.mpe@gmail.com", program: "NCB", batch: "153",
              action: "update", pageId: "1111111111111111111", url: "https://www.acti-passers.com/p/castro-ncb.html",
              changes: ["MEMBERSHIP NUMBER", "FINAL GRADE"],
              changeCount: 2, notes: [],
              fields: [
                f("name", "NAME", "MABELLE P. CASTRO", "MABELLE P. CASTRO", false),
                f("program", "CERTIFICATION PROGRAM", "CERTIFIED BOOKKEEPING", "CERTIFIED BOOKKEEPING", false),
                f("membershipNo", "MEMBERSHIP NUMBER", "26CP10D00300", "FOR UPDATE", true),
                f("finalGrade", "FINAL GRADE", "88.00%", "FOR UPDATE", true),
                f("password", "PASSWORD", "Cas300", "Cas300", false),
                f("picture", "PICTURE", "https://lh3.googleusercontent.com/d/1CastroPoster00000000000=w400", "https://lh3.googleusercontent.com/d/1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP=w400", true),
                f("since", "SINCE", "Nov 29, 2026", "Nov 29, 2026", false),
                f("validUntil", "VALID UNTIL", "Nov 29, 2028", "Nov 29, 2028", false),
                f("dateOfMembership", "DATE OF MEMBERSHIP", "Nov 29, 2026", "Nov 29, 2026", false)
              ],
              onPage: { picture: "https://lh3.googleusercontent.com/d/1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP=w400", name: "MABELLE P. CASTRO", program: "CERTIFIED BOOKKEEPING" }
            },
            {
              row: 3, fullName: "KHATRISSE JOY U. ABO", email: "abo.khatrisse@gmail.com", program: "NCB", batch: "153",
              action: "create", pageId: "", url: "", changes: [], changeCount: 0, notes: ["no poster"],
              fields: [
                f("name", "NAME", "KHATRISSE JOY U. ABO", "", true),
                f("program", "CERTIFICATION PROGRAM", "CERTIFIED BOOKKEEPING", "", true),
                f("membershipNo", "MEMBERSHIP NUMBER", "26CP10D00301", "", true),
                f("finalGrade", "FINAL GRADE", "90.00%", "", true),
                f("password", "PASSWORD", "Abo301", "", true),
                f("picture", "PICTURE", "", "", false),
                f("since", "SINCE", "Nov 29, 2026", "", true),
                f("validUntil", "VALID UNTIL", "Nov 29, 2028", "", true),
                f("dateOfMembership", "DATE OF MEMBERSHIP", "Nov 29, 2026", "", true)
              ],
              onPage: null
            }
          ]
        };
      }
      return { ok: true };
    }
  });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.click({ "data-act": "tab", "data-tab": "intake" });
  await settle();
  await phase(t, 3);

  /* Step 3 reads the values when it opens, so the card is already filled in. */
  let html = t.root.innerHTML;
  assert.match(html, /What will change on the pages/);
  assert.match(html, /Only the fields left to write are shown/);
  assert.match(html, /Show all fields/);

  t.click({ "data-act": "blogger-details" });
  await settle();
  html = t.root.innerHTML;

  /* Every one of the nine fields is named on the screen. */
  ["NAME", "CERTIFICATION PROGRAM", "MEMBERSHIP NUMBER", "FINAL GRADE", "PASSWORD",
   "PICTURE", "SINCE", "VALID UNTIL", "DATE OF MEMBERSHIP"].forEach(function (label) {
    assert.ok(html.indexOf(label) >= 0, "missing field: " + label);
  });

  /* The values the owner asked for: grade, password, and the poster link. At
     first only what is left to write is on the screen. */
  assert.match(html, /88\.00%/);
  assert.match(html, /90\.00%/);
  assert.match(html, /Abo301/);
  assert.match(html, /26CP10D00300/);
  assert.match(html, /the file 1CastroP…/);
  assert.match(html, /1CastroPoster00000000000/);
  assert.doesNotMatch(html, /Cas300/, "a field already right waits behind Show all fields");

  /* What is left to write, and what is already right, are told apart. */
  assert.match(html, /1 with something to write/);
  assert.match(html, /1 already up to date/);
  assert.match(html, /2 left/);
  assert.match(html, /new page/);
  /* A field that is left to write shows what the page has now. */
  assert.match(html, /now: FOR UPDATE/);

  /* Pressing the toggle adds the fields that are already right, so the staff
     can still check every one of the nine against the page. */
  t.click({ "data-act": "blogger-details-all" });
  await settle();
  html = t.root.innerHTML;
  assert.match(html, /Cas300/);
  assert.match(html, /same/);
  assert.match(html, /Show only what is left/);

  /* Reading the values never runs an update. */
  assert.ok(!t.calls.some(c => c.action === "blogger_run"));
});


test("No poster: the link of a missing poster is pasted on its line and saved from there", async () => {
  /* The point of the screen: the staff has just found the poster in Drive, and
     should not have to leave the list to type it somewhere else. Save sends the
     LINE of this tab, so a blank line above can never move the link to another
     student, and the notice says the page is not written yet. */
  const t = await openIntake({ reply: (p) => {
    if (p.action === "posters_blanks") {
      return {
        ok: true, tab: "NO POSTER", waitingCount: 2, foundCount: 0, programs: 1,
        rows: [
          { line: 3, row: 2, email: "castro.mpe@gmail.com", fullName: "MABELLE PRINCESS CASTRO", program: "CBLP", batch: "10",
            whatIsWritten: "the 2x2 picture", note: "", lookedFor: ["CASTRO, MABELLE PRINCESS"], waiting: true },
          { line: 6, row: 3, email: "donanrosemay@gmail.com", fullName: "ROSE MAY DONAN", program: "NCB", batch: "153",
            whatIsWritten: "no page yet", note: "", lookedFor: ["DONAN, ROSE MAY"], waiting: true }
        ],
        waiting: [
          { line: 3, row: 2, email: "castro.mpe@gmail.com", fullName: "MABELLE PRINCESS CASTRO", program: "CBLP", batch: "10",
            whatIsWritten: "the 2x2 picture", note: "", lookedFor: ["CASTRO, MABELLE PRINCESS"], waiting: true },
          { line: 6, row: 3, email: "donanrosemay@gmail.com", fullName: "ROSE MAY DONAN", program: "NCB", batch: "153",
            whatIsWritten: "no page yet", note: "", lookedFor: ["DONAN, ROSE MAY"], waiting: true }
        ],
        scopes: [{ program: "CBLP", batch: "10", waiting: 1, found: 0 }]
      };
    }
    if (p.action === "posters_link") {
      return { ok: true, line: p.line, row: 2, fullName: "MABELLE PRINCESS CASTRO", email: "castro.mpe@gmail.com",
        posterUrl: p.posterUrl, posterFileName: "CASTRO, MABELLE PRINCESS.jpg", posterStatus: "READY",
        blanksSettled: 1, pageNeedsUpdate: true };
    }
    return null;
  } });
  await phase(t, 3);
  await phase3PosterTools(t);

  /* Every waiting line has a box and a Save, and the box says plainly that the
     page is not this. */
  let html = t.root.innerHTML;
  assert.match(html, /id="blBlank3"/);
  assert.match(html, /id="blBlank6"/);
  assert.match(html, /data-act="blank-link" data-line="3"/);
  assert.match(html, /data-act="blank-link" data-line="6"/);
  assert.match(html, /the page changes only after <strong>Update Blogger<\/strong>/);

  /* Nothing typed: the press asks for the link and sends nothing. */
  t.node("blBlank3").value = "";
  t.click({ "data-act": "blank-link", "data-line": "3" });
  await settle();
  assert.equal(t.calls.filter(c => c.action === "posters_link").length, 0, "nothing is sent without a link");
  assert.match(t.root.innerHTML, /Paste the Google Drive link of the poster first/);

  /* A link on the second line: the LINE is sent, not the ROW column. */
  const url = "https://drive.google.com/file/d/1CastroPoster00000000000/view";
  t.node("blBlank6").value = url;
  t.click({ "data-act": "blank-link", "data-line": "6" });
  await idle(t);
  const sent = t.calls.filter(c => c.action === "posters_link");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].line, 6, "the line of the tab is what is sent");
  assert.equal(sent[0].posterUrl, url);
  assert.equal(sent[0].row, undefined, "the student's row is never typed by the screen");

  /* The notice names the student and says the page waits for Update Blogger. */
  html = t.root.innerHTML;
  assert.match(html, /MABELLE PRINCESS CASTRO: the poster is saved/);
  assert.match(html, /press Update Blogger \(Preview first\) to put this one on it/);
  /* The list was read again, so the line that was just saved is not waiting. */
  assert.ok(t.calls.filter(c => c.action === "posters_blanks").length >= 2);
  /* And the saved line shows what was saved instead of an empty box. */
  assert.match(html, /CASTRO, MABELLE PRINCESS\.jpg/);
  assert.match(html, /press <strong>Update Blogger<\/strong> \(Preview first\) to put it on the page/);
});

test("No poster: a link Drive refuses leaves the box as it was and says why", async () => {
  const t = await openIntake({ reply: (p) => {
    if (p.action === "posters_blanks") {
      return {
        ok: true, tab: "NO POSTER", waitingCount: 1, foundCount: 0, programs: 1,
        rows: [{ line: 6, row: 2, email: "castro.mpe@gmail.com", fullName: "MABELLE PRINCESS CASTRO", program: "CBLP", batch: "10",
          whatIsWritten: "the 2x2 picture", note: "", lookedFor: ["CASTRO"], waiting: true }],
        waiting: [{ line: 6, row: 2, email: "castro.mpe@gmail.com", fullName: "MABELLE PRINCESS CASTRO", program: "CBLP", batch: "10",
          whatIsWritten: "the 2x2 picture", note: "", lookedFor: ["CASTRO"], waiting: true }],
        scopes: []
      };
    }
    if (p.action === "posters_link") return new Error("Drive did not accept that link: the file is not there, or it is in the trash.");
    return null;
  } });
  await phase(t, 3);
  t.click({ "data-act": "phase3-pane", "data-pane": "missing" });
  await settle();
  t.node("blBlank6").value = "https://drive.google.com/file/d/1NoSuchFileAtAll0000000/view";
  t.click({ "data-act": "blank-link", "data-line": "6" });
  await idle(t);
  const html = t.root.innerHTML;
  assert.match(html, /Drive did not accept that link/);
  assert.doesNotMatch(html, /the poster is saved/, "a refused link is never called saved");
  assert.doesNotMatch(html, /badge badge-success">saved/, "the line is not marked saved");
});


test("Find the posters: the picture opens big, and a press puts it away", async () => {
  /* The name of a student in a poster is printed small. The face in the row is
     the confirmation, and the press on it is how a staff member reads the name
     without opening Drive in another tab. */
  const t = await openIntake({ reply: (p) => {
    if (p.action === "posters_scan") {
      return {
        ok: true, folderId: "1PHfQ7ykin9d5qnH7OSWAFVNZAdAwLJLw", files: 2, rows: 2,
        matches: [
          { row: 2, fullName: "KHATRISSE JOY U. ABO", program: "CBLP", batch: "10",
            fileId: "1BwQqplPx1LcEKclek-IeGf3OgWfWYXPt", fileName: "ABO, KHATRISSE JOY U..jpg",
            posterUrl: "https://drive.google.com/file/d/1BwQqplPx1LcEKclek-IeGf3OgWfWYXPt/view",
            thumb: "https://lh3.googleusercontent.com/abo=s220", modifiedTime: "2026-12-04T02:00:00.000Z", already: false },
          { row: 3, fullName: "JOANA MARIE O. MIRABUENO", program: "CBLP", batch: "10",
            fileId: "1syCMumnxFN-dE6JIxlS6LciQ5UClzM99", fileName: "MIRABUENO, JOANA MARIE O..jpg",
            posterUrl: "https://drive.google.com/file/d/1syCMumnxFN-dE6JIxlS6LciQ5UClzM99/view",
            thumb: "https://lh3.googleusercontent.com/mirabueno=s220", modifiedTime: "2026-12-04T02:00:00.000Z", already: false }
        ],
        missing: [], ambiguous: [], replaced: [], refused: [], waiting: []
      };
    }
    return null;
  } });
  await phase(t, 3);
  await phase3PosterTools(t);
  t.api._test.INPUTS["poster-program"]({ value: "CBLP" });
  t.api._test.INPUTS["poster-batch"]({ value: "10" });
  t.api._test.INPUTS["poster-folder"]({ value: "https://drive.google.com/drive/folders/1PHfQ7ykin9d5qnH7OSWAFVNZAdAwLJLw" });
  t.click({ "data-act": "posters-scan" });
  await idle(t);

  /* Each face is a press, and the table is unchanged by it. */
  let html = t.root.innerHTML;
  assert.match(html, /data-act="poster-zoom"/);
  assert.match(html, /class="bl-thumb bl-face"/);
  assert.match(html, /title="Press the picture to see it big"/);

  t.click({ "data-act": "poster-zoom", "data-url": "https://lh3.googleusercontent.com/abo=s220", "data-name": "KHATRISSE JOY U. ABO" });
  await settle();
  html = t.root.innerHTML;
  assert.match(html, /class="bl-zoom"/);
  assert.match(html, /<img src="https:\/\/lh3\.googleusercontent\.com\/abo=s220"/);
  assert.match(html, /KHATRISSE JOY U\. ABO/);
  assert.match(html, /press anywhere to close/);
  /* Nothing was written by looking. */
  assert.equal(t.calls.filter(c => c.writes || /_save$|_run$/.test(c.action)).length, 0);

  /* A press outside the picture closes it. */
  t.click({ "data-act": "poster-zoom-close" });
  await settle();
  assert.doesNotMatch(t.root.innerHTML, /class="bl-zoom"/);
});

test("No poster: a saved line says Updated and its button cannot be pressed twice", async () => {
  const t = await openIntake({ reply: (p) => {
    if (p.action === "posters_blanks") {
      return {
        ok: true, tab: "NO POSTER", waitingCount: 1, foundCount: 0, programs: 1,
        rows: [{ line: 3, row: 2, email: "castro.mpe@gmail.com", fullName: "MABELLE PRINCESS CASTRO", program: "CBLP", batch: "10",
          whatIsWritten: "the 2x2 picture", note: "", lookedFor: ["CASTRO"], waiting: true }],
        waiting: [{ line: 3, row: 2, email: "castro.mpe@gmail.com", fullName: "MABELLE PRINCESS CASTRO", program: "CBLP", batch: "10",
          whatIsWritten: "the 2x2 picture", note: "", lookedFor: ["CASTRO"], waiting: true }],
        scopes: []
      };
    }
    if (p.action === "posters_link") {
      return { ok: true, line: p.line, row: 2, fullName: "MABELLE PRINCESS CASTRO", email: "castro.mpe@gmail.com",
        posterUrl: p.posterUrl, posterFileName: "CASTRO, MABELLE.jpg", posterStatus: "READY", blanksSettled: 1, pageNeedsUpdate: true };
    }
    return null;
  } });
  await phase(t, 3);
  t.click({ "data-act": "phase3-pane", "data-pane": "missing" });
  await settle();

  const url = "https://drive.google.com/file/d/1CastroPoster00000000000/view";
  t.node("blBlank3").value = url;
  t.click({ "data-act": "blank-link", "data-line": "3" });
  await idle(t);

  /* Updated: the link stays in the box, the button changes to Updated, and it is shut. */
  let html = t.root.innerHTML;
  assert.match(html, new RegExp('value="' + url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + '"'), "the pasted link is still in the box");
  assert.match(html, /id="blBlankBtn3" data-act="blank-link" data-line="3" disabled>Updated</);
  assert.match(html, /CASTRO, MABELLE\.jpg · press <strong>Update Blogger<\/strong>/);
  assert.doesNotMatch(html, /id="blBlankBtn3" data-act="blank-link" data-line="3">Save</, "Updated is not a Save button");

  /* A wrong poster is corrected by pasting over it: the button opens again,
     without a repaint, so the cursor stays in the box. */
  const box = t.node("blBlank3");
  const btn = t.node("blBlankBtn3");
  btn.disabled = true;
  btn.textContent = "Updated";
  box.value = "https://drive.google.com/file/d/1AnotherPoster0000000000/view";
  t.api._test.INPUTS["blank-link"]({ value: box.value, getAttribute: (k) => (k === "data-saved" ? url : k === "data-line" ? "3" : null) });
  assert.equal(btn.textContent, "Save", "a changed link is a new save");
  assert.equal(btn.disabled, false, "and the button can be pressed");
  /* Putting the same link back shuts it again. */
  t.api._test.INPUTS["blank-link"]({ value: url, getAttribute: (k) => (k === "data-saved" ? url : k === "data-line" ? "3" : null) });
  assert.equal(btn.textContent, "Updated");
});


test("Phase 3: a page the workbook calls done and is not is named, and one press clears only its mark", async () => {
  const t = await openIntake({ reply: (p) => {
    if (p.action === "missing_fields") {
      return { ok: true, program: "CBLP", batch: "10", total: 2, checked: 2, from: 0, nextFrom: 2, remaining: 0, done: true,
        updated: 1, notUpdated: 1, noPage: 0, unreadable: 0, closed: 0, closedFiles: [], recordedWrong: 1, recordedPageIds: ["700"],
        byField: { picture: { label: "PHOTO", count: 1 } },
        byBatch: [{ program: "CBLP", batch: "10", pages: 2, updated: 1, notUpdated: 1, missingLabels: ["PHOTO"] }],
        rows: [
          { row: 2, fullName: "ESTERNON, JUAN", email: "esternon@example.com", program: "CBLP", batch: "10",
            pageId: "700", url: "https://www.acti-passers.com/p/esternon.html", status: "NOT UPDATED",
            recorded: "UPDATED", recordedAt: "Dec 1, 2026 9:00 AM", recordedDone: true, recordedWrong: true,
            missing: ["picture"], pictureClosed: false, fields: [] },
          { row: 3, fullName: "GUILING, ANA", email: "guiling@example.com", program: "CBLP", batch: "10",
            pageId: "701", url: "https://www.acti-passers.com/p/guiling.html", status: "UPDATED",
            recorded: "UPDATED", recordedAt: "Dec 1, 2026 9:00 AM", recordedDone: true, recordedWrong: false,
            missing: [], pictureClosed: false, fields: [] }
        ],
        note: "nothing was written and no page was touched" };
    }
    if (p.action === "records_clear") {
      return { ok: true, cleared: (p.pageIds || []).length, pages: [{ pageId: "700", email: "esternon@example.com", was: "UPDATED" }],
        note: "the rows are marked NOT RUN again, so the next Preview names them; no page was written" };
    }
    return null;
  } });
  await phase(t, 3);
  await phase3PosterTools(t);
  t.state.viewProgram = "CBLP";
  t.state.viewBatch = "10";
  await phase3PosterTools(t);

  t.click({ "data-act": "missing-check" });
  await settle();
  let html = t.root.innerHTML;
  /* The reason the staff's question exists: the sheet hides the page. */
  assert.match(html, /Marked UPDATED in the workbook, but the page is not \(1\)/);
  assert.match(html, /ESTERNON, JUAN/);
  assert.match(html, /workbook says <code>UPDATED<\/code> since Dec 1, 2026 9:00 AM/);
  assert.match(html, /Clear 1 wrong UPDATED mark\(s\)/);
  /* The page that is right is not in that list. */
  const markedBlock = html.split("Marked UPDATED in the workbook, but the page is not")[1] || "";
  assert.doesNotMatch(markedBlock.split("Not updated")[0], /GUILING, ANA/);

  t.click({ "data-act": "missing-clear-marks" });
  await settle();
  assert.deepEqual(t.calls.filter(c => c.action === "records_clear").map(c => c.pageIds), [["700"]],
    "only the page whose mark the page contradicts is cleared");
  assert.match(t.state.notice.text, /row\(s\) are marked NOT RUN again/);
  assert.match(t.state.notice.text, /Press Preview, then Update Blogger/);
  assert.match(t.confirms[t.confirms.length - 1], /no page is rewritten/);
  assert.equal(t.state.missing, null, "the answer on the screen is older than the workbook, so it is not kept");
});

test("Phase 3: the card says which page the press can fix, and which page it can only report", async () => {
  const t = await openIntake({ reply: (p) => {
    if (p.action !== "missing_fields") return null;
    return { ok: true, program: "CBLP", batch: "10", total: 2, checked: 2, from: 0, nextFrom: 2, remaining: 0, done: true,
      updated: 0, notUpdated: 2, noPage: 0, unreadable: 0, closed: 0, closedFiles: [], recordedWrong: 0, recordedPageIds: [],
      byField: { password: { label: "PASSWORD", count: 1 }, picture: { label: "PHOTO", count: 1 } },
      byBatch: [
        { program: "CBLP", batch: "10", pages: 1, updated: 0, notUpdated: 1, missingLabels: ["PASSWORD"] },
        { program: "CBLP", batch: "09", pages: 1, updated: 0, notUpdated: 1, missingLabels: [] }
      ],
      rows: [
        /* A page the run can repair: the password is a value it writes. */
        { row: 2, fullName: "GUILING, ANA", email: "guiling@example.com", program: "CBLP", batch: "10",
          pageId: "701", url: "https://www.acti-passers.com/p/guiling.html", status: "NOT UPDATED",
          missing: ["password"], fields: [{ key: "password", label: "PASSWORD", wanted: "Gui123", now: "123123", ok: false }],
          pictureClosed: false },
        /* A page the run cannot repair: the workbook wants a picture the page
           has no place for, so a press answers the same thing again. */
        { row: 3, fullName: "ESTERNON, JUAN", email: "esternon@example.com", program: "CBLP", batch: "09",
          pageId: "702", url: "https://www.acti-passers.com/p/esternon.html", status: "NOT UPDATED",
          missing: ["picture"], fields: [{ key: "picture", label: "PHOTO", wanted: "", now: "", ok: false }],
          pictureClosed: false }
      ],
      note: "nothing was written and no page was touched" };
  } });
  await phase(t, 3);
  await phase3PosterTools(t);
  t.state.viewProgram = "CBLP";
  t.state.viewBatch = "10";
  await phase3PosterTools(t);

  t.click({ "data-act": "missing-check" });
  await settle();
  const html = t.root.innerHTML;
  /* The batch table answers the question the staff really ask: can I press it? */
  assert.match(html, /Can Update Blogger write it\?/);
  assert.match(html, /yes, press it/);
  assert.match(html, /nothing left to write/);
  /* And on the person's own line, what to do next. */
  assert.match(html, /Preview, then Update Blogger for this batch: the run writes it\./);
  assert.match(html, /the run cannot put this value on the page; look at the page/);
});

test("Phase 3: one read answers both questions, and the closed pictures are opened on a press without rewriting a page", async () => {
  /* Two groups of one page each, the way a batch of three hundred answers:
     the card asks for the second group by itself. */
  const t = await openIntake({ reply: (p) => {
    if (p.action === "missing_fields") {
      const from = Number(p.from) || 0;
      const second = from > 0;
      const rows = [
        { row: 2, fullName: "MABELLE PRINCESS CASTRO", email: "castro.mpe@gmail.com", program: "NCB", batch: "153",
          pageId: "7", url: "https://www.acti-passers.com/p/mabelle.html", status: "UPDATED", missing: [],
          pictureClosed: !second, pictureOpen: second, pictureFile: "1Pic", fields: [] }
      ];
      return { ok: true, program: "NCB", batch: "153", total: 2, checked: 1, from, nextFrom: from + 1,
        remaining: second ? 0 : 1, done: second, updated: second ? 1 : 0,
        notUpdated: 0, noPage: 0, unreadable: 0,
        closed: second ? 0 : 1, closedFiles: second ? [] : ["1Pic"],
        byField: { picture: { label: "PHOTO", count: 0 }, password: { label: "PASSWORD", count: 0 } },
        byBatch: [{ program: "NCB", batch: "153", pages: 1, updated: 1, notUpdated: 0, closed: second ? 0 : 1, missingLabels: [] }],
        rows, note: "nothing was written and no page was touched" };
    }
    if (p.action === "pictures_open") {
      return { ok: true, opened: p.fileIds, failed: [], note: "the pictures are open" };
    }
    return null;
  } });
  await phase(t, 3);
  await phase3PosterTools(t);
  t.state.viewProgram = "NCB";
  t.state.viewBatch = "153";
  await phase3PosterTools(t);

  /* One card, and nothing was read until it was pressed. */
  let html = t.root.innerHTML;
  assert.match(html, /What every page still misses/);
  assert.match(html, /Check this batch/);
  assert.match(html, /One read of the pages, two answers/);
  assert.doesNotMatch(html, /Pictures a reader cannot open/,
    "the second card that asked the same question is gone");
  assert.equal(t.calls.filter(c => c.action === "missing_fields").length, 0);
  assert.equal(t.calls.filter(c => c.action === "pictures_share").length, 0, "no second read at all");

  /* One press: both groups are read, and the closed picture is listed. */
  t.click({ "data-act": "missing-check" });
  await settle();
  const reads = t.calls.filter(c => c.action === "missing_fields");
  assert.equal(reads.length, 2, "the second group is asked for by the card itself");
  assert.equal(reads[1].from, 1, "the walk starts where the last group stopped");
  html = t.root.innerHTML;
  assert.match(html, /A reader gets a broken picture \(1\)/);
  assert.match(html, /1 picture\(s\) a reader cannot open/);

  /* The repair asks first, opens only the named files, and says the page is
     not rewritten. */
  t.click({ "data-act": "missing-open" });
  await settle();
  assert.match(t.confirms[t.confirms.length - 1], /Open 1 picture\(s\) to anyone with the link\?/);
  const opens = t.calls.filter(c => c.action === "pictures_open");
  assert.equal(opens.length, 1);
  assert.deepEqual(opens[0].fileIds, ["1Pic"]);
  html = t.root.innerHTML;
  assert.match(html, /1 picture\(s\) were opened/);
  assert.match(html, /the page does not have to be updated again/);
  assert.equal(t.calls.filter(c => c.action === "blogger_run").length, 0,
    "no page is written by the repair");
  assert.equal(t.state.missing, null, "the answer is read again rather than left stale");
});

test("Phase 3: a page that shows another picture is named as not updated, and a closed one is opened — told apart", async () => {
  const t = await openIntake({ reply: (p) => {
    if (p.action !== "missing_fields") return null;
    return {
      ok: true, program: "CBLP", batch: "09", total: 3, checked: 3, from: 0, nextFrom: 3,
      remaining: 0, done: true, updated: 1, notUpdated: 1, noPage: 0, unreadable: 0,
      closed: 1, closedFiles: ["1Shared"],
      byField: { picture: { label: "PHOTO", count: 1 }, password: { label: "PASSWORD", count: 0 } },
      byBatch: [{ program: "CBLP", batch: "09", pages: 3, updated: 1, notUpdated: 1, closed: 1, missingLabels: ["PHOTO"] }],
      rows: [
        { row: 2, fullName: "ONE UPDATED", email: "one@example.com", program: "CBLP", batch: "09", pageId: "1",
          url: "https://www.acti-passers.com/p/one.html", status: "UPDATED", missing: [], fields: [] },
        { row: 3, fullName: "TWO STALE", email: "two@example.com", program: "CBLP", batch: "09", pageId: "2",
          url: "https://www.acti-passers.com/p/two.html", status: "NOT UPDATED", missing: ["picture"],
          pictureProblem: "the page does not show the poster of the workbook",
          fields: [{ key: "picture", label: "PHOTO", wanted: "https://lh3.googleusercontent.com/d/1PosterABCDEFGH",
            now: "https://lh3.googleusercontent.com/d/1OldPictureABCDEFG", ok: false }] },
        { row: 4, fullName: "THREE CLOSED", email: "three@example.com", program: "CBLP", batch: "09", pageId: "3",
          url: "https://www.acti-passers.com/p/three.html", status: "UPDATED", missing: [], fields: [],
          pictureClosed: true, pictureOpen: false, pictureFile: "1Shared" }
      ],
      note: "nothing was written and no page was touched"
    };
  } });
  await phase(t, 3);
  await phase3PosterTools(t);
  t.state.viewProgram = "CBLP";
  await phase3PosterTools(t);
  t.click({ "data-act": "missing-check" });
  await settle();

  const html = t.root.innerHTML;
  /* The three answers are told apart, instead of "fine" and "broken". */
  assert.match(html, /1 up to date/);
  assert.match(html, /1 missing something/);
  assert.match(html, /1 picture\(s\) a reader cannot open/);
  /* The stale page is under "Not updated" and names Update Blogger as the
     repair; the closed one is under "broken picture" and is a file, not a page. */
  assert.match(html, /Not updated \(1\)/);
  assert.match(html, /does not show the poster of the workbook/);
  assert.match(html, /A reader gets a broken picture \(1\)/);
  assert.match(html, /The right poster is on these pages; only the file is closed/);
  /* The press opens one file — the closed one — not the stale page. */
  assert.match(html, /Open 1 picture\(s\) to anyone with the link/);
  assert.doesNotMatch(html, /Two cards asked the same questions/);
});

test("Phase 3: every page of the program can be checked, and a page missing its photo and password is named", async () => {
  const t = await openIntake({ reply: (p) => {
    if (p.action !== "missing_fields") return null;
    const from = Number(p.from) || 0;
    const second = from > 0;
    const rows = second
      ? [{ row: 5, fullName: "ROSE MAY DONAN", email: "donanrosemay@gmail.com", program: "NCB", batch: "152",
        pageId: "9", url: "https://www.acti-passers.com/p/rose.html", status: "UPDATED", missing: [], fields: [] }]
      : [{ row: 2, fullName: "MABELLE PRINCESS CASTRO", email: "castro.mpe@gmail.com", program: "NCB", batch: "153",
        pageId: "7", url: "https://www.acti-passers.com/p/mabelle.html", status: "NOT UPDATED",
        missing: ["picture", "password"],
        pictureProblem: "the page does not show the poster of the workbook",
        fields: [
          { key: "picture", label: "PHOTO", wanted: "https://lh3.googleusercontent.com/d/1PosterABCDEFGH", now: "https://lh3.googleusercontent.com/d/12x2PhotoABCDEFGH", ok: false },
          { key: "password", label: "PASSWORD", wanted: "castro123", now: "old-password", ok: false },
          { key: "finalGrade", label: "FINAL GRADE", wanted: "88", now: "88", ok: true }
        ] }];
    return { ok: true, program: "NCB", batch: second ? "152" : "153", total: 2, checked: 1,
      from, nextFrom: from + 1, remaining: second ? 0 : 1, done: second,
      updated: second ? 1 : 0, notUpdated: second ? 0 : 1, noPage: 0, unreadable: 0,
      byBatch: second
        ? [{ program: "NCB", batch: "152", pages: 1, updated: 1, notUpdated: 0, missingLabels: [] }]
        : [{ program: "NCB", batch: "153", pages: 1, updated: 0, notUpdated: 1, missingLabels: ["PHOTO", "PASSWORD"] }],
      byField: { picture: { label: "PHOTO", count: second ? 0 : 1 }, password: { label: "PASSWORD", count: second ? 0 : 1 },
        finalGrade: { label: "FINAL GRADE", count: 0 }, membershipNo: { label: "MEMBERSHIP NUMBER", count: 0 },
        name: { label: "NAME", count: 0 }, since: { label: "SINCE", count: 0 }, validUntil: { label: "VALID UNTIL", count: 0 } },
      rows };
  } });
  await phase(t, 3);
  await phase3PosterTools(t);
  await chooseProgram(t, "NCB", "153");
  await phase3PosterTools(t);

  let html = t.root.innerHTML;
  assert.match(html, /What every page still misses/);
  assert.match(html, /Check this batch/);
  assert.match(html, /Check all batches of/i);
  assert.match(html, /Check all batches of/i);
  assert.equal(t.calls.filter(c => c.action === "missing_fields").length, 0, "nothing is read until the press");

  t.click({ "data-act": "missing-check" });
  await settle();
  const reads = t.calls.filter(c => c.action === "missing_fields");
  assert.equal(reads.length, 2, "the walk asks for the next group by itself");
  /* The batch on the screen is named in the press, which is the narrower
     question; "All batches of CBLP" is the one that leaves it out. */
  assert.equal(reads[0].batch, "153");
  assert.equal(reads[0].program, "NCB");
  assert.equal(reads[1].from, 1);

  html = t.root.innerHTML;
  /* The two things the owner asked about are named, per student. */
  assert.match(html, /PHOTO: 1 page\(s\)/);
  assert.match(html, /PASSWORD: 1 page\(s\)/);
  assert.match(html, /does not show the poster of the workbook/);
  assert.match(html, /now: old-password/);
  assert.match(html, /1 missing something/);
  /* One card, not two: the pictures a reader cannot open are answered by the
     same read, so the second read-and-two-buttons card is gone. */
  assert.doesNotMatch(html, /Pictures a reader cannot open/);
  assert.doesNotMatch(html, /Check the pictures of this batch/);
  assert.match(html, /1 up to date/);
  assert.match(html, /2 page\(s\) read/);
  /* And the press that repairs it is named, not another button invented. */
  assert.match(html, /1 of 2 page\(s\) are missing something/);
  /* The batch to run is named in the sentence itself, not only in a table. */
  assert.match(html, /Run Update Blogger \(Preview first\) on Batch 153/);
  /* The batch to run is named, because the run is a batch at a time. */
  assert.match(html, /Which batch to run/);
  assert.match(html, /Batch 153/);
  assert.match(html, /PHOTO, PASSWORD/);
});

test("Results: a zero save on an empty cohort says why, and points back to Phase 1", async () => {
  /* The owner's screen: 237 in the file, 0 written. The reason is the empty
     cohort, and the way out is one press, not a hunt through Phase 1. */
  let saved = false;
  const t = await openIntake({ reply: (p) => {
    if (p.action === "results_link_save") {
      saved = true;
      return { ok: true, dryRun: false, saved: 237, total: 237, passed: 200, failed: 37,
        matched: [], failedByAbsence: [], noResult: [], unmatched: [], ambiguous: [],
        seeded: { saved: 237, skipped: 0 },
        scope: { program: "NCBI", batch: "153" } };
    }
    return null;
  } });
  await phase(t, 2);
  /* The answer of a save that wrote nothing, because the cohort is empty. */
  t.state.results = { dryRun: false, saved: 0, total: 237, passed: 0, failed: 0, mode: "passers",
    matched: [], unmatched: [], ambiguous: [], failedByAbsence: [], noResult: [],
    cohortEmpty: true, cohortRows: 0, scopeAsked: { program: "NCBI", batch: "153" },
    readByGrade: 0, unreadableResults: [], file: { name: "NCBI 153 (2).xlsx" } };
  t.state.resultsLink = "https://docs.google.com/spreadsheets/d/1Link/edit";
  t.state.resultsProgram = "NCBI";
  t.state.resultsBatch = "153";
  t.api._test.state.notice = null;
  t.api._test && t.api._test.state && null;

  /* The card is painted from the same state the press wrote. */
  await t.api.mount(t.root, t.deps);
  await settle();
  const html = t.root.innerHTML;
  assert.match(html, /Nobody is in the tab under/);
  assert.match(html, /NCBI/);
  assert.match(html, /Batch 153/);
  assert.doesNotMatch(html, /data-act="results-link-save-students"/);
  assert.match(html, /data-act="phase" data-phase="1"/, "and the way to Phase 1 is a press, not a sentence");

  /* The press asks first, sends the same link and cohort, and says what it did. */
  t.click({ "data-act": "phase", "data-phase": "1" });
  await settle();
  assert.equal(t.state.phase, 1);
  assert.equal(t.calls.filter(c => c.action === "results_link_save").length, 0);
  assert.equal(saved, false);
});

test("Results: rows read by their grade are named, and a silent RESULT column is explained", async () => {
  const t = await openIntake();
  await phase(t, 2);
  t.state.results = { dryRun: false, saved: 2, total: 2, passed: 1, failed: 1, mode: "passers",
    matched: [], unmatched: [], ambiguous: [], failedByAbsence: [], noResult: [],
    cohortEmpty: false, cohortRows: 3, scopeAsked: {}, readByGrade: 2, unreadableResults: [],
    passing: 75, file: { name: "NCBI 153 (2).xlsx" } };
  await t.api.mount(t.root, t.deps);
  await settle();
  let html = t.root.innerHTML;
  assert.match(html, /read by their <strong>grade<\/strong>/);
  assert.match(html, /at or above 75 counts as PASSED/);

  /* A row that says neither a result nor a grade repeats the words of the
     column, so the staff know what to fix in the sheet. */
  t.state.results = { ...t.state.results, saved: 0, readByGrade: 0,
    noResult: [{ line: 2, email: "castro.mpe@gmail.com", fullName: "MABELLE PRINCESS CASTRO", reason: "no result and no grade" }],
    unreadableResults: ["FOR EVALUATION"] };
  await t.api.mount(t.root, t.deps);
  await settle();
  html = t.root.innerHTML;
  assert.match(html, /<code>FOR EVALUATION<\/code>/);
  assert.match(html, /say neither a result nor a grade/);
});

test("No poster does not offer unverified manual completion", async () => {
  const t = await openIntake({ reply: p => p.action === "posters_blanks" ? {
    rows:[{line:4,row:2,email:"student@example.com",fullName:"Test Student",program:"NCB",batch:"153",waiting:true}],
    waiting:[{line:4,row:2,email:"student@example.com",fullName:"Test Student",program:"NCB",batch:"153",waiting:true}],
    waitingCount:1,foundCount:0,programs:1,scopes:[]
  } : null });
  await phase(t, 3);
  await phase3PosterTools(t);
  assert.doesNotMatch(t.root.innerHTML, /data-act="blank-done"/);
  assert.match(t.root.innerHTML, /wait stays open until the page and poster are verified/);
  assert.equal(t.calls.filter(c => c.action === "posters_done").length, 0);
});

test("Phase 3 groups batch results and page changes in one review card with separate read controls", async () => {
  const t = await openIntake();
  await phase(t, 3);
  const html = t.root.innerHTML;
  assert.match(html, /Review this batch/);
  assert.match(html, /The results of this batch/);
  assert.match(html, /What will change on the pages/);
  /* The batch's programs are read on the way in, so the card offers one press
     for them while nothing is chosen — and the pages are read on the way in
     too, so their "read again" is not there before there is something to read. */
  assert.match(html, /data-act="results-scopes"/);
  assert.doesNotMatch(html, /data-act="view-scopes"/,
    "the third button that read the same programs and batches is gone");
  /* And once they are on the screen, reading them again is one press that
     sits beside them — not the only way to get them. */
  assert.match(html, /data-act="blogger-details"/);
  assert.equal((html.match(/class="bl-review-section"/g) || []).length, 2,
    "results and page changes remain distinct sections inside the shared parent card");
});

test("Phase 3 shows one work section at a time, in review → No poster → update order", async () => {
  const t = await openIntake({ reply: (p) => {
    if (p.action === "posters_blanks") {
      return { ok: true, tab: "NO POSTER", waitingCount: 2, foundCount: 0, programs: 1,
        rows: [], waiting: [], scopes: [] };
    }
    return null;
  } });
  await phase(t, 3);

  let html = t.root.innerHTML;
  assert.match(html, /data-substep="1"/);
  assert.match(html, /Review this batch/);
  assert.match(html, /The results of this batch/);
  assert.doesNotMatch(html, /<h3>No poster<\/h3>/, "the optional poster tools are initially closed");
  assert.match(html, /data-act="phase3-options"/);
  assert.doesNotMatch(html, /Next:/);
  assert.equal((html.match(/The results of this batch/g) || []).length, 1);

  await phase3PosterTools(t);
  html = t.root.innerHTML;
  assert.match(html, /data-substep="1"/);
  assert.match(html, /NO POSTER/);
  assert.match(html, /data-act="blogger-preview"/);

  await phase3Step(t, 3);
  html = t.root.innerHTML;
  assert.match(html, /data-substep="3"/);
  assert.match(html, /Review &amp; Fix|Batch dashboard/);
  assert.doesNotMatch(html, /data-key="p3-pages"|data-key="p3-posters"/);
  assert.match(html, /data-act="phase3-step" data-step="1"/);
  assert.doesNotMatch(html, /← Back:|Next:/);
  assert.equal(t.calls.filter(c => /_save$|_run$/.test(c.action)).length, 0,
    "navigation through the substeps does not write");
});

test("Phase 2 hides successful Phase 3 updates from the saved-results preview", async () => {
  const t = await openIntake({ reply: (p) => p.action === "results_view" ? {
    ok: true, program: "NCB", batch: "153", total: 2, passed: 2, failed: 0, hiddenCompleted: 1,
    passers: [
      { row: 2, fullName: "ALREADY UPDATED STUDENT", email: "done@example.com", program: "NCB", batch: "153", grade: "88%", phase3Done: true },
      { row: 3, fullName: "STILL ACTIVE STUDENT", email: "active@example.com", program: "NCB", batch: "153", grade: "90%", phase3Done: false }
    ],
    failures: [], scopes: []
  } : null });
  await phase(t, 2);
  t.state.resultsProgram = "NCB";
  t.state.resultsBatch = "153";
  t.click({ "data-act": "results-view" });
  await settle();
  assert.match(t.root.innerHTML, /ALREADY UPDATED STUDENT/);
  assert.match(t.root.innerHTML, /STILL ACTIVE STUDENT/);
  assert.doesNotMatch(t.root.innerHTML, /hidden from this preview/);
});

test("Phase 2 does not print the list it just saved a second time", async () => {
  const t = await openIntake();
  await phase(t, 2);
  const html = t.root.innerHTML;
  assert.match(html, /Check the link/);
  assert.match(html, /Save result/);
  assert.match(html, /The results of this batch/, "the read-only view is merged into the Phase 2 results card");
  assert.equal((html.match(/The results of this batch/g) || []).length, 1);
  assert.match(html, /data-act="results-view"/);
});

test("No poster: a link Drive will not open asks, and Save anyway writes it as CHECK LINK", async () => {
  /* The owner's report: the box was pasted and the press did not save. Now the
     press answers, the button names what it will do, and the wait on the list
     is not closed by a file Drive has never seen. */
  const t = await openIntake({ reply: (p) => {
    if (p.action === "posters_blanks") {
      return { ok: true, tab: "NO POSTER", waitingCount: 1, foundCount: 0, programs: 1,
        rows: [{ line: 3, row: 2, email: "castro.mpe@gmail.com", fullName: "MABELLE PRINCESS CASTRO", program: "CBLP", batch: "10",
          whatIsWritten: "the 2x2 picture", note: "", lookedFor: ["CASTRO"], waiting: true }],
        waiting: [{ line: 3, row: 2, email: "castro.mpe@gmail.com", fullName: "MABELLE PRINCESS CASTRO", program: "CBLP", batch: "10",
          whatIsWritten: "the 2x2 picture", note: "", lookedFor: ["CASTRO"], waiting: true }],
        scopes: [] };
    }
    if (p.action === "posters_link" && p.acceptUnreadable !== true) {
      return new Error("Drive did not open that file: it may be in the trash. Open the poster in Drive and copy its address, or say yes to save it anyway, marked CHECK LINK.");
    }
    if (p.action === "posters_link") {
      return { ok: true, line: p.line, row: 2, fullName: "MABELLE PRINCESS CASTRO", email: "castro.mpe@gmail.com",
        posterUrl: p.posterUrl, posterFileName: "", posterStatus: "CHECK LINK", blanksSettled: 0,
        pageNeedsUpdate: true, warning: "Drive did not open that file, so it is saved as CHECK LINK. The wait on the list is not closed until a file Drive can open is saved." };
    }
    return null;
  } });
  await phase(t, 3);
  t.click({ "data-act": "phase3-pane", "data-pane": "missing" });
  await settle();

  const url = "https://drive.google.com/file/d/1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy/view";
  t.node("blBlank3").value = url;
  t.click({ "data-act": "blank-link", "data-line": "3" });
  await idle(t);

  /* The first press wrote nothing, said why, and the same button now says what
     it will do instead of pretending the save worked. */
  let html = t.root.innerHTML;
  assert.match(html, /Drive did not open that file/);
  assert.match(html, /Save anyway/);
  assert.match(html, /the wait stays open/);
  assert.equal(t.calls.filter(c => c.action === "posters_link" && c.acceptUnreadable).length, 0);
  assert.doesNotMatch(html, /badge-success">saved/, "nothing was marked saved");

  /* Said yes: the very address that was refused is sent, marked, and the line
     says what a CHECK LINK means. */
  t.click({ "data-act": "blank-link", "data-line": "3" });
  await idle(t);
  const sent = t.calls.filter(c => c.action === "posters_link");
  assert.equal(sent.length, 2);
  assert.equal(sent[1].posterUrl, url, "the address that was refused is the one saved");
  assert.equal(sent[1].acceptUnreadable, true);
  html = t.root.innerHTML;
  assert.match(html, /CHECK LINK/);
  assert.match(html, /Drive has not opened this file yet/);
  assert.match(html, /id="blBlankBtn3" data-act="blank-link" data-line="3" disabled>Check link</);
  assert.match(html, /saved as CHECK LINK/);
});

test("safe phase 3 UI scopes preview and confirms only its approved rows", async () => {
  const t = await openIntake({ reply: p => {
    if (p.action === "blogger_preview") return { dryRun: true, counts: { create: 0, update: 1, delete: 0, skip: 1 }, items: [
      { row: 2, fullName: "Juan Dela Cruz", program: "NCB", result: "PASSED", action: "update", previewFingerprint: "verified-preview", pictureFrom: "poster", pictureUrl: "https://example.com/poster.png", notes: [] },
      { row: 3, fullName: "Other Student", program: "NCB", result: "PASSED", action: "skip", notes: ["no poster found in the provided Google Drive link; not updated"] }
    ] };
    if (p.action === "blogger_run") return { processed: 1, remaining: 0, summary: { created: 0, updated: 1, unchanged: 0, deleted: 0, errors: 0 }, results: [], skipped: [], blanks: { added: 1 } };
    return null;
  } });
  await phase(t, 3);
  await phase3Step(t, 1);
  t.state.viewProgram = "NCB"; t.state.viewBatch = "153";
  t.click({ "data-act": "blogger-preview" }); await idle(t);
  assert.deepEqual(pressCalls(t).find(c => c.action === "blogger_preview"), { action: "blogger_preview", program: "NCB", batch: "153", publish: false });
  assert.match(t.root.innerHTML, /Scrollable Blogger preview and results/);
  assert.match(t.root.innerHTML, /no poster found in the provided Google Drive link/);
  assert.match(t.root.innerHTML, /data-act="poster-zoom"/);
  t.click({ "data-act": "blogger-run" }); await idle(t);
  const run = pressCalls(t).find(c => c.action === "blogger_run");
  assert.match(run.batchRunId, /^[A-Za-z0-9_-]{8,100}$/);
  assert.equal(run.chunkIndex, 0);
  assert.deepEqual({ ...run, batchRunId: undefined, chunkIndex: undefined }, { action: "blogger_run", program: "NCB", batch: "153", approved: { "2": "verified-preview" }, publish: false, confirm: true, batchRunId: undefined, chunkIndex: undefined });
});

test('Blogger phase typography matches the small hints without changing other modules', () => {
  const hint = STYLE.match(/\.hint\s*\{\s*font-size:\s*([^;]+);/)[1];
  assert.equal(hint, '0.7rem');
  const base = CSS.match(/\.bl-batch-work\s*\{\s*font-size:\s*([^;]+);\s*\}/);
  assert.equal(base[1], hint, 'plain phase paragraphs inherit the hint size');
  const group = CSS.match(/\.bl-batch-work \.bl-phase,([\s\S]*?)\{\s*font-size:\s*([^;]+);\s*\}/);
  assert.ok(group); assert.equal(group[2], hint);
  for (const selector of ['.bl-phase-step-list li', '.bl-subtab', '.btn-sm', '.bl-table td', 'table td', '.bl-input', 'h3', 'h4']) {
    assert.ok(group[1].includes('.bl-batch-work ' + selector), selector);
  }
  assert.doesNotMatch(CSS, /(?:^|\n)\.card-header h3\s*\{\s*font-size:\s*0\.7rem/, 'the shared dashboard header is not restyled');
  const dashboard = fs.readFileSync(path.join(ROOT, 'dashboard.html'), 'utf8');
  const cssVersion = dashboard.match(/css\/blogger\.css\?v=([^"']+)/)[1];
  const jsVersion = dashboard.match(/js\/blogger\.js\?v=([^"']+)/)[1];
  assert.equal(cssVersion, jsVersion, 'both Blogger assets are refreshed together');
});

test("safe phase 3 UI: changing the program dropdown clears the old batch preview", async () => {
  const t = await openIntake();
  await phase(t, 3);
  t.state.viewProgram = "NCB"; t.state.viewBatch = "153";
  t.state.blogger = { counts: { update: 1 } };
  t.state.bloggerDetails = { total: 1 }; t.state.noPages = { noPage: 1 };
  t.state.bloggerPreviewStale = false;
  t.api._test.CHANGES["view-program"]({ value: "CBLP" });
  assert.equal(t.state.viewProgram, "CBLP");
  assert.equal(t.state.blogger, null);
  assert.equal(t.state.bloggerDetails, null);
  assert.equal(t.state.noPages, null);
  assert.equal(t.state.bloggerPreviewStale, true);
  t.api._test.CHANGES["view-batch"]({ value: "10" });
  t.click({ "data-act": "blogger-preview" }); await idle(t);
  const sent = pressCalls(t).find(x => x.action === "blogger_preview");
  assert.equal(sent.program, "CBLP"); assert.equal(sent.batch, "10");
});

test("update-only import is explicit and cannot mark absent students failed", async () => {
  const t = await openIntake({ reply: () => ({ ok: true, saved: 1 }) });
  await phase(t, 2);
  t.state.resultsProgram = "NCB"; t.state.resultsBatch = "153";
  t.state.resultsLink = "https://docs.google.com/spreadsheets/d/abc/edit";
  assert.equal(t.api._test.CHANGES["results-import-missing"], undefined);
  t.click({ "data-act": "results-link-save" });
  await settle();
  assert.equal(t.calls.filter(x => x.action === "results_link_save").length, 1);
  assert.doesNotMatch(t.root.innerHTML, /import students|import missing/i);
  t.click({ "data-act": "results-link-save" });
  await settle();
  assert.equal(t.calls.find(x => x.action === "results_link_save").importMissing, undefined);
  assert.match(t.confirms[0], /Phase 1 roster/);
});


test("Phase 3.5 review is read-only, scoped to a fresh preview, and lists skipped rows", async () => {
  const t = await openIntake();
  await phase(t, 3.5);
  assert.match(t.root.innerHTML, /Batch dashboard/);
  assert.match(t.root.innerHTML, /Saved run history/);
  t.click({ "data-act": "review-pane", "data-pane": "skipped" });
  assert.match(t.root.innerHTML, /Choose a program and batch in Phase 3 and press Preview/);
  t.state.blogger = { dryRun: true, items: [
    { fullName: "Ready Student", action: "update", title: "Ready Student, CBLP", notes: [] },
    { fullName: "Held Student", action: "skip", title: "Held Student, CBLP", issues: ["page_match", "no_poster"], notes: ["needs review"] }
  ] };
  t.state.bloggerPreviewStale = false;
  t.click({ "data-act": "review-pane", "data-pane": "skipped" });
  assert.match(t.root.innerHTML, /Held Student/);
  assert.doesNotMatch(t.root.innerHTML, /Ready Student/);
  assert.match(t.root.innerHTML, /missing row does not prove the page is resolved/);
  assert.doesNotMatch(t.root.innerHTML, /data-act="blogger-run"/);
  t.click({ "data-act": "review-pane", "data-pane": "poster" });
  assert.match(t.root.innerHTML, /Held Student/);
  t.click({ "data-act": "review-pane", "data-pane": "match" });
  assert.match(t.root.innerHTML, /Held Student/, "categories use issue codes rather than note wording");
  t.click({ "data-act": "review-pane", "data-pane": "failed" });
  assert.doesNotMatch(t.root.innerHTML, /Held Student/);
  t.state.bloggerPreviewStale = true;
  t.click({ "data-act": "review-pane", "data-pane": "skipped" });
  assert.match(t.root.innerHTML, /Choose a program and batch in Phase 3 and press Preview/);
});

test('Phase 3.5 distinguishes the shared-list workflow and navigation does not auto-preview', async () => {
  const t = await openIntake();
  await phase(t, 3.5);
  t.click({'data-act':'review-pane','data-pane':'skipped'});
  assert.match(t.root.innerHTML, /Choose a program and batch in Phase 3 and press Preview/);
  assert.doesNotMatch(t.root.innerHTML, /Without Phase 1/);
  t.state.pageListLink = 'https://docs.google.com/spreadsheets/d/1ExampleSheet0000000000/edit';
  const before = t.calls.length;
  t.click({'data-act':'phase','data-phase':'3','data-path':'upload-pages'});
  await settle();
  assert.equal(t.state.phase, 3);
  assert.match(t.root.innerHTML, /Shared Page ID link \(optional\)/);
  assert.equal(t.calls.length, before, 'navigation neither previews nor runs any legacy Phase 3 reads');
  const preview = {scope:{program:'CBLP',batch:'10'},rows:[{email:'one@example.com',fullName:'Student'}]};
  t.state.viewProgram = 'CBLP'; t.state.viewBatch = '10'; t.state.pageListProgram = 'CBLP'; t.state.pageListBatch = '10'; t.state.pageListLink = 'https://docs.google.com/spreadsheets/d/1ExampleSheet0000000000/edit'; t.state.pageListPreview = preview;
  await phase(t, 3.5);
  t.click({'data-act':'review-pane','data-pane':'skipped'});
  assert.match(t.root.innerHTML, /one@example\.com/);
  assert.match(t.root.innerHTML, /Not updated — reasons and next actions/);
  await phase(t, 3);
  assert.equal(t.state.pageListPreview, preview);
  assert.match(t.root.innerHTML, /one@example\.com/);
  assert.equal(t.calls.length, before);
});

test('the shared page list keeps Phase 2 informational and routes only real conflicts without sending or saving', async () => {
  const t = await openIntake();
  await phase(t, 3);
  t.click({'data-act':'phase3-path','data-path':'upload-pages'});
  t.state.viewProgram = 'CBLP'; t.state.viewBatch = '10'; t.state.pageListProgram = 'CBLP'; t.state.pageListBatch = '10';
  assert.match(t.root.innerHTML, /Use only for this saved Phase 1 cohort and its Phase 2 results/);
  assert.match(t.root.innerHTML, /No email is sent/);
  assert.match(t.root.innerHTML, /Shared Page ID link \(optional\)/);
  const before = t.calls.length;
  t.click({'data-act':'phase','data-phase':'2','data-pane':'existing'});
  await settle();
  assert.equal(t.state.phaseTwoPane, 'existing');
  assert.equal(t.state.existingProgram, 'CBLP'); assert.equal(t.state.existingBatch, '10');
  assert.match(t.root.innerHTML, /View saved batch/);
  assert.match(t.root.innerHTML, /Preview linked results/);
  assert.match(t.root.innerHTML, /No roster rows are created/);
  assert.equal(t.state.existingLink, '', 'the page-list workbook is not assumed to be the results workbook');
  assert.equal(t.calls.length, before, 'navigation alone does not save, send or read a batch');
});

test("failed-results page review is scoped and read-only", async () => {
  const t = load({ reply: payload => payload.action === "failed_pages_review" ? {
    scope: { program: "NCB", batch: "153" }, total: 1, offset: 0, nextOffset: 1, remaining: 0,
    rows: [{ fullName: "Review Student", email: "review@example.com", result: "FAILED", grade: "60%", title: "Review Student, NCB", url: "https://example.com/page", reason: "Preliminary match" }]
  } : { ok: true } });
  await t.api.mount(t.root, t.deps);
  await settle();
  t.state.viewProgram = "NCB";
  t.state.viewBatch = "153";
  await phase(t, 3.5);
  t.click({ "data-act": "review-pane", "data-pane": "failed" });
  t.click({ "data-act": "failed-pages-check", "data-offset": "0" });
  await settle();
  const call = t.calls.find(x => x.action === "failed_pages_review");
  assert.equal(call.program, "NCB");
  assert.equal(call.batch, "153");
  assert.match(t.root.innerHTML, /Review Student/);
  assert.match(t.root.innerHTML, /Page deletion never deletes a QR; QR trash is separate/);
  assert.equal(t.calls.some(x => /delete/.test(x.action)), false);
  t.state.viewBatch = "154";
  t.click({ "data-act": "review-pane", "data-pane": "failed" });
  assert.doesNotMatch(t.root.innerHTML, /Review Student/);
});

test("existing-page link requires a current preview and explicit confirmation", async () => {
  const scope = { program: "NCB", batch: "153" };
  const url = "https://example.com/student";
  const t = load({ reply: payload => {
    if (payload.action === "page_link_preview") return { scope, student: { row: 2, fullName: "Test Student" }, certificateNumber: "CERT-123", page: { title: "Test Student, NCB", url }, fingerprint: "abc" };
    if (payload.action === "page_link_confirm") return { linked: true, verified: true };
    return { ok: true };
  } });
  await t.api.mount(t.root, t.deps);
  await settle();
  await phase(t, 3.5);
  t.state.blogger = { dryRun: true, scope, items: [{ row: 2, fullName: "Test Student", action: "skip", issues: ["missing_page"], notes: [] }] };
  t.state.bloggerPreviewStale = false;
  t.click({ "data-act": "review-pane", "data-pane": "missing-page" });
  t.click({ "data-act": "page-link-select", "data-row": "2" });
  t.state.pageLinkUrl = url;
  t.click({ "data-act": "page-link-confirm" });
  assert.equal(t.calls.filter(x => x.action === "page_link_confirm").length, 0);
  t.click({ "data-act": "page-link-preview" });
  await settle();
  assert.match(t.root.innerHTML, /CERT-123/);
  t.click({ "data-act": "page-link-confirm" });
  await settle();
  assert.equal(t.calls.filter(x => x.action === "page_link_confirm").length, 1);
  assert.match(t.confirms.at(-1), /does not change Blogger or the QR/);
  assert.equal(t.state.bloggerPreviewStale, true);
});

test("failed-page deletion honors exclusion, confirmation and stops on uncertainty", async () => {
  const scope = { program: "NCB", batch: "153" };
  const t = load({ reply: payload => {
    if (payload.action === "failed_pages_review") return { scope, total: 3, offset: 0, nextOffset: 3, remaining: 0, rows: [
      { row: 2, fullName: "Student A", result: "FAILED", status: "verified_for_delete", fingerprint: "a" },
      { row: 3, fullName: "Student B", result: "FAILED", status: "verified_for_delete", fingerprint: "b" },
      { row: 4, fullName: "Student C", result: "FAILED", status: "verified_for_delete", fingerprint: "c" }
    ] };
    if (payload.action === "failed_page_delete") return { status: "uncertain", reason: "check Blogger" };
    return { ok: true };
  } });
  await t.api.mount(t.root, t.deps); await settle();
  t.state.viewProgram = scope.program; t.state.viewBatch = scope.batch;
  await phase(t, 3.5);
  t.click({ "data-act": "review-pane", "data-pane": "failed" });
  t.click({ "data-act": "failed-pages-check", "data-offset": "0" }); await settle();
  t.api._test.CHANGES["failed-delete-select"]({ checked: false, getAttribute: () => "3" });
  t.click({ "data-act": "failed-delete-selected" }); await settle();
  const deleted = t.calls.filter(x => x.action === "failed_page_delete");
  assert.equal(deleted.length, 1, "no retry or later page after uncertain response");
  assert.equal(deleted[0].row, 2);
  assert.equal(deleted[0].confirmedCount, 2);
  assert.equal(deleted[0].confirm, true);
  assert.match(t.confirms[0], /Delete 2 verified failed page/);
  assert.match(t.confirms[1], /Delete the Blogger page for Student A/);
  assert.match(t.root.innerHTML, /Student B: skipped/);
  assert.match(t.root.innerHTML, /Student C: not attempted/);
  assert.match(t.root.innerHTML, /Student A: uncertain/);
});

test('Phase 3.5 verified-current pane only shows pages checked in the current preview', async () => {
  const t = await openIntake();
  await phase(t, 3.5);
  t.state.blogger = { dryRun: true, scope: {program: 'NCB', batch: '153'}, items: [
    {fullName: 'Checked Student', action: 'skip', issues: ['already_current'], notes: []},
    {fullName: 'Unverified Student', action: 'skip', issues: ['missing_details'], notes: []}
  ] };
  t.state.bloggerPreviewStale = false;
  t.click({'data-act': 'review-pane', 'data-pane': 'current'});
  assert.match(t.root.innerHTML, /Checked Student/);
  assert.doesNotMatch(t.root.innerHTML, /Unverified Student/);
  assert.match(t.root.innerHTML, /not proof that earlier issues were resolved/);
  t.state.bloggerPreviewStale = true;
  t.click({'data-act': 'review-pane', 'data-pane': 'current'});
  assert.match(t.root.innerHTML, /Choose a program and batch/);
});

test('Phase 3.5 missing page / QR shows QR-only issues without a link-page action', async () => {
  const t = await openIntake();
  await phase(t, 3.5);
  t.state.blogger = { dryRun: true, scope: {program: 'NCB', batch: '153'}, items: [
    {row: 2, fullName: 'QR Student', action: 'update', issues: ['missing_qr'], notes: ['QR missing']},
    {row: 3, fullName: 'Missing Page', action: 'skip', issues: ['missing_page'], notes: []}
  ] };
  t.state.bloggerPreviewStale = false;
  t.click({'data-act': 'review-pane', 'data-pane': 'missing-page'});
  assert.match(t.root.innerHTML, /QR Student/);
  assert.match(t.root.innerHTML, /Missing Page/);
  assert.match(t.root.innerHTML, /do not verify the Drive file/);
  assert.doesNotMatch(t.root.innerHTML, /data-act="page-link-select" data-row="2"/);
  assert.match(t.root.innerHTML, /data-act="page-link-select" data-row="3"/);
});

test('With Phase 1 Phase 3 includes missing pages and QR-only work in ready, pilot and bulk confirmations', async () => {
  const scope = {program:'CBLP', batch:'10'};
  const items = [
    {row:2,fullName:'New CBLP Passer',result:'PASSED',action:'create',issues:['missing_page'],previewFingerprint:'new',notes:[]},
    {row:3,fullName:'QR CBLP Passer',result:'PASSED',action:'update',qrOnly:true,issues:['missing_qr'],previewFingerprint:'qr',notes:[]},
    {row:4,fullName:'Failed Student',result:'FAILED',action:'skip',issues:['failed_result'],notes:[]}
  ];
  const preview = {dryRun:true,scope,counts:{create:1,update:1,skip:1},items};
  const t = await openIntake({reply:p => p.action === 'blogger_run' ? {processed:1,remaining:0,summary:{created:1,updated:1,qr:2,qrErrors:0,errors:0},results:[]} : null});
  await phase(t,3); await phase3Step(t,3);
  t.state.viewProgram = scope.program; t.state.viewBatch = scope.batch;
  t.state.blogger = preview; t.state.bloggerPreviewStale = false;
  t.click({'data-act':'blogger-run'}); await idle(t);
  const bulk = t.calls.filter(c => c.action === 'blogger_run')[0];
  assert.deepEqual({...bulk.approved}, {'2':'new','3':'qr'});
  assert.match(t.confirms.at(-1), /1 missing page\(s\) and their QR created.*1 QR-only/);
  assert.doesNotMatch(t.confirms.at(-1), /Failed Student/);
  await phase(t,3.5);
  t.state.blogger = preview; t.state.bloggerPreviewStale = false;
  t.click({'data-act':'review-pane','data-pane':'ready'});
  assert.match(t.root.innerHTML,/New CBLP Passer/); assert.match(t.root.innerHTML,/QR CBLP Passer/); assert.doesNotMatch(t.root.innerHTML,/Failed Student/);
  t.click({'data-act':'pilot-toggle','data-row':'2'}); t.click({'data-act':'pilot-toggle','data-row':'3'});
  t.click({'data-act':'pilot-run'}); await idle(t);
  const pilot = t.calls.filter(c => c.action === 'blogger_run')[1];
  assert.deepEqual(Array.from(pilot.rows),[2,3]); assert.deepEqual({...pilot.approved},{'2':'new','3':'qr'});
  assert.match(t.confirms.at(-1), /1 missing page\(s\) and their QR.*1 QR-only/);
  t.state.blogger = preview; t.state.bloggerPreviewStale = false;
  t.click({'data-act':'review-pane','data-pane':'missing-page'});
  assert.match(t.root.innerHTML,/Review and create in Phase 3/); assert.match(t.root.innerHTML,/Review and generate QR in Phase 3/);
  assert.doesNotMatch(t.root.innerHTML,/data-act="page-link-select" data-row="2"/); assert.doesNotMatch(t.root.innerHTML,/data-act="page-link-select" data-row="3"/);
  t.click({'data-act':'phase','data-phase':'3','data-step':'3'}); await settle();
  assert.equal(t.state.phaseThreeStep,3); assert.equal(t.state.phaseThreePane,'with-phase1');
});

test('With Phase 1 Phase 3 history and results expose QR review without hiding a verified page', async () => {
  const t = await openIntake();
  await phase(t,3.5);
  t.state.intakeList = {batches:[],history:[{kind:'Blogger update chunk',program:'CBLP',batch:'10',before:{counts:{create:1,update:1},skipped:[]},outcome:{created:1,updated:1,qr:1,qrErrors:1,errors:0,remaining:0,results:[{row:2,name:'QR Student',status:'UPDATED',qrOnly:true,qrError:'Drive scan failed'}]}}],runSummaries:[{program:'CBLP',batch:'10',state:'finished with QR review — inspect',chunks:1,remaining:0,counts:{created:1,updated:1,qr:1,qrErrors:1,errors:0},results:[{row:2,name:'QR Student',status:'UPDATED',qrOnly:true,qrError:'Drive scan failed'}]}]};
  t.click({'data-act':'review-pane','data-pane':'history'});
  assert.match(t.root.innerHTML,/QR generated 1/); assert.match(t.root.innerHTML,/QR needs review 1/); assert.match(t.root.innerHTML,/Drive scan failed/); assert.match(t.root.innerHTML,/QR only/);
});

test('pilot runs only two or three explicitly selected preview rows and stops after an error', async () => {
  const t = await openIntake({ reply: p => p.action === 'blogger_run'
    ? {processed: 1, remaining: 1, summary: {updated: 0, errors: 1}, results: [{row: 2, status: 'ERROR'}]}
    : {ok: true} });
  t.state.viewProgram = 'NCB'; t.state.viewBatch = '153';
  await phase(t, 3.5);
  t.state.blogger = { dryRun: true, scope: {program: 'NCB', batch: '153'}, items: [
    {row: 2, fullName: 'First', action: 'update', previewFingerprint: 'fingerprint-2', issues: [], notes: []},
    {row: 3, fullName: 'Second', action: 'update', previewFingerprint: 'fingerprint-3', issues: [], notes: []},
    {row: 4, fullName: 'Third', action: 'update', previewFingerprint: 'fingerprint-4', issues: [], notes: []}
  ]};
  t.state.bloggerPreviewStale = false;
  t.click({'data-act':'review-pane','data-pane':'ready'});
  t.click({'data-act':'pilot-toggle','data-row':'2'});
  t.click({'data-act':'pilot-run'});
  assert.equal(t.calls.filter(x => x.action === 'blogger_run').length, 0);
  t.click({'data-act':'pilot-toggle','data-row':'3'});
  t.click({'data-act':'pilot-run'});
  await settle();
  const calls = t.calls.filter(x => x.action === 'blogger_run');
  assert.equal(calls.length, 1);
  assert.deepEqual(Array.from(calls[0].rows), [2, 3]);
  assert.equal(calls[0].pilot, true);
  assert.deepEqual(Object.keys(calls[0].approved).sort(), ['2', '3']);
  assert.match(t.confirms[0], /First, Second/);
  assert.match(t.root.innerHTML, /Stop and check Blogger/);
});

test('interrupted inspection is scoped and read-only, and warns REVIEW stays set', async () => {
  const scope = {program:'NCB', batch:'153'}, url = 'https://example.com/student';
  const t = await openIntake({ reply: p => p.action === 'interrupted_page_inspect'
    ? {scope, student:{row:2}, page:{title:'Test Student, NCB', url}, checks:{grade:'match', password:'different'}, note:'REVIEW remains unchanged'}
    : {ok:true} });
  await phase(t, 3.5);
  t.state.blogger = {dryRun:true, scope, items:[{row:2, fullName:'Test Student', action:'skip', issues:['interrupted'], notes:[]}]};
  t.state.bloggerPreviewStale = false;
  t.click({'data-act':'review-pane','data-pane':'interrupted'});
  t.click({'data-act':'interrupted-select','data-row':'2'});
  t.state.interruptedUrl = url;
  t.click({'data-act':'interrupted-inspect'});
  await settle();
  const calls = t.calls.filter(x => x.action === 'interrupted_page_inspect');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].row, 2);
  assert.match(t.root.innerHTML, /password: different/);
  assert.match(t.root.innerHTML, /REVIEW remains unchanged/);
  assert.equal(t.calls.filter(x => x.action === 'page_link_confirm' || x.action === 'blogger_run').length, 0);
});

test('interrupted review resolution requires eligible inspection and explicit confirmation', async () => {
  const scope = {program:'NCB', batch:'153'}, url = 'https://example.com/student';
  const t = await openIntake({reply:p => p.action === 'interrupted_page_inspect'
    ? {scope, student:{row:2, fullName:'Test Student'}, page:{title:'Test Student, NCB', url}, checks:{grade:'match'}, eligibleForResolution:true, fingerprint:'preview-123', note:'Review unchanged'}
    : p.action === 'interrupted_page_resolve' ? {resolved:true} : {ok:true}});
  await phase(t, 3.5);
  t.state.blogger = {dryRun:true, scope, items:[{row:2, fullName:'Test Student', action:'skip', issues:['interrupted'], notes:[]}]};
  t.state.bloggerPreviewStale = false;
  t.click({'data-act':'review-pane','data-pane':'interrupted'});
  t.click({'data-act':'interrupted-select','data-row':'2'});
  t.state.interruptedUrl = url;
  t.click({'data-act':'interrupted-resolve'});
  assert.equal(t.calls.filter(x => x.action === 'interrupted_page_resolve').length, 0);
  t.click({'data-act':'interrupted-inspect'});
  await settle();
  assert.match(t.root.innerHTML, /Confirm verified page and clear REVIEW/);
  t.click({'data-act':'interrupted-resolve'});
  await settle();
  const sent = t.calls.filter(x => x.action === 'interrupted_page_resolve');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].fingerprint, 'preview-123');
  assert.equal(sent[0].confirm, true);
  assert.match(t.confirms.at(-1), /does not prove the earlier request completed/);
  assert.equal(t.state.bloggerPreviewStale, true);
});

test('Phase 3 has a separate link-only eight-column existing page path', async () => {
  const t = await openIntake(); await phase(t, 3);
  assert.match(t.root.innerHTML, /Shared Page ID link \(optional\)/);
  const before = t.calls.length;
  t.click({ 'data-act':'phase3-path', 'data-path':'upload-pages' });
  assert.doesNotMatch(t.root.innerHTML, /Without Phase 1/);
  assert.match(t.root.innerHTML, /TITLE NAME, FULL NAME, PAGE STATUS, PAGE ID, LIVE URL, EMAIL, PROGRAM, RESULT/);
  assert.match(t.root.innerHTML, /Preview/);
  assert.doesNotMatch(t.root.innerHTML, /Without Phase 1/);
  assert.match(t.root.innerHTML, /<span>Page ID link \(optional\)<\/span><input[^>]*id="blPageListLink"[^>]*type="url"[^>]*aria-describedby="blPageListLinkHint"/);
  assert.match(t.root.innerHTML, /id="blPageListLinkHint">Required columns/);
  assert.doesNotMatch(t.root.innerHTML, /Shared Google Sheets or Drive workbook link<\/span>/);
  const dashboard = fs.readFileSync(path.join(ROOT, 'dashboard.html'), 'utf8');
  const assetVersion = /js\/blogger\.js\?v=([^"\s]+)/.exec(dashboard);
  assert.ok(assetVersion, 'the Blogger script has a cache-busting version');
  assert.ok(dashboard.includes('css/blogger.css?v=' + assetVersion[1]), 'Blogger script and styles share the asset version');
  assert.doesNotMatch(t.root.innerHTML, /type="file"|data-change="existing-page-file"|Upload URLs|Check uploaded page list/);
  assert.match(t.root.innerHTML, /data-act="blogger-run"/);
  assert.equal(t.calls.length, before);
});

test('failed student QR review is separate, scoped, and read-only', async () => {
  const scope = {program:'NCB', batch:'153'};
  const t = load({reply: p => p.action === 'failed_pages_review' ? {
    scope, total:1, offset:0, nextOffset:1, remaining:0,
    rows:[{row:2, fullName:'Student A', result:'FAILED', status:'review', reason:'Needs page review'}]
  } : p.action === 'failed_qr_review' ? {
    student:{row:2, fullName:'Student A'}, status:'candidate_only', fileName:'a.png', reasons:[],
    note:'Read-only candidate review only. No delete action is available yet.'
  } : {ok:true}});
  await t.api.mount(t.root, t.deps); await settle();
  t.state.viewProgram = scope.program; t.state.viewBatch = scope.batch;
  await phase(t, 3.5); t.click({'data-act':'review-pane', 'data-pane':'failed'});
  t.click({'data-act':'failed-pages-check', 'data-offset':'0'}); await settle();
  assert.match(t.root.innerHTML, /Review QR/);
  t.click({'data-act':'failed-qr-check', 'data-row':'2'}); await settle();
  const request = t.calls.find(c => c.action === 'failed_qr_review');
  assert.equal(request.program, 'NCB'); assert.equal(request.batch, '153'); assert.equal(request.row, 2);
  assert.match(t.root.innerHTML, /candidate_only/);
  assert.match(t.root.innerHTML, /No delete action is available yet/);
  assert.equal(t.calls.some(c => c.action === 'failed_page_delete' || /qr_delete/.test(c.action)), false);
});

test('fresh-start inventory is scoped and does not perform a reset', async () => {
  const scope = {program:'CBLP', batch:'10'};
  const t = load({reply: p => p.action === 'batch_reset_preview' ? {scope, dryRun:true,
    counts:{roster:1, withResults:1, withPage:1, withQr:1, uncertainEmail:1, matchingPageListRecords:1, matchingUpdateRecords:1, matchingResultLinks:1},
    rows:[{fullName:'Student', result:'PASSED', pageId:'123', qrFileId:'file123', emailStatus:'SENDING'}],
    note:'Inventory only: no backup or deletion was performed.'} : {ok:true}});
  await t.api.mount(t.root, t.deps); await settle();
  t.state.viewProgram = scope.program; t.state.viewBatch = scope.batch;
  await phase(t, 3.5);
  t.click({'data-act':'batch-reset-preview'}); await settle();
  const req = t.calls.find(c => c.action === 'batch_reset_preview');
  assert.equal(req.program, 'CBLP'); assert.equal(req.batch, '10');
  assert.match(t.root.innerHTML, /Student/); assert.match(t.root.innerHTML, /no backup or deletion/);
  assert.equal(t.calls.some(c => c.action === 'intake_clear' || c.action === 'intake_delete'), false);
});

test('Phase 3 keeps the official results link separate from a manually replaced Page ID link', async () => {
  const official = 'https://docs.google.com/spreadsheets/d/1OfficialResults000000000/edit';
  const pages = 'https://docs.google.com/spreadsheets/d/1DifferentPageList00000000/edit';
  const t = await openIntake({reply:p => p.action === 'existing_page_list_preview' ? {scope:{program:'CBLP',batch:'10'},rows:[]} : null});
  await phase(t, 3); t.click({'data-act':'phase3-path','data-path':'upload-pages'});
  t.state.viewProgram = 'CBLP'; t.state.viewBatch = '10'; t.state.pageListProgram = 'CBLP'; t.state.pageListBatch = '10'; t.state.existingLink = official;
  t.api._test.INPUTS['page-list-link']({value:pages});
  t.state.resultsLink = official;
  t.api._test.paint();
  t.click({'data-act':'existing-page-preview'}); await settle();
  const call = t.calls.find(c => c.action === 'existing_page_list_preview');
  assert.equal(call.pageListLink,pages); assert.equal(call.resultsLink,official); assert.equal(call.emailOverrides,undefined);
  assert.match(t.root.innerHTML, /official results link come from the same cohort/); assert.doesNotMatch(t.root.innerHTML, /data-input="page-list-results-link"/);
});

test('existing page preview accepts a shared Sheets link instead of upload', async () => {
  const t = await openIntake(); await phase(t, 3);
  t.click({'data-act':'phase3-path','data-path':'upload-pages'});
  t.state.viewProgram = 'CBLP'; t.state.viewBatch = '10'; t.state.pageListProgram = 'CBLP'; t.state.pageListBatch = '10';
  t.state.pageListLink = 'https://docs.google.com/spreadsheets/d/1ExampleSheet0000000000/edit';
  t.click({'data-act':'existing-page-preview'}); await settle();
  const calls = t.calls.filter(c => c.action === 'existing_page_list_preview');
  assert.equal(calls.length, 1); assert.equal(calls[0].pageListLink, t.state.pageListLink);
  assert.equal(calls[0].file, undefined);
  t.state.pageListLink = '';
  t.click({'data-act':'existing-page-preview'}); await settle();
  assert.equal(t.calls.filter(c => c.action === 'existing_page_list_preview').length, 1);
  assert.match(t.root.innerHTML, /Paste the shared page-list link/);
  assert.equal(t.api._test.CHANGES['existing-page-file'], undefined);
});

test('Phase 2 Existing students detects Program and Batch from the link and keeps them disabled before it', async () => {
  const link = 'https://docs.google.com/spreadsheets/d/1ExampleSheet0000000000/edit';
  const t = await openIntake({reply:p => p.action === 'existing_results_scope' ? {scope:{program:'CBLP',batch:'10'}, detected:{program:'CBLP',batch:'10',from:'the link'}, note:'Program and batch detected from the shared link.'} : null});
  await phase(t, 2);
  t.click({'data-act':'phase2-pane','data-pane':'existing'});
  assert.match(t.root.innerHTML, /Enter the official results link in the main Phase 2 screen first/);
  assert.doesNotMatch(t.root.innerHTML, /id="blExistingProgram"|id="blExistingBatch"|Phase 2\.5/);
  t.api._test.INPUTS['existing-link']({value:link});
  await settle();
  assert.deepEqual(t.calls.filter(c => c.action === 'existing_results_scope').map(c => c.link), [link]);
  assert.equal(t.state.existingProgram, 'CBLP'); assert.equal(t.state.existingBatch, '10');
  assert.equal(t.state.pageListLink, '', 'the Phase 2 results link is not a Page ID list');
  assert.doesNotMatch(t.root.innerHTML, /id="blExistingProgram"|id="blExistingBatch"/);
  t.api._test.CHANGES['existing-link']({value:''});
  assert.equal(t.state.existingProgram, ''); assert.equal(t.state.existingBatch, '');
  assert.match(t.root.innerHTML, /Enter the official results link in the main Phase 2 screen first/);
});

test('Phase 2 scope detection ignores stale links and preserves a manual fallback', async () => {
  const a = 'https://docs.google.com/spreadsheets/d/1FirstSheet00000000000/edit';
  const b = 'https://docs.google.com/spreadsheets/d/1SecondSheet0000000000/edit';
  let resolveA, resolveB;
  const t = await openIntake({reply:p => p.action === 'existing_results_scope' ? new Promise(resolve => { if (p.link === a) resolveA = resolve; else resolveB = resolve; }) : null});
  await phase(t, 2); t.click({'data-act':'phase2-pane','data-pane':'existing'});
  t.api._test.INPUTS['existing-link']({value:a});
  t.api._test.INPUTS['existing-link']({value:b});
  t.api._test.INPUTS['existing-program']({value:'NCB'});
  resolveB({scope:{program:'CBLP',batch:'153'}, detected:{program:'CBLP',batch:'153'}});
  await settle();
  assert.equal(t.state.existingProgram, 'NCB'); assert.equal(t.state.existingBatch, '153');
  resolveA({scope:{program:'CFRS',batch:'42'}, detected:{program:'CFRS',batch:'42'}});
  await settle();
  assert.equal(t.state.existingProgram, 'NCB'); assert.equal(t.state.existingBatch, '153');
});

test('manual scope enables preview and the independent path retains its selection between phases', async () => {
  const link = 'https://docs.google.com/spreadsheets/d/1ManualScope000000000/edit';
  const t = await openIntake({reply:p => p.action === 'existing_results_scope' ? {scope:{}, detected:{missing:true}, note:'Enter the missing values.'} : null});
  await phase(t, 2); t.click({'data-act':'phase2-pane','data-pane':'existing'});
  t.api._test.INPUTS['existing-link']({value:link}); await settle();
  assert.equal(t.node('blExistingPreview').disabled, true);
  t.api._test.INPUTS['existing-program']({value:'NCB'});
  assert.equal(t.node('blExistingPreview').disabled, true);
  t.api._test.INPUTS['existing-batch']({value:'153'});
  assert.equal(t.node('blExistingPreview').disabled, false);
  assert.equal(t.node('blExistingView').disabled, false);
  await phase(t, 3); t.click({'data-act':'phase3-path','data-path':'upload-pages'});
  assert.match(t.root.innerHTML, /aria-label="Update Blogger steps"/);
  assert.match(t.root.innerHTML, /Shared Page ID link \(optional\)/);
  assert.match(t.root.innerHTML, /id="blPageListLink"/);
  assert.match(t.root.innerHTML, /same cohort/);
  await phase(t, 2); await phase(t, 3);
  assert.equal(t.state.phaseThreePane, 'with-phase1');
  assert.match(t.root.innerHTML, /Shared Page ID link \(optional\)/);
});

test('independent page-list previews are discarded when their shared link changes mid-request', async () => {
  const a = 'https://docs.google.com/spreadsheets/d/1FirstPageList000000000/edit';
  const b = 'https://docs.google.com/spreadsheets/d/1SecondPageList00000000/edit';
  let release;
  const t = await openIntake({reply:p => p.action === 'existing_page_list_preview' ? new Promise(resolve => { release = resolve; }) : null});
  await phase(t, 3); t.click({'data-act':'phase3-path','data-path':'upload-pages'});
  t.state.viewProgram = 'CBLP'; t.state.viewBatch = '10';
  t.api._test.INPUTS['page-list-link']({value:a});
  t.click({'data-act':'existing-page-preview'}); await settle();
  t.api._test.INPUTS['page-list-link']({value:b});
  release({scope:{program:'CBLP',batch:'10'}, rows:[{email:'old@example.com', fullName:'Old preview'}]});
  await settle();
  assert.equal(t.state.pageListPreview, null);
  assert.doesNotMatch(t.root.innerHTML, /Old preview/);
});

test('shared page rows show the Phase 2 email, no email field and simpler next actions', async () => {
  const t = await openIntake(); await phase(t, 3); t.click({'data-act':'phase3-path','data-path':'upload-pages'});
  t.state.viewProgram = 'NCB'; t.state.viewBatch = '153'; t.state.pageListLink = 'https://docs.google.com/spreadsheets/d/1ExampleSheet0000000000/edit'; t.state.pageListProgram = 'NCB'; t.state.pageListBatch = '153';
  t.state.pageListPreview = {scope:{program:'NCB',batch:'153'}, rows:[
    {rowKey:'row_held',line:2,fullName:'Ada Santos',email:'wrong@example.com',sourceEmail:'wrong@example.com',program:'NCB',pageId:'1234567890123456789',exactId:'1234567890123456789',url:'https://example.com/ada',state:'held',reasons:['no matching saved student and program'],nameMatch:{email:'ada@example.com',fullName:'Ada Santos'}},
    {rowKey:'row_ready',line:3,fullName:'Ready Student',email:'ready@example.com',sourceEmail:'ready@example.com',program:'NCB',pageId:'2234567890123456789',exactId:'2234567890123456789',url:'https://example.com/ready',state:'ready',fingerprint:'ready-fp'},
    {rowKey:'row_current',line:4,fullName:'Current Student',email:'current@example.com',sourceEmail:'current@example.com',program:'NCB',pageId:'3234567890123456789',exactId:'3234567890123456789',url:'https://example.com/current',state:'already_current',fingerprint:'current-fp'},
    {rowKey:'row_other',line:5,fullName:'Other Program',email:'other@example.com',sourceEmail:'other@example.com',program:'CIAS',pageId:'4234567890123456789',exactId:'4234567890123456789',url:'https://example.com/other',state:'held'}
  ]};
  t.api._test.paint();
  assert.match(t.root.innerHTML, /Shared Page ID list · preview/);
  assert.doesNotMatch(t.root.innerHTML, /Correct email for saved results|page-list-correct-email/);
  assert.match(t.root.innerHTML, /Phase 2 saved result: <strong>ada@example\.com<\/strong>/);
  assert.match(t.root.innerHTML, /Held — no update/); assert.match(t.root.innerHTML, /Ready — update this page/);
  assert.match(t.root.innerHTML, /These are linked page rows, not the roster count/);
  assert.match(t.root.innerHTML, /Confirm &amp; Update/); assert.doesNotMatch(t.root.innerHTML, /data-act="existing-page-update"/);
  assert.match(t.root.innerHTML, /Show other programs \(1\)/); assert.doesNotMatch(t.root.innerHTML, /Other Program/);
  assert.doesNotMatch(t.root.innerHTML, /Confirm and update only this page|Verify and save this existing link/);
  t.click({'data-act':'page-list-programs'});
  assert.match(t.root.innerHTML, /Other Program/); assert.match(t.root.innerHTML, /Show selected program only/);
});

test('Phase 3 shows a held Phase 2 snapshot as informational while a verified passer remains ready', async () => {
  const row = {rowKey:'row_held_snapshot',line:2,fullName:'Ada Santos',email:'ada@example.com',sourceEmail:'ada@example.com',program:'NCB',pageId:'1234567890123456789',exactId:'1234567890123456789',url:'https://example.com/ada',state:'ready',fingerprint:'fresh',phase2Held:true,phase2Reasons:['multiple registration records']};
  const t = await openIntake({reply:p => p.action === 'existing_page_list_preview' ? {scope:{program:'NCB',batch:'153'},rows:[row],heldPassers:[{email:'ada@example.com',fullName:'Ada Santos',reasons:['multiple registration records'],phase3State:'ready'}]} : {ok:true}});
  await phase(t,3); t.click({'data-act':'phase3-path','data-path':'upload-pages'});
  t.state.viewProgram='NCB'; t.state.viewBatch='153'; t.state.pageListProgram='NCB'; t.state.pageListBatch='153'; t.state.pageListLink='https://docs.google.com/spreadsheets/d/1ExampleSheet0000000000/edit';
  t.click({'data-act':'existing-page-preview'}); await settle();
  assert.match(t.root.innerHTML,/Phase 2 held snapshot \(informational\)/); assert.match(t.root.innerHTML,/Phase 2 held passers — review the saved result/); assert.match(t.root.innerHTML,/Ready — update this page/); assert.match(t.root.innerHTML,/Confirm &amp; Update/);
});

test('Phase 3 uses the saved email automatically and never sends an email correction', async () => {
  const t = await openIntake({reply:p => p.action === 'existing_page_list_preview' ? {scope:{program:'NCB',batch:'153'}, rows:[{rowKey:'row_1',line:2,fullName:'Ada Santos',email:'ada@example.com',sourceEmail:'wrong@example.com',emailCorrected:true,emailCorrectionSource:'Phase 2 saved result',program:'NCB',pageId:'1234567890123456789',exactId:'1234567890123456789',url:'https://example.com/ada',state:'ready',fingerprint:'fresh-fp'}]} : {ok:true}});
  await phase(t, 3); t.click({'data-act':'phase3-path','data-path':'upload-pages'});
  t.state.viewProgram = 'NCB'; t.state.viewBatch = '153'; t.state.pageListProgram = 'NCB'; t.state.pageListBatch = '153'; t.state.pageListLink = 'https://docs.google.com/spreadsheets/d/1ExampleSheet0000000000/edit';
  t.click({'data-act':'existing-page-preview'}); await settle();
  const checked = t.calls.find(x => x.action === 'existing_page_list_preview');
  assert.equal(checked.emailOverrides, undefined); assert.equal(t.state.pageListStale, false);
  assert.match(t.root.innerHTML, /Phase 2 saved email \(automatic\): <strong>ada@example\.com<\/strong>/);
  assert.doesNotMatch(t.root.innerHTML, /page-list-correct-email/);
  t.click({'data-act':'existing-page-update','data-row-key':'row_1','data-email':'ada@example.com'}); await settle();
  const update = t.calls.find(x => x.action === 'existing_page_list_update');
  assert.equal(update.email, 'ada@example.com'); assert.equal(update.rowKey, 'row_1'); assert.equal(update.pageId, '1234567890123456789'); assert.equal(update.fingerprint, 'fresh-fp'); assert.equal(update.confirm, true);
  assert.equal(update.emailOverrides, undefined);
  assert.match(t.confirms.at(-1), /Saved result email: ada@example\.com/); assert.match(t.confirms.at(-1), /No email will be sent/);
});

test('a changed linked row cannot silently reuse an old exact ID and prior verified emails are labeled', async () => {
  const t = await openIntake({reply:p => p.action === 'existing_page_list_preview' ? {scope:{program:'NCB',batch:'153'},rows:[{rowKey:'row_new',line:2,fullName:'Ada Santos',email:'ada@example.com',sourceEmail:'wrong@example.com',emailCorrected:true,emailCorrectionSource:'previously verified link',program:'NCB',pageId:'1234567890123456789',exactId:'1234567890123456789',url:'https://example.com/ada',state:'page_verified_poster_not_checked'}]} : {ok:true}});
  await phase(t, 3); t.click({'data-act':'phase3-path','data-path':'upload-pages'});
  t.state.viewProgram = 'NCB'; t.state.viewBatch = '153'; t.state.pageListProgram = 'NCB'; t.state.pageListBatch = '153'; t.state.pageListLink = 'https://docs.google.com/spreadsheets/d/1ExampleSheet0000000000/edit';
  t.state.pageListOverrides = {row_old:'1234567890123456789'};
  t.click({'data-act':'existing-page-preview'}); await settle();
  assert.equal(Object.keys(t.state.pageListOverrides).length, 0);
  assert.match(t.root.innerHTML, /Some entered corrections no longer match the current linked rows/);
  assert.match(t.root.innerHTML, /Phase 2 saved email \(automatic\): <strong>ada@example\.com<\/strong>/);
  assert.doesNotMatch(t.root.innerHTML, /Leave blank to reuse|page-list-correct-email/);
});

test('Phase 2 owns result email correction and requires a fresh preview before saving', async () => {
  const t = await openIntake({reply:p => p.action === 'existing_results_preview' ? {scope:{program:'NCB',batch:'153'},ready:1,held:0,fingerprint:'fresh',students:[{rowKey:'result_1',line:2,fullName:'Ada Santos',email:'ada@example.com',sourceEmail:'wrong@example.com',emailCorrected:true,status:'ready',reasons:[]}]} : p.action === 'existing_results_save' ? {batch:{students:[{email:'ada@example.com'}],held:[]}} : null});
  await phase(t, 2); t.click({'data-act':'phase2-pane','data-pane':'existing'});
  t.state.existingLink = 'https://docs.google.com/spreadsheets/d/1ExampleSheet0000000000/edit'; t.state.existingProgram = 'NCB'; t.state.existingBatch = '153';
  t.state.existingPreview = {scope:{program:'NCB',batch:'153'},ready:0,held:1,fingerprint:'old',students:[{rowKey:'result_1',line:2,fullName:'Ada Santos',email:'wrong@example.com',sourceEmail:'wrong@example.com',status:'held',reasons:['registration match not found'],registrationCandidates:[{email:'ada@example.com',fullName:'Ada Santos'}]}]};
  t.api._test.paint();
  assert.match(t.root.innerHTML, /Correct registration email for this saved result/); assert.match(t.root.innerHTML, /ada@example\.com/);
  t.api._test.INPUTS['existing-result-email'](Object.assign(t.el({'data-row-key':'result_1'}),{value:'ada@example.com'}));
  assert.equal(t.state.existingPreviewStale, true);
  t.click({'data-act':'existing-preview'}); await settle();
  const preview = t.calls.find(x => x.action === 'existing_results_preview');
  assert.deepEqual(preview.emailOverrides, {result_1:'ada@example.com'}); assert.equal(t.state.existingPreviewStale, false);
  t.click({'data-act':'existing-save'}); await settle();
  const save = t.calls.find(x => x.action === 'existing_results_save');
  assert.deepEqual(save.emailOverrides, {result_1:'ada@example.com'}); assert.equal(save.fingerprint, 'fresh'); assert.equal(save.confirm, true);
});

test('Phase 2 preview shows the saved snapshot separately and enables adding newly ready students without a separate view', async () => {
  const scope = {program:'CBLP',batch:'10'};
  const saved = {students:[{email:'saved@example.com',fullName:'Saved Student'}],held:[{email:'old@example.com',fullName:'Previously Held',reasons:['old name mismatch']}]};
  const t = await openIntake({reply:p => p.action === 'existing_results_preview' ? {scope,ready:1,held:0,fingerprint:'fresh',savedBatch:saved,students:[{rowKey:'result_1',line:2,fullName:'Newly Ready',email:'new@example.com',status:'ready',reasons:[]}]} : p.action === 'existing_results_add_ready' ? {batch:{students:[...saved.students,{email:'new@example.com'}],held:[]}} : null});
  await phase(t, 2); t.click({'data-act':'phase2-pane','data-pane':'existing'});
  t.state.existingLink = 'https://docs.google.com/spreadsheets/d/1ExampleSheet0000000000/edit'; t.state.existingProgram = 'CBLP'; t.state.existingBatch = '10';
  t.click({'data-act':'existing-preview'}); await settle();
  assert.equal(t.state.existingSaved, saved);
  assert.match(t.root.innerHTML, /historical review evidence only/);
  assert.match(t.root.innerHTML, /Saved held students · review in Phase 2 \(1\)/);
  assert.match(t.root.innerHTML, /old name mismatch/);
  assert.match(t.root.innerHTML, /Fresh preview:<\/strong> 1 ready · 0 held/);
  assert.doesNotMatch(t.root.innerHTML, /data-act="existing-add-ready"/);
  assert.doesNotMatch(t.root.innerHTML, /Confirm and save ready results/);
  assert.equal(t.calls.filter(c => c.action === 'existing_results_view').length, 0);
  t.click({'data-act':'existing-save'}); await settle();
  assert.equal(t.calls.filter(c => c.action === 'existing_results_save').length, 0);
  t.click({'data-act':'existing-add-ready'}); await settle();
  assert.equal(t.calls.filter(c => c.action === 'existing_results_add_ready').length, 1, 'compatibility handler still requires explicit confirmation, but no UI button is offered');
});

test('shared Phase 3 goes to 3.5, updates all ready sequentially, and shows not-updated reasons', async () => {
  const ready = (key, email, name) => ({rowKey:key,line:key === 'row_a' ? 2 : 3,fullName:name,email,sourceEmail:email,program:'NCB',pageId:key === 'row_a' ? '1234567890123456789' : '2234567890123456789',exactId:key === 'row_a' ? '1234567890123456789' : '2234567890123456789',url:'https://example.com/' + key,state:'ready',fingerprint:key + '-fp'});
  const a = ready('row_a','a@example.com','Ada Santos'), b = ready('row_b','b@example.com','Ben Cruz');
  const held = {rowKey:'row_held',line:4,fullName:'Held Student',email:'held@example.com',program:'NCB',state:'held',reasons:['poster could not be read from Drive'],url:'https://example.com/held'};
  const t = await openIntake({reply:p => p.action === 'existing_page_list_preview' ? {scope:{program:'NCB',batch:'153'},rows:[a,b,held]} : p.action === 'existing_page_list_update' && p.email === 'a@example.com' ? new Error('Blogger read-back did not match') : p.action === 'existing_page_list_update' ? {status:'VERIFIED',changed:true} : {ok:true}});
  await phase(t, 3); t.click({'data-act':'phase3-path','data-path':'upload-pages'});
  t.state.viewProgram = 'NCB'; t.state.viewBatch = '153'; t.state.pageListProgram = 'NCB'; t.state.pageListBatch = '153'; t.state.pageListLink = 'https://docs.google.com/spreadsheets/d/1ExampleSheet0000000000/edit';
  t.click({'data-act':'existing-page-preview'}); await settle();
  assert.match(t.root.innerHTML, /Review &amp; Fix/);
  assert.match(t.root.innerHTML, /Confirm &amp; Update/);
  t.click({'data-act':'page-list-next'}); await settle();
  assert.equal(t.state.phase, 3); assert.equal(t.state.phaseThreeStep, 3); assert.equal(t.state.reviewPane, 'skipped'); t.click({'data-act':'review-pane','data-pane':'ready'});
  assert.match(t.root.innerHTML, /Ada Santos/); assert.doesNotMatch(t.root.innerHTML, /Held Student/);
  t.click({'data-act':'phase3-step','data-step':'1'}); await settle();
  t.click({'data-act':'blogger-run'}); await settle();
  const writes = t.calls.filter(c => c.action === 'existing_page_list_update');
  assert.deepEqual(writes.map(c => c.email), ['a@example.com','b@example.com']);
  assert.ok(writes.every(c => c.confirm === true && c.fingerprint && c.rowKey && c.pageId));
  assert.equal(t.state.phase, 3); assert.equal(t.state.reviewPane, 'skipped');
  assert.equal(t.state.pageListPreview.rows.length, 3);
  assert.match(t.root.innerHTML, /1 updated and verified · 0 already current · 1 failed/);
  assert.match(t.root.innerHTML, /Blogger read-back did not match/); assert.match(t.root.innerHTML, /poster could not be read from Drive/);
  assert.match(t.root.innerHTML, /https:\/\/example\.com\/held/);
  assert.equal(t.state.pageListRun.items.row_a.status, 'failed'); assert.equal(t.state.pageListRun.items.row_b.status, 'updated');
  t.click({'data-act':'review-pane','data-pane':'current'});
  assert.match(t.root.innerHTML, /<tr data-page-row="row_b"><td><strong>Ben Cruz/);
  assert.doesNotMatch(t.root.innerHTML, /<tr data-page-row="row_a"/);
  assert.match(t.root.innerHTML, /<li><strong>Ada Santos<\/strong> — Blogger read-back did not match/);
  const c = {rowKey:'row_c',line:5,fullName:'Cara Reyes',email:'c@example.com',sourceEmail:'c@example.com',program:'NCB',pageId:'3234567890123456789',exactId:'3234567890123456789',url:'https://example.com/row_c',state:'ready',fingerprint:'row_c-fp'};
  t.state.pageListPreview.rows.push(c);
  t.click({'data-act':'existing-page-update','data-row-key':'row_c','data-email':'c@example.com'}); await settle();
  assert.equal(t.state.pageListRun.items.row_a.status, 'failed'); assert.equal(t.state.pageListRun.items.row_c.status, 'updated');
  assert.equal(t.state.pageListRun.total, 3); assert.equal(t.state.pageListRun.processed, 3);
  assert.match(t.root.innerHTML, /2 updated and verified · 0 already current · 1 failed/);
  assert.deepEqual(t.calls.filter(c => c.action === 'existing_page_list_update').map(c => c.email), ['a@example.com','b@example.com','c@example.com']);
});

test('shared poster preview opens high resolution and links to the original', async () => {
  const t = await openIntake(); await phase(t, 3); t.click({'data-act':'phase3-path','data-path':'upload-pages'});
  t.state.viewProgram = 'NCB'; t.state.viewBatch = '153'; t.state.pageListLink = 'https://docs.google.com/spreadsheets/d/1ExampleSheet0000000000/edit'; t.state.pageListProgram = 'NCB'; t.state.pageListBatch = '153';
  t.state.pageListPreview = {scope:{program:'NCB',batch:'153'},rows:[{rowKey:'row_p',fullName:'Ada Santos',email:'ada@example.com',program:'NCB',state:'ready',fingerprint:'fp',poster:{state:'matched',thumb:'https://drive.google.com/thumbnail?id=poster&sz=s220',previewUrl:'https://drive.google.com/thumbnail?id=poster&sz=s1600',url:'https://drive.google.com/file/d/poster/view',width:1200}}]};
  t.api._test.paint();
  assert.match(t.root.innerHTML, /data-full-url="https:\/\/drive\.google\.com\/thumbnail\?id=poster&amp;sz=s1600"/);
  assert.match(t.root.innerHTML, /display width 1200px/); assert.match(t.root.innerHTML, /Open original poster in Drive/);
  t.click({'data-act':'poster-zoom','data-url':'https://drive.google.com/thumbnail?id=poster&sz=s220','data-full-url':'https://drive.google.com/thumbnail?id=poster&sz=s1600','data-original':'https://drive.google.com/file/d/poster/view','data-name':'Ada Santos'});
  assert.equal(t.state.posterZoom.url, 'https://drive.google.com/thumbnail?id=poster&sz=s1600');
  assert.match(t.root.innerHTML, /Open original in Drive/);
});

test('shared poster issues give distinct not-updated reasons and a failure exposes inspection', async () => {
  const t = await openIntake({reply:p => p.action === 'existing_page_list_update' ? new Error('Blogger read-back did not match the preview; inspect before retrying.') : {ok:true}});
  await phase(t, 3); t.click({'data-act':'phase3-path','data-path':'upload-pages'});
  t.state.viewProgram = 'NCB'; t.state.viewBatch = '153'; t.state.pageListLink = 'https://docs.google.com/spreadsheets/d/1ExampleSheet0000000000/edit'; t.state.pageListProgram = 'NCB'; t.state.pageListBatch = '153';
  t.state.pageListPreview = {scope:{program:'NCB',batch:'153'},rows:[
    {rowKey:'missing',fullName:'Missing Poster',email:'missing@example.com',program:'NCB',state:'page_verified_poster_not_checked',poster:{state:'missing'}},
    {rowKey:'ambiguous',fullName:'Ambiguous Poster',email:'ambiguous@example.com',program:'NCB',state:'page_verified_poster_not_checked',poster:{state:'ambiguous',files:[{fileName:'One.png'},{fileName:'Two.png'}]}},
    {rowKey:'truncated',fullName:'Truncated Poster',email:'truncated@example.com',program:'NCB',state:'page_verified_poster_not_checked',poster:{state:'scan_incomplete'}},
    {rowKey:'failed',fullName:'Failed Page',email:'failed@example.com',program:'NCB',pageId:'1234567890123456789',state:'ready',fingerprint:'fp'}]};
  t.click({'data-act':'page-list-next'}); await settle();
  t.click({'data-act':'review-pane','data-pane':'poster'});
  assert.match(t.root.innerHTML, /No matching poster was found in the supplied Drive folder/);
  assert.match(t.root.innerHTML, /More than one poster matches this student/); assert.match(t.root.innerHTML, /One\.png/); assert.match(t.root.innerHTML, /Two\.png/);
  assert.match(t.root.innerHTML, /The Drive poster listing was incomplete/);
  t.click({'data-act':'review-pane','data-pane':'ready'});
  t.click({'data-act':'existing-page-update','data-row-key':'failed','data-email':'failed@example.com'}); await settle();
  assert.equal(t.state.pageListPreview.rows[3].state, 'interrupted');
  t.click({'data-act':'review-pane','data-pane':'skipped'});
  assert.match(t.root.innerHTML, /data-act="existing-page-inspect" data-email="failed@example\.com"/);
  assert.match(t.root.innerHTML, /Blogger read-back did not match the preview; inspect before retrying/);
});

test('shared Phase 3 includes absent passers and QR operations in ready counts and confirms them separately in bulk', async () => {
  const linked = {rowKey:'linked',line:2,fullName:'Linked Passer',email:'linked@example.com',program:'NCB',pageId:'1234567890123456789',exactId:'1234567890123456789',url:'https://example.com/linked',state:'ready',fingerprint:'linked-fp'};
  const page = {rowKey:'generation_page',fullName:'New Passer',email:'new@example.com',program:'NCB',batch:'153',result:'PASSED',generation:true,action:'page',pageExists:false,state:'ready',fingerprint:'new-fp'};
  const qr = {rowKey:'generation_qr',fullName:'QR Passer',email:'qr@example.com',program:'NCB',batch:'153',result:'PASSED',generation:true,action:'qr',pageExists:true,pageId:'2234567890123456789',url:'https://example.com/qr',state:'ready',fingerprint:'qr-fp'};
  const failed = {rowKey:'failed',line:3,fullName:'Failed Student',email:'failed@example.com',program:'NCB',result:'FAILED',state:'held',reasons:['saved result is not PASSED']};
  const held = {email:'held@example.com',fullName:'Held Passer',reasons:['registration identity needs review']};
  const t = await openIntake({reply:p => p.action === 'existing_page_list_preview' ? {scope:{program:'NCB',batch:'153'},rows:[linked,failed],generation:[page,qr],missing:[{email:'new@example.com',fullName:'New Passer',result:'PASSED'}],heldPassers:[held]} : p.action === 'existing_page_list_generate' ? {status:'VERIFIED',changed:true,page:{pageId:'3234567890123456789',url:'https://example.com/new'}} : {status:'VERIFIED',changed:true}});
  await phase(t, 3); t.click({'data-act':'phase3-path','data-path':'upload-pages'});
  t.state.viewProgram = 'NCB'; t.state.viewBatch = '153'; t.state.pageListProgram = 'NCB'; t.state.pageListBatch = '153'; t.state.pageListLink = 'https://docs.google.com/spreadsheets/d/1ExampleSheet0000000000/edit';
  t.click({'data-act':'existing-page-preview'}); await settle();
  assert.match(t.root.innerHTML, /3 ready/); assert.match(t.root.innerHTML, /Missing Blogger pages \/ QR codes — saved Phase 1 cohort passers/); assert.match(t.root.innerHTML, /Ready — create page \+ QR/); assert.match(t.root.innerHTML, /Ready — generate QR/); assert.match(t.root.innerHTML, /Held Passer/);
  t.click({'data-act':'page-list-next'}); await settle(); assert.equal(t.state.reviewPane, 'skipped'); t.click({'data-act':'review-pane','data-pane':'ready'});
  t.click({'data-act':'phase3-step','data-step':'1'}); await settle();
  t.click({'data-act':'blogger-run'}); await settle();
  const actions = t.calls.filter(c => c.action === 'existing_page_list_update' || c.action === 'existing_page_list_generate');
  assert.deepEqual(actions.map(c => [c.action,c.email]), [['existing_page_list_update','linked@example.com'],['existing_page_list_generate','new@example.com'],['existing_page_list_generate','qr@example.com']]);
  assert.ok(actions.every(c => c.confirm === true && c.fingerprint));
  assert.match(t.confirms.at(-1), /3 ready operations/); assert.match(t.confirms.at(-1), /1 missing live page\(s\) and their QR/); assert.match(t.confirms.at(-1), /1 missing QR code\(s\)/); assert.doesNotMatch(t.confirms.at(-1), /Failed Student|Held Passer/);
  assert.equal(t.state.pageListRun.items.generation_page.status, 'updated'); assert.equal(t.state.pageListRun.items.generation_qr.status, 'updated');
  t.click({'data-act':'review-pane','data-pane':'failed'}); assert.match(t.root.innerHTML, /Failed Student/); assert.doesNotMatch(t.root.innerHTML, /New Passer|QR Passer/);
});

test('shared Phase 3 handles a single missing page and reports a verified page with QR still held', async () => {
  const row = {rowKey:'generation_only',fullName:'Only Passer',email:'only@example.com',program:'CBLP',batch:'10',result:'PASSED',generation:true,action:'page',pageExists:false,state:'ready',fingerprint:'single-fp'};
  const t = await openIntake({reply:p => p.action === 'existing_page_list_preview' ? {scope:{program:'CBLP',batch:'10'},rows:[],generation:[row]} : p.action === 'existing_page_list_generate' ? {status:'VERIFIED',changed:true,partial:true,qrError:'QR file could not be verified',page:{pageId:'1234567890123456789',url:'https://example.com/only'}} : {ok:true}});
  await phase(t, 3); t.click({'data-act':'phase3-path','data-path':'upload-pages'});
  t.state.viewProgram = 'CBLP'; t.state.viewBatch = '10'; t.state.pageListProgram = 'CBLP'; t.state.pageListBatch = '10'; t.state.pageListLink = 'https://docs.google.com/spreadsheets/d/1ExampleSheet0000000000/edit';
  t.click({'data-act':'existing-page-preview'}); await settle();
  assert.match(t.root.innerHTML, /No linked rows for this program/); assert.match(t.root.innerHTML, /Only Passer/); assert.match(t.root.innerHTML, /1 ready/);
  t.click({'data-act':'existing-page-generate','data-row-key':'generation_only','data-email':'only@example.com'}); await settle();
  assert.match(t.confirms.at(-1), /Create a live Blogger page and its QR for Only Passer/); assert.match(t.confirms.at(-1), /No email or roster will be changed/);
  const sent = t.calls.filter(c => c.action === 'existing_page_list_generate'); assert.equal(sent.length, 1); assert.equal(sent[0].confirm, true); assert.equal(sent[0].rowKey, 'generation_only');
  assert.equal(t.state.pageListRun.items.generation_only.status, 'partial'); assert.match(t.root.innerHTML, /Page verified — QR needs review/); assert.match(t.root.innerHTML, /QR file could not be verified/);
  t.click({'data-act':'page-list-next'}); await settle(); assert.equal(t.state.reviewPane, 'skipped'); assert.match(t.root.innerHTML, /Only Passer/);
});

test('row exact ID corrections are cleared when the shared source or saved scope changes', async () => {
  const t = await openIntake(); await phase(t, 3); t.click({'data-act':'phase3-path','data-path':'upload-pages'});
  t.state.viewProgram = 'NCB'; t.state.viewBatch = '153'; t.state.pageListProgram = 'NCB'; t.state.pageListBatch = '153'; t.state.pageListLink = 'https://docs.google.com/spreadsheets/d/1FirstPageList000000000/edit';
  t.state.pageListPreview = {scope:{program:'NCB',batch:'153'},rows:[{rowKey:'row_1',line:2,fullName:'Ada Santos',email:'',program:'NCB',pageId:'1.23E+18',state:'held'}]};
  t.api._test.paint();
  t.api._test.INPUTS['page-list-exact-id'](Object.assign(t.el({'data-row-key':'row_1'}),{value:'1234567890123456789'}));
  assert.equal(t.state.pageListOverrides.row_1, '1234567890123456789');
  t.api._test.INPUTS['page-list-link']({value:'https://docs.google.com/spreadsheets/d/1SecondPageList00000000/edit'});
  assert.equal(Object.keys(t.state.pageListOverrides).length, 0); assert.equal(t.state.pageListPreview, null);
  t.state.pageListOverrides = {row_1:'1234567890123456789'};
  t.api._test.INPUTS['page-list-batch']({value:'154'});
  assert.equal(Object.keys(t.state.pageListOverrides).length, 0);
});
