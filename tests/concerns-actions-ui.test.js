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

function loadApp(reply) {
  let src = fs.readFileSync(path.join(ROOT, "js/app.js"), "utf8");
  src = src.replace(/^import \{ api \} from "\.\/apiClient\.js";\s*$/m, "const api = globalThis.__api;");
  src = src.replace(/^window\.addEventListener\("hashchange"[^\n]*\n/m, "");
  src = src.replace(/initApp\(\)\.catch\([^\n]*\);\s*$/, "");
  src += `
;globalThis.__exports = {
  concernsActionsHtml, appConcernsConfirm, appConcernsConfirmAnswer, appConcernsShowForm,
  appConcernsAction, appConcernsResolverChange,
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
        appendChild(child) { this.children.push(child); return child; },
        remove() { this.removed = true; },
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

  const context = {
    console,
    setTimeout, clearTimeout, setInterval, clearInterval,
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
  dom.app.appConcernsConfirm("resolve");
  dom.app.appConcernsConfirmAnswer(true);
  dom.node("concernsResolvedBy").value = "Ten";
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
