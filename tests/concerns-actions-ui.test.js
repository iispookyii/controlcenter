/* The Manage window of a ticket: no "Resend e-mail" button, and the three
   status buttons ask "Are you sure?" Yes / No before anything happens.

   js/app.js is loaded in a vm with the smallest browser that can run it.
   Run with:  node --test tests/*.test.js */

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");

const TICKET = {
  ticketId: "TKT-2026-0002",
  student: "Charmaine Mallillin",
  email: "actinst.admin@gmail.com",
  status: "Pending"
};
const DATA = {
  config: { actions: true, email: true, emailMode: "oauth", sender: "management@actinst.com" },
  staff: ["Ten", "Sarah"],
  summary: { total: 1, pending: 1, needsInfo: 0, onProcess: 0, resolved: 0, overdue: 0 },
  tickets: [TICKET]
};
const FORMS = ["concernsFormOnProcess", "concernsFormNeeds", "concernsFormResolve"];
const STATUS_BUTTONS = [
  ["on_process", "On-Process"],
  ["needs_more", "Needs More Proof"],
  ["resolve", "Resolve"]
];

function loadApp(reply, actionFails) {
  let src = fs.readFileSync(path.join(ROOT, "js/app.js"), "utf8");
  src = src.replace(/^import \{ api \} from "\.\/apiClient\.js";\s*$/m, "const api = globalThis.__api;");
  src = src.replace(/^window\.addEventListener\("hashchange"[^\n]*\n/m, "");
  src = src.replace(/initApp\(\)\.catch\([^\n]*\);\s*$/, "");
  src += `
;globalThis.__exports = {
  concernsActionsHtml, appConcernsConfirm, appConcernsConfirmAnswer, appConcernsShowForm,
  appConcernsAction, appConcernsResolverToggle, appConcernsResolveFile, appConcernsResolveFileClear,
  appConcernsAttachPick, appConcernsAttachUpload, appConcernsAttachRemove, concernsAttachmentsHtml,
  appConcernsDetail, appConcernsPreview, appConcernsClosePreview, concernsLinks, showToast,
  concernsOpenTable, concernsFlagHtml,
  setConcernsData: (d) => { concernsData = d; },
  getNotice: () => concernsNotice,
  isBusy: () => concernsBusy
};
`;

  /* The smallest DOM: nodes by id, an overlay that can be removed, and an api
     that only remembers what was sent. */
  const nodes = new Map();
  const calls = [];
  const dom = { calls };

  function node(id) {
    if (!nodes.has(id)) {
      const n = {
        id, innerHTML: "", value: "", disabled: false, hidden: false, style: {}, className: "",
        classList: { add() {}, remove() {}, toggle() {} },
        children: [],
        appendChild(child) { this.children.push(child); child.parentNode = this; return child; },
        remove() {
          this.removed = true;
          const parent = this.parentNode;
          if (parent) parent.children = parent.children.filter(c => c !== this);
        },
        setAttribute(name, value) { this[name] = value; },
        getAttribute(name) { return this[name]; },
        addEventListener() {}
      };
      // escapeHtml() reads what the browser would put into innerHTML
      Object.defineProperty(n, "textContent", {
        get() { return this._text || ""; },
        set(v) {
          this._text = String(v === null || v === undefined ? "" : v);
          this.innerHTML = this._text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        }
      });
      nodes.set(id, n);
    }
    return nodes.get(id);
  }
  dom.node = node;
  dom.text = (id) => node(id)._text || "";

  /* timers are only remembered, so nothing keeps the test process alive */
  const timers = [];
  const context = {
    console,
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { sendBeacon: () => false },
    fetch: async () => { throw new Error("no network"); },
    alert: () => {},
    confirm: () => true,
    document: {
      querySelector: (sel) => (sel === ".modal-overlay" ? node("modal-overlay") : node(sel.startsWith("#") ? sel.slice(1) : sel)),
      querySelectorAll: () => [],
      createElement: () => node("created-" + nodes.size),
      addEventListener() {}, body: node("body"), cookie: ""
    },
    __api: {
      concernsAction: async (payload) => {
        if (actionFails) throw new Error("Not signed in.");
        calls.push(JSON.parse(JSON.stringify(payload)));
        return reply || { ok: true, ticketId: payload.ticketId, status: "Needs More Proof/Details", email: { sent: true, id: "msg-1" } };
      },
      concerns: async () => ({ data: DATA })
    }
  };
  context.window = context;
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(src, context);

  dom.app = context.__exports;
  dom.app.setConcernsData(DATA);
  dom.timers = timers;
  dom.window = context;
  return dom;
}

/* The window's HTML, with the nodes that carry the "hidden" attribute made hidden */
const htmlOf = (dom, ticket = TICKET, data = DATA) => {
  const html = dom.app.concernsActionsHtml(ticket, data);
  for (const m of html.matchAll(/<\w+[^>]*\bid="([^"]+)"[^>]*\bhidden\b[^>]*>/g)) dom.node(m[1]).hidden = true;
  return html;
};
const hiddenForms = (dom) => FORMS.filter(id => dom.node(id).hidden);
const plain = (value) => JSON.parse(JSON.stringify(value));

test("Manage window: the Resend e-mail button is gone", () => {
  const html = htmlOf(loadApp());
  assert.doesNotMatch(html, /resend/i, "no Resend e-mail button");
  assert.doesNotMatch(html, /appConcernsAction\([^)]*'resend'\)/, "nothing calls the resend action");
  assert.doesNotMatch(html, /data-ticket="[^"]*"[^>]*>\s*Resend/, "no button carries the ticket for a resend");
  // the three status buttons are still there, in the same order
  const labels = [...html.matchAll(/<button class="btn-sm[^"]*" onclick="appConcernsConfirm\('(\w+)'\)">([^<]+)<\/button>/g)]
    .map(m => [m[1], m[2]]);
  assert.deepEqual(plain(labels), STATUS_BUTTONS);
});

test("Manage window: the question sits under the status buttons, with Yes and No", () => {
  const html = htmlOf(loadApp());
  const question = html.indexOf("Are you sure?");
  assert.ok(question > 0, "the question is in the window");
  assert.ok(question > html.indexOf(">Resolve</button>"), "it comes after the status buttons");
  assert.ok(question < html.indexOf('id="concernsFormOnProcess"'), "and before the forms");
  assert.match(html, /<div class="concerns-confirm" id="concernsConfirm" hidden>/, "hidden until a status button is clicked");
  assert.match(html, /<button class="btn-sm teal" onclick="appConcernsConfirmAnswer\(true\)">Yes<\/button>/);
  assert.match(html, /<button class="btn-sm" onclick="appConcernsConfirmAnswer\(false\)">No<\/button>/);

  // Yes and No never send anything themselves: only the form's own button does
  const senders = [...html.matchAll(/appConcernsAction\([^)]*\)/g)].map(m => m[0]);
  assert.deepEqual(plain(senders), [
    "appConcernsAction(this.dataset.ticket,'on_process')",
    "appConcernsAction(this.dataset.ticket,'needs_more')",
    "appConcernsAction(this.dataset.ticket,'resolve')"
  ]);
});

test("Manage window: a resolved ticket has neither the status buttons nor the question", () => {
  const html = htmlOf(loadApp(), { ...TICKET, status: "Resolved" });
  assert.doesNotMatch(html, /appConcernsConfirm/);
  assert.doesNotMatch(html, /Are you sure\?/);
  assert.doesNotMatch(html, /Resend/i);
});

test("Manage window: view-only still shows no buttons", () => {
  const html = htmlOf(loadApp(), TICKET, { ...DATA, config: { actions: false } });
  assert.doesNotMatch(html, /appConcernsConfirm/);
  assert.doesNotMatch(html, /Resend/i);
  assert.match(html, /View only/);
});

for (const [which, label] of STATUS_BUTTONS) {
  test(`Clicking ${label} asks "Are you sure?" and keeps every form closed`, () => {
    const dom = loadApp();
    dom.app.appConcernsConfirm(which);

    assert.equal(dom.node("concernsConfirm").hidden, false, "the question is shown");
    assert.match(dom.text("concernsConfirmText"), new RegExp(`set to \u201c${label}\u201d`));
    assert.deepEqual(hiddenForms(dom), FORMS, "the forms wait for Yes");
    assert.equal(dom.text("concernsActionStatus"), "");
    assert.equal(dom.calls.length, 0, "nothing was sent");
  });

  test(`Clicking ${label} then No closes everything and sends nothing`, () => {
    const dom = loadApp();
    dom.app.appConcernsConfirm(which);
    dom.app.appConcernsConfirmAnswer(false);

    assert.equal(dom.node("concernsConfirm").hidden, true);
    assert.deepEqual(hiddenForms(dom), FORMS);
    assert.equal(dom.calls.length, 0);
    assert.equal(dom.app.isBusy(), false);

    // the window is not stuck: the next click asks again
    dom.app.appConcernsConfirm(which);
    assert.equal(dom.node("concernsConfirm").hidden, false);
  });

  test(`Clicking ${label} then Yes opens only that form, still without sending`, () => {
    const dom = loadApp();
    dom.app.appConcernsConfirm(which);
    dom.app.appConcernsConfirmAnswer(true);

    const open = { on_process: "concernsFormOnProcess", needs_more: "concernsFormNeeds", resolve: "concernsFormResolve" }[which];
    assert.equal(dom.node("concernsConfirm").hidden, true, "the question goes away");
    assert.deepEqual(FORMS.filter(id => id !== open).map(id => dom.node(id).hidden), [true, true]);
    assert.equal(dom.node(open).hidden, false);
    assert.equal(dom.calls.length, 0, "the form's own button sends the action");
  });
}

test("Yes with no question pending opens nothing", () => {
  const dom = loadApp();
  dom.app.appConcernsConfirmAnswer(true);
  assert.equal(dom.node("concernsConfirm").hidden, true);
  assert.deepEqual(hiddenForms(dom), FORMS);
  assert.equal(dom.calls.length, 0);
});

test("An unknown status never shows the question", () => {
  const dom = loadApp();
  htmlOf(dom);
  assert.equal(dom.node("concernsConfirm").hidden, true, "the question starts hidden");

  dom.app.appConcernsConfirm("resend");
  assert.equal(dom.node("concernsConfirm").hidden, true);
  assert.equal(dom.text("concernsConfirmText"), "");
  assert.deepEqual(hiddenForms(dom), FORMS);
  assert.equal(dom.calls.length, 0);
});

test("The form's own button sends the action after Yes", async () => {
  const dom = loadApp();
  dom.app.appConcernsConfirm("needs_more");
  dom.app.appConcernsConfirmAnswer(true);
  dom.node("concernsNeedsMessage").value = "  Please send a photo of your receipt.  ";

  // what the form's button does: appConcernsAction(this.dataset.ticket,'needs_more')
  await dom.app.appConcernsAction("TKT-2026-0002", "needs_more");

  assert.deepEqual(dom.calls, [{
    action: "needs_more",
    ticketId: "TKT-2026-0002",
    message: "Please send a photo of your receipt."
  }]);
  assert.equal(dom.app.isBusy(), false);
  const notice = dom.app.getNotice();
  assert.equal(notice.error, false);
  assert.match(notice.text, /^TKT-2026-0002 is now Needs More Proof\/Details\. E-mail sent to the student\.$/);
});

test("Needs More Proof without a message is refused before anything is sent", async () => {
  const dom = loadApp();
  dom.app.appConcernsConfirm("needs_more");
  dom.app.appConcernsConfirmAnswer(true);
  dom.node("concernsNeedsMessage").value = "   ";

  await dom.app.appConcernsAction("TKT-2026-0002", "needs_more");
  assert.equal(dom.calls.length, 0);
  assert.equal(dom.text("concernsActionStatus"), "Write what the student needs to send.");
  assert.equal(dom.node("concernsActionStatus").className, "concerns-action-status error");
});

test("Resolve sends who resolved it and the complexity", async () => {
  const dom = loadApp({ ok: true, ticketId: "TKT-2026-0002", status: "Resolved", email: { sent: true, id: "msg-2" } });
  dom.app.concernsActionsHtml(TICKET, DATA); // the form of the ticket that is open
  dom.app.appConcernsConfirm("resolve");
  dom.app.appConcernsConfirmAnswer(true);
  dom.app.appConcernsResolverToggle("Ten", true);
  dom.node("concernsComplexity").value = "High";
  dom.node("concernsResolveMessage").value = "Your certificate has been released.";

  await dom.app.appConcernsAction("TKT-2026-0002", "resolve");
  assert.deepEqual(dom.calls, [{
    action: "resolve",
    ticketId: "TKT-2026-0002",
    resolvedBy: "Ten",
    complexity: "High",
    message: "Your certificate has been released."
  }]);
  assert.match(dom.app.getNotice().text, /^TKT-2026-0002 is now Resolved\. E-mail sent to the student\.$/);
});

test("Resolve: several staff can share the resolution, and other names can be typed", async () => {
  const dom = loadApp({ ok: true, ticketId: "TKT-2026-0002", status: "Resolved", email: { sent: true, id: "msg-2" } });
  const html = dom.app.concernsActionsHtml(TICKET, DATA);
  // every staff member can be ticked; the form starts with nobody ticked here
  assert.equal((html.match(/class="concerns-check"/g) || []).length, DATA.staff.length);
  assert.match(html, /onchange="appConcernsResolverToggle\(this\.value, this\.checked\)"/);
  assert.match(html, /The KPI points are divided equally among them/);

  dom.app.appConcernsConfirm("resolve");
  dom.app.appConcernsConfirmAnswer(true);
  dom.app.appConcernsResolverToggle("Ten", true);
  dom.app.appConcernsResolverToggle("Sarah", true);
  dom.app.appConcernsResolverToggle("Ten", false); // unticked again
  dom.app.appConcernsResolverToggle("Sarah", false);
  dom.app.appConcernsResolverToggle("Ten", true);
  dom.node("concernsResolvedByOther").value = "  Ma'am Cham , Ten ";
  dom.node("concernsComplexity").value = "Medium";

  await dom.app.appConcernsAction("TKT-2026-0002", "resolve");
  assert.equal(dom.calls.length, 1);
  assert.equal(dom.calls[0].resolvedBy, "Ten, Ma'am Cham", "Ten is not repeated");
});

test("Resolve without anyone ticked is refused before anything is sent", async () => {
  const dom = loadApp();
  dom.app.concernsActionsHtml(TICKET, DATA);
  dom.app.appConcernsConfirm("resolve");
  dom.app.appConcernsConfirmAnswer(true);

  await dom.app.appConcernsAction("TKT-2026-0002", "resolve");
  assert.equal(dom.calls.length, 0);
  assert.equal(dom.text("concernsActionStatus"), "Choose who resolved this ticket.");
});

test("A failed e-mail is still reported after the ticket was saved", async () => {
  const dom = loadApp({
    ok: true,
    ticketId: "TKT-2026-0002",
    status: "Needs More Proof/Details",
    email: { sent: false, code: "gmail_unauthorized", error: "Google sign-in: the service account is not allowed to send e-mail as management@actinst.com." }
  });
  dom.app.appConcernsConfirm("needs_more");
  dom.app.appConcernsConfirmAnswer(true);
  dom.node("concernsNeedsMessage").value = "Please send a photo of your receipt.";

  await dom.app.appConcernsAction("TKT-2026-0002", "needs_more");
  const notice = dom.app.getNotice();
  assert.equal(notice.error, true);
  assert.match(notice.text, /TKT-2026-0002 is now Needs More Proof\/Details\. Saved in the sheet, but the e-mail failed: /);
  assert.match(notice.text, /not allowed to send e-mail as management@actinst\.com/);
});

test("the ticket window shows the urgency the system decided, and why", () => {
  const dom = loadApp();
  dom.window.ConcernsReport = require("../js/concernsReport.js");
  dom.app.setConcernsData({ ...DATA, tickets: [{ ...TICKET, processingTime: "within 24 hours", description: "I cannot access the quiz" }] });
  dom.app.appConcernsDetail(TICKET.ticketId);
  const html = dom.node("modals").children[0].innerHTML;
  assert.match(html, /<label>Urgency \(system\)<\/label><div class="concerns-detail-value">High = 3 pts — word (?:&quot;|")quiz(?:&quot;|")<\/div>/);

  dom.app.setConcernsData({ ...DATA, tickets: [{ ...TICKET, processingTime: "3-6 weeks" }] });
  dom.app.appConcernsDetail(TICKET.ticketId);
  assert.match(dom.node("modals").children[1].innerHTML, /Urgency \(system\)<\/label><div class="concerns-detail-value">Low = 1 pt — processing time (?:&quot;|")3-6 weeks(?:&quot;|")/);
});

/* ---------- attachments inside the ticket window ---------- */

const ATTACHMENTS = {
  ...TICKET,
  attachments: ["https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view"],
  additionalProof: ["https://drive.google.com/file/d/1QrStUvWxYz0123456/view", "https://example.com/photo.png"]
};

test("the ticket window opens attachments inside it", () => {
  const dom = loadApp();
  dom.app.setConcernsData({ ...DATA, tickets: [ATTACHMENTS] });
  dom.app.appConcernsDetail(TICKET.ticketId);

  const html = dom.node("modals").children[0].innerHTML;
  assert.match(html, /<div class="concerns-preview" id="concernsPreview" hidden><\/div>/, "a place for the preview");
  const views = [...html.matchAll(/<a href="([^"]+)" target="_blank" rel="noopener noreferrer"([^>]*)>View(?: \d+)?<\/a>/g)];
  const all = ATTACHMENTS.attachments.concat(ATTACHMENTS.additionalProof);
  // the details show every file, and the "Files on this ticket" list repeats them
  assert.deepEqual(plain(views.map(m => m[1])), all.concat(all));
  assert.ok(views.every(m => m[2] === ` onclick="return !appConcernsPreview(this.href)"`), "every View tries the window first");

  // the list keeps opening files in a new tab
  assert.doesNotMatch(dom.app.concernsLinks(ATTACHMENTS.attachments), /appConcernsPreview/);
});

/* ---------- files on a ticket: upload, replace, remove ---------- */

test("the ticket window lists every file with Replace and Remove, and offers an upload", () => {
  const dom = loadApp();
  const ticket = {
    ...ATTACHMENTS,
    resolutionAttachment: "https://drive.google.com/file/d/1ResOlUtIoN1234567/view",
    staffAttachments: ["https://drive.google.com/file/d/1StAfF1234567890/view"]
  };
  dom.app.setConcernsData({ ...DATA, tickets: [ticket] });
  dom.app.appConcernsDetail(TICKET.ticketId);
  const html = dom.node("modals").children[0].innerHTML;

  assert.match(html, /<h4>Files on this ticket<\/h4>/);
  for (const kind of ["From the form", "Proof from the student", "Attached when resolved", "Uploaded by staff"]) {
    assert.match(html, new RegExp(`<span class="concerns-att-kind">${kind}</span>`));
  }
  // a link is never placed in a script: the buttons read it from data-url
  assert.equal((html.match(/data-url="[^"]+" onclick="appConcernsAttachPick\(this\.dataset\.ticket, this\.dataset\.url\)">Replace<\/button>/g) || []).length, 5);
  assert.equal((html.match(/data-url="[^"]+" onclick="appConcernsAttachRemove\(this\.dataset\.ticket, this\.dataset\.url\)">Remove<\/button>/g) || []).length, 5);
  assert.match(html, /onclick="appConcernsAttachPick\(this\.dataset\.ticket, ''\)">Upload a file<\/button>/);
  assert.match(html, /accept="image\/\*,video\/\*,application\/pdf,\.doc,\.docx,\.xls,\.xlsx,\.ppt,\.pptx"/);
  assert.doesNotMatch(html, /onclick="[^"]*https:/, "no link inside a script");

  // view-only: no buttons at all
  const viewOnly = { ...DATA, config: { actions: false } };
  assert.equal(dom.app.concernsAttachmentsHtml(ticket, viewOnly), "");
});

test("Remove asks first, then sends the link and says what happened to the file in Drive", async () => {
  const dom = loadApp({ ok: true, removed: true, driveDeleted: true });
  dom.app.appConcernsDetail(TICKET.ticketId);
  const url = ATTACHMENTS.additionalProof[0];
  await dom.app.appConcernsAttachRemove(TICKET.ticketId, url);

  assert.deepEqual(dom.calls, [{ action: "attach_remove", ticketId: TICKET.ticketId, url }]);
  const toast = dom.node("toastHost").children[0];
  assert.equal(toast.className, "toast");
  assert.equal(toast._text, "The file was removed.");
  assert.equal(dom.app.isBusy(), false);

  // the file could be taken off the ticket, but not out of Drive
  const kept = loadApp({ ok: true, removed: true, driveDeleted: false, driveError: "Insufficient permissions." });
  await kept.app.appConcernsAttachRemove(TICKET.ticketId, url);
  const warning = kept.node("toastHost").children[0];
  assert.equal(warning.className, "toast error");
  assert.equal(warning._text, "The file was removed from the ticket. It could not be deleted from Drive: Insufficient permissions.");
});

test("Remove is not sent when the question is answered with No", async () => {
  const dom = loadApp();
  dom.window.confirm = () => false;
  await dom.app.appConcernsAttachRemove(TICKET.ticketId, ATTACHMENTS.attachments[0]);
  assert.equal(dom.calls.length, 0);
});

test("a chosen file is shown with its size and can be cleared", () => {
  const dom = loadApp();
  const input = dom.node("concernsResolvePicture");
  input.files = [{ name: "certificate.pdf", type: "application/pdf", size: 2 * 1024 * 1024 }];
  dom.app.appConcernsResolveFile(input);
  assert.equal(dom.node("concernsResolveFileInfo").hidden, false);
  assert.equal(dom.text("concernsResolveFileName"), "certificate.pdf (2.0 MB)");

  dom.app.appConcernsResolveFileClear();
  assert.equal(input.value, "");
  assert.equal(dom.node("concernsResolveFileInfo").hidden, true);

  // a file over the limit is refused and the choice is cleared
  input.files = [{ name: "movie.mp4", type: "video/mp4", size: 26 * 1024 * 1024 }];
  dom.app.appConcernsResolveFile(input);
  assert.equal(input.value, "");
  assert.equal(dom.node("concernsResolveFileInfo").hidden, true);
  assert.equal(dom.text("concernsActionStatus"), "The file is larger than 25 MB. Choose a smaller one.");
});

test("View shows a Drive file in the window, with a way out to a new tab", () => {
  const dom = loadApp();
  assert.equal(dom.app.appConcernsPreview("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view"), true);
  const box = dom.node("concernsPreview");
  assert.equal(box.hidden, false);
  assert.match(box.innerHTML, /<iframe src="https:\/\/drive\.google\.com\/file\/d\/1AbCdEfGhIjKlMnOp\/preview"/);
  assert.match(box.innerHTML, /<a href="https:\/\/drive\.google\.com\/file\/d\/1AbCdEfGhIjKlMnOp\/view" target="_blank" rel="noopener noreferrer">Open in a new tab<\/a>/);
  assert.match(box.innerHTML, /onclick="appConcernsClosePreview\(\)"/);

  // the other kinds of Drive link work too
  assert.match(dom.node("concernsPreview").innerHTML, /1AbCdEfGhIjKlMnOp/);
  assert.equal(dom.app.appConcernsPreview("https://drive.google.com/open?id=1QrStUvWxYz0123456"), true);
  assert.match(dom.node("concernsPreview").innerHTML, /\/file\/d\/1QrStUvWxYz0123456\/preview/);

  dom.app.appConcernsClosePreview();
  assert.equal(dom.node("concernsPreview").hidden, true);
  assert.equal(dom.node("concernsPreview").innerHTML, "");
});

test("a direct picture is shown as it is; anything else is left to the link", () => {
  const dom = loadApp();
  assert.equal(dom.app.appConcernsPreview("https://example.com/photo.png?size=large"), true);
  assert.match(dom.node("concernsPreview").innerHTML, /<img src="https:\/\/example\.com\/photo\.png\?size=large" alt="Attachment">/);
  assert.doesNotMatch(dom.node("concernsPreview").innerHTML, /<iframe/);

  dom.app.appConcernsClosePreview();
  for (const url of ["https://example.com/page", "https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp", "not-a-link", ""]) {
    assert.equal(dom.app.appConcernsPreview(url), false, url);
    assert.equal(dom.node("concernsPreview").hidden, true, url);
    assert.equal(dom.node("concernsPreview").innerHTML, "", url);
  }
});

test("a link is never placed in a script: the preview reads this.href", () => {
  const dom = loadApp();
  const html = dom.app.concernsLinks(["https://example.com/a'b\"c.png"], true);
  assert.match(html, /onclick="return !appConcernsPreview\(this\.href\)"/);
  assert.match(html, /href="https:\/\/example\.com\/a&#39;b&quot;c\.png"/);
});

/* ---------- the pop-up after an action ---------- */

const toasts = (dom) => dom.node("toastHost").children;

test("a sent e-mail pops up as a message", async () => {
  const dom = loadApp();
  dom.app.appConcernsConfirm("needs_more");
  dom.app.appConcernsConfirmAnswer(true);
  dom.node("concernsNeedsMessage").value = "Please send a photo of your receipt.";

  await dom.app.appConcernsAction("TKT-2026-0002", "needs_more");

  assert.equal(toasts(dom).length, 1);
  const toast = toasts(dom)[0];
  assert.equal(toast.className, "toast");
  assert.equal(toast.getAttribute("role"), "status");
  assert.equal(toast._text, "TKT-2026-0002 is now Needs More Proof/Details. E-mail sent to the student.");
  assert.equal(toast.children.length, 1, "a close button");
  assert.equal(dom.timers.length >= 1, true, "it goes away by itself");
  dom.timers.forEach(fn => fn());
  assert.equal(toasts(dom).length, 0, "after its time");
});

test("a failed e-mail pops up as an error, and nothing pops up when the action fails", async () => {
  const dom = loadApp({
    ok: true,
    ticketId: "TKT-2026-0002",
    status: "Needs More Proof/Details",
    email: { sent: false, error: "Google sign-in: the service account is not allowed to send e-mail as management@actinst.com." }
  });
  dom.app.appConcernsConfirm("needs_more");
  dom.app.appConcernsConfirmAnswer(true);
  dom.node("concernsNeedsMessage").value = "Please send a photo of your receipt.";

  await dom.app.appConcernsAction("TKT-2026-0002", "needs_more");
  assert.equal(toasts(dom).length, 1);
  assert.equal(toasts(dom)[0].className, "toast error");
  assert.match(toasts(dom)[0]._text, /Saved in the sheet, but the e-mail failed: /);

  // the action itself fails: the window stays open and says why, no pop-up
  const failing = loadApp(undefined, true);
  failing.app.concernsActionsHtml(TICKET, DATA);
  failing.app.appConcernsConfirm("resolve");
  failing.app.appConcernsConfirmAnswer(true);
  failing.app.appConcernsResolverToggle("Ten", true);
  await failing.app.appConcernsAction("TKT-2026-0002", "resolve");
  assert.equal(toasts(failing).length, 0);
  assert.equal(failing.calls.length, 0);
  assert.equal(failing.text("concernsActionStatus"), "Not signed in.");
  assert.equal(failing.node("concernsActionStatus").className, "concerns-action-status error");
  assert.equal(failing.app.isBusy(), false);
});

/* ---------- a repeated concern, a flood ---------- */

test("a repeated or suspected spam concern is marked in the list and in the window", () => {
  const dom = loadApp();
  const repeat = { ...TICKET, duplicateCheck: "Possible duplicate of TKT-2026-0001" };
  const spam = { ...TICKET, ticketId: "TKT-2026-0003", duplicateCheck: "Possible spam: 11 tickets in the last hour" };
  dom.app.setConcernsData({ ...DATA, tickets: [repeat, spam] });

  assert.equal(dom.app.concernsFlagHtml(repeat), `<div class="concerns-flag">Possible duplicate of TKT-2026-0001</div>`);
  assert.equal(dom.app.concernsFlagHtml(spam), `<div class="concerns-flag spam">Possible spam: 11 tickets in the last hour</div>`);
  assert.equal(dom.app.concernsFlagHtml(TICKET), "", "nothing is shown for an ordinary ticket");

  const list = dom.app.concernsOpenTable();
  assert.equal((list.match(/<div class="concerns-flag">Possible duplicate of TKT-2026-0001<\/div>/g) || []).length, 1);
  assert.equal((list.match(/<div class="concerns-flag spam">Possible spam: 11 tickets in the last hour<\/div>/g) || []).length, 1);

  dom.app.appConcernsDetail(spam.ticketId);
  const html = dom.node("modals").children[0].innerHTML;
  assert.match(html, /<div class="concerns-flag-note spam">Possible spam: 11 tickets in the last hour<\/div>/);
  assert.match(html, /<label>Duplicate Check<\/label>/);

  // the text of a ticket is never placed in the page as markup
  const nasty = { ...TICKET, ticketId: "TKT-2026-0004", duplicateCheck: "<img src=x onerror=alert(1)>" };
  assert.equal(dom.app.concernsFlagHtml(nasty), `<div class="concerns-flag">&lt;img src=x onerror=alert(1)&gt;</div>`);
});
