/* The Blogger Auto V2 menu inside Control Center (`js/blogger-v2.js`, `#/blogger-v2`):
   mounts the 10 phase tabs, what each Preview/Apply button sends to `/api/blogger-v2`,
   preview locks and typed confirmations, Mary Joy photo/name safety defaults, Results
   (`batch` + `passers`/`all`), `certCheck` `.xlsx` downloads, Tab Viewer paging, and clean
   unmount when switching CC modules.

   Loads `js/blogger-v2.js` in a `vm` sandbox with a small HTML-tree DOM (`FakeEl` with
   real `children`, `parentNode`, attributes, `<select>`/`<option>` values and radio
   mutual-exclusion) so the module's `walkNodes`/`syncFormFromRoot`, `root.querySelector`,
   `closestByAttr` (`parentNode`) and `.disabled` checks behave like a real browser.

   Run with:  node --test tests/blogger-v2-ui.test.js */
"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const SRC = fs.readFileSync(path.join(ROOT, "js/blogger-v2.js"), "utf8");

const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);

function decodeEntities(s) {
  return String(s)
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

class FakeEl {
  constructor(tagName) {
    this.tagName = String(tagName || "div").toUpperCase();
    this.nodeType = 1;
    this.children = [];
    this.childNodes = this.children;
    this.parentNode = null;
    this.attributes = {};
    this.style = {};
    this.className = "";
    this.id = "";
    this.type = this.tagName === "INPUT" ? "text" : "";
    this.value = "";
    this.checked = false;
    this.disabled = false;
    this.files = null;
    this.textContent = "";
    this._html = "";
    this._listeners = {};
  }

  get innerHTML() { return this._html; }
  set innerHTML(h) {
    this._html = String(h);
    for (const c of this.children) c.parentNode = null;
    this.children.length = 0;
    parseHtmlFragment(this, this._html);
  }

  get classList() {
    const self = this;
    return {
      add(c) {
        const set = new Set(self.className.split(/\s+/).filter(Boolean));
        set.add(c);
        self.className = [...set].join(" ");
      },
      remove(c) {
        self.className = self.className.split(/\s+/).filter(x => x && x !== c).join(" ");
      },
      contains(c) { return self.className.split(/\s+/).includes(c); }
    };
  }

  setAttribute(name, val) {
    const s = String(val);
    this.attributes[name] = s;
    if (name === "class") this.className = s;
    else if (name === "id") this.id = s;
    else if (name === "type") this.type = s.toLowerCase();
    else if (name === "value" && this.tagName !== "OPTION") this.value = s;
    else if (name === "checked") this.checked = true;
    else if (name === "disabled") this.disabled = true;
  }

  getAttribute(name) {
    if (name === "class") return this.className || (this.attributes.class !== undefined ? this.attributes.class : null);
    if (name === "value") return this.attributes.value !== undefined ? this.attributes.value : null;
    return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null;
  }

  removeAttribute(name) {
    delete this.attributes[name];
    if (name === "disabled") this.disabled = false;
    if (name === "checked") this.checked = false;
    if (name === "class") this.className = "";
  }

  appendChild(child) {
    if (child.parentNode) child.remove();
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  remove() {
    if (this.parentNode) {
      const i = this.parentNode.children.indexOf(this);
      if (i >= 0) this.parentNode.children.splice(i, 1);
      this.parentNode = null;
    }
  }

  addEventListener(type, fn) {
    (this._listeners[type] = this._listeners[type] || []).push(fn);
  }

  removeEventListener(type, fn) {
    this._listeners[type] = (this._listeners[type] || []).filter(f => f !== fn);
  }

  fire(type) {
    const ev = { type, target: this, currentTarget: this, preventDefault() {}, stopPropagation() {} };
    for (const fn of (this._listeners[type] || []).slice()) fn(ev);
  }

  focus() {}
  scrollIntoView() {}

  querySelectorAll(sel) {
    const out = [];
    const list = String(sel).split(",").map(s => s.trim()).filter(Boolean);
    walkAll(this, el => { if (list.some(s => simpleMatch(el, s))) out.push(el); });
    return out;
  }

  querySelector(sel) {
    const all = this.querySelectorAll(sel);
    return all.length ? all[0] : null;
  }
}

function walkAll(node, fn) {
  for (const c of node.children || []) {
    fn(c);
    walkAll(c, fn);
  }
}

function simpleMatch(el, sel) {
  // Supports tag, .cls, #id, [attr], [attr="val"] and simple concatenations of those.
  let s = sel;
  let m;
  const tagM = s.match(/^[a-zA-Z][\w-]*/);
  if (tagM) {
    if (el.tagName.toLowerCase() !== tagM[0].toLowerCase()) return false;
    s = s.slice(tagM[0].length);
  }
  while (s.length) {
    if (s[0] === "#") {
      m = s.match(/^#([\w-]+)/);
      if (!m || el.id !== m[1]) return false;
      s = s.slice(m[0].length);
    } else if (s[0] === ".") {
      m = s.match(/^\.([\w-]+)/);
      if (!m || !el.className.split(/\s+/).includes(m[1])) return false;
      s = s.slice(m[0].length);
    } else if (s[0] === "[") {
      m = s.match(/^\[([\w-]+)(?:="([^"]*)"|='([^']*)'|=([^\]]+))?\]/);
      if (!m) return false;
      const val = el.getAttribute(m[1]);
      if (val === null) return false;
      const want = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : m[4]);
      if (want !== undefined && val !== want) return false;
      s = s.slice(m[0].length);
    } else {
      return false;
    }
  }
  return true;
}

function parseHtmlFragment(container, html) {
  const stack = [container];
  const tokenRe = /<!--[\s\S]*?-->|<\/[a-zA-Z][\w:-]*\s*>|<[a-zA-Z][^>]*>/g;
  let m;
  const created = [];
  let lastPos = 0;
  while ((m = tokenRe.exec(html)) !== null) {
    const tok = m[0];
    if (stack.length > 1 && stack[stack.length - 1].tagName === "TEXTAREA" && m.index > lastPos) {
      stack[stack.length - 1].value += decodeEntities(html.slice(lastPos, m.index));
    }
    lastPos = m.index + tok.length;
    if (tok.startsWith("<!--")) continue;
    if (tok.startsWith("</")) {
      const closeName = tok.slice(2, -1).trim().toLowerCase();
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tagName.toLowerCase() === closeName) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const tagMatch = tok.match(/^<([a-zA-Z][\w:-]*)/);
    const tagName = tagMatch[1].toLowerCase();
    const el = new FakeEl(tagName);
    if (tagName === "TEXTAREA") el.value = "";
    const attrRe = /([a-zA-Z_:][a-zA-Z0-9_:.-]*)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    const attrPart = tok.slice(tagMatch[0].length, tok.endsWith("/>") ? -2 : -1);
    let am;
    while ((am = attrRe.exec(attrPart)) !== null) {
      const name = am[1].toLowerCase();
      const val = am[3] !== undefined ? am[3] : (am[4] !== undefined ? am[4] : (am[5] !== undefined ? am[5] : ""));
      el.attributes[name] = decodeEntities(val);
    }
    el.className = el.attributes.class || "";
    el.id = el.attributes.id || "";
    if (el.attributes.type) el.type = el.attributes.type.toLowerCase();
    el.checked = Object.prototype.hasOwnProperty.call(el.attributes, "checked");
    el.disabled = Object.prototype.hasOwnProperty.call(el.attributes, "disabled");
    if (el.tagName !== "OPTION" && el.tagName !== "SELECT" && el.attributes.value !== undefined) {
      el.value = decodeEntities(el.attributes.value);
    }

    const parent = stack[stack.length - 1];
    parent.appendChild(el);
    created.push(el);

    const selfClosing = tok.endsWith("/>") || VOID_TAGS.has(tagName);
    if (!selfClosing) stack.push(el);
  }

  // Resolve `<select>` value from `<option selected>` (or first `<option>`), like a browser:
  const allInScope = [];
  walkAll(container, n => allInScope.push(n));
  for (const sel of allInScope.filter(n => n.tagName === "SELECT")) {
    const opts = [];
    walkAll(sel, n => { if (n.tagName === "OPTION") opts.push(n); });
    if (sel.attributes.value !== undefined) {
      sel.value = decodeEntities(sel.attributes.value);
    } else {
      const chosen = opts.find(o => Object.prototype.hasOwnProperty.call(o.attributes, "selected")) || opts[0];
      sel.value = chosen ? (chosen.attributes.value !== undefined ? decodeEntities(chosen.attributes.value) : chosen.textContent) : "";
    }
  }
}

function elMatchesAny(btnOrInput, attrName, attrValue) {
  return btnOrInput.getAttribute(attrName) !== null &&
    (attrValue === undefined || String(btnOrInput.getAttribute(attrName)) === String(attrValue));
}

const DEFAULT_OPTIONS = {
  ok: true,
  blogId: "7849997954804289339",
  blogUrl: "https://www.blogger.com/blogger.g?blogID=7849997954804289339",
  v2SpreadsheetId: "1xaW06oAS7CbrbIGk-Bkg6EWedyHK3m0l4GSwOUURWVY",
  v2Url: "https://docs.google.com/spreadsheets/d/1xaW06oAS7CbrbIGk-Bkg6EWedyHK3m0l4GSwOUURWVY/edit",
  qrFolderId: "135kJ6uzuOXWnLm6hi2FHzJAFOoVI6CT5",
  qrFolderUrl: "https://drive.google.com/drive/folders/135kJ6uzuOXWnLm6hi2FHzJAFOoVI6CT5",
  activeProgram: "CSA",
  activeBatch: "CSA BATCH 18",
  paused: false,
  logoUrl: "",
  groups: ["CSA BATCH 18", "CSA BATCH 19", "CJB BATCH 05"],
  groupsSourceNote: "mula sa V2 `PROGRAM` mirror (`GROUPS` col D)",
  scopesOnStudents: { "CSA BATCH 18": { total: 56, withPage: 56, qrSaved: 40, pass: 20, fail: 4, withCert: 10 } },
  emailProgramsSummary: [
    { code: "CSA", name: "Certified Accounting System Auditor", readyForEmails: true, missingCount: 0, hasFbLink: true },
    { code: "CFAS", name: "Certified Fundamental Accounting Specialist", readyForEmails: false, missingCount: 6, hasFbLink: false },
    { code: "QB&XA", name: "QuickBooks ProAdvisor and Xero Advisor", readyForEmails: false, missingCount: 6, hasFbLink: false }
  ]
};

function loadApp(options = {}) {
  const calls = [];
  const urlsCalled = [];
  const listeners = {};
  const downloads = [];
  let hangingQueue = [];

  const bodyEl = new FakeEl("body");
  const documentEl = new FakeEl("html");

  const root = new FakeEl("div");
  root.id = "bloggerV2MountPoint";
  root.addEventListener = (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); };
  root.removeEventListener = (type, fn) => {
    listeners[type] = (listeners[type] || []).filter(f => f !== fn);
  };

  const context = {
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    URL: {
      createObjectURL() { return "blob:mock-bv2-xlsx"; },
      revokeObjectURL() {}
    },
    atob(b64) { return Buffer.from(b64, "base64").toString("binary"); },
    Blob: function (parts, opts) { this.parts = parts; this.type = (opts || {}).type || ""; },
    fetch: async (url, fetchOpts) => {
      urlsCalled.push(url);
      let payload = {};
      try { payload = JSON.parse((fetchOpts && fetchOpts.body) || "{}"); } catch (_) { payload = { __unparsed: true }; }
      calls.push(payload);
      if (options.hangActions && options.hangActions.includes(payload.action)) {
        return await new Promise(resolve => {
          hangingQueue.push((data) => resolve({ text: async () => JSON.stringify(data), status: 200 }));
        });
      }
      if (options.reply) {
        const r = options.reply(payload, calls.length);
        const data = r instanceof Promise ? await r : r;
        if (data && typeof data.__rawText === "string") return { text: async () => data.__rawText, status: data.status || 200 };
        if (data !== undefined) return { text: async () => JSON.stringify(data), status: 200 };
      }
      if (payload.action === "options") {
        return { text: async () => JSON.stringify(options.optionsData || DEFAULT_OPTIONS), status: 200 };
      }
      if (payload.action === "openRunLog") {
        return { text: async () => JSON.stringify({ ok: true, title: "Open RUN LOG", columns: ["TIMESTAMP", "ACTION"], rows: [["12/21", "INIT"]] }), status: 200 };
      }
      return { text: async () => JSON.stringify({ ok: true, done: true, mode: "done", title: "OK (" + payload.action + ")", message: "ok", summary: {} }), status: 200 };
    },
    document: {
      body: bodyEl,
      documentElement: documentEl,
      createElement(tag) {
        const el = new FakeEl(tag);
        if (String(tag).toLowerCase() === "a") {
          el.click = () => { downloads.push({ name: el.download, href: el.href }); };
        }
        return el;
      },
      getElementById(id) { return root.querySelector("#" + id); },
      addEventListener() {},
      removeEventListener() {}
    }
  };
  context.window = context;
  context.globalThis = context;
  const fakeV1Blogger = { marker: "V1-BLOGGER-UNTOUCHED" };
  context.ACTIBlogger = fakeV1Blogger;

  vm.createContext(context);
  vm.runInContext(SRC, context);
  const api = context.ACTIBloggerV2;

  function dispatchRoot(type, target) {
    for (const fn of (listeners[type] || []).slice()) {
      fn({ type, target, preventDefault() {}, stopPropagation() {} });
    }
  }

  function clickNode(el, force) {
    if (!el) throw new Error("clickNode called on missing element");
    if (!force && el.disabled) return false;
    dispatchRoot("click", el);
    return true;
  }

  function clickButton(attr, value) {
    const all = [];
    walkAll(root, n => { if (n.tagName === "BUTTON" && elMatchesAny(n, attr, value)) all.push(n); });
    if (!all.length) throw new Error(`No <button ${attr}="${value || "*"}"> found on current view. HTML snippet: ` + root.innerHTML.slice(0, 500));
    return clickNode(all[0]);
  }

  function openView(view) {
    clickButton("data-bv2-view", view);
  }

  function setField(f, val, opts) {
    const nodes = [];
    walkAll(root, n => { if (n.getAttribute && n.getAttribute("data-bv2-f") === f) nodes.push(n); });
    if (!nodes.length) throw new Error(`No form field data-bv2-f="${f}" on current view!`);
    const kind = (opts && opts.kind) || (nodes[0].tagName === "SELECT" ? "select" : (nodes[0].type || "text").toLowerCase());

    if (kind === "checkbox") {
      const cb = nodes.find(n => n.type === "checkbox") || nodes[0];
      cb.checked = !!val;
      dispatchRoot("change", cb);
      return cb;
    }
    if (kind === "radio") {
      const target = nodes.find(n => String(n.value) === String(val));
      assert.ok(target, `Radio field ${f} has option value ${val} (options: ${nodes.map(n => n.value).join(", ")})`);
      const radioName = target.getAttribute("name") || target.getAttribute("name".toLowerCase()) || "";
      const nameKey = target.attributes.name;
      walkAll(root, n => {
        if (n.type === "radio" && n !== target && nameKey && n.attributes.name === nameKey) n.checked = false;
      });
      target.checked = true;
      dispatchRoot("change", target);
      return target;
    }
    const inp = nodes.find(n => n.type !== "checkbox" && n.type !== "radio") || nodes[0];
    inp.value = String(val);
    dispatchRoot("change", inp);
    return inp;
  }

  function getInputsByAttr(attr) {
    const arr = [];
    walkAll(root, n => { if (n.getAttribute && n.getAttribute(attr) !== null) arr.push(n); });
    return arr;
  }

  function openModals() {
    return bodyEl.children.filter(c => String(c.className || "").includes("bv2-modal-overlay") && c.parentNode === bodyEl);
  }

  function confirmModal(textToType) {
    const modals = openModals();
    assert.ok(modals.length > 0, "Expected a confirmation modal to be open on document.body!");
    const m = modals[modals.length - 1];
    const okBtn = m.querySelector("#bv2ModalOk");
    assert.ok(okBtn, "Modal has #bv2ModalOk button");
    if (textToType !== undefined) {
      const input = m.querySelector("#bv2ModalType");
      assert.ok(input, "Modal has #bv2ModalType text input");
      input.value = String(textToType);
      input.fire("input");
    }
    assert.equal(okBtn.disabled, false, `OK button enabled for typed text ${String(textToType)}`);
    okBtn.fire("click");
  }

  function cancelModal() {
    const modals = openModals();
    if (!modals.length) return;
    const m = modals[modals.length - 1];
    m.querySelector("#bv2ModalCancel").fire("click");
  }

  async function settle(turns = 8) {
    for (let i = 0; i < turns; i++) await new Promise(r => setImmediate(r));
  }

  async function mountFresh() {
    api.mount(root, { api: {}, showToast() {} });
    await settle(10);
  }

  function mainHtml() {
    const area = root.querySelector("#bv2MainArea");
    return area ? area.innerHTML : "";
  }

  function outHtml(slot) {
    const box = root.querySelector("#bv2Out_" + slot);
    return box ? box.innerHTML : "";
  }

  return {
    api, root, context, calls, urlsCalled, downloads,
    clickButton, clickNode, openView, setField, dispatchRoot,
    getInputsByAttr, openModals, confirmModal, cancelModal, settle, mountFresh,
    mainHtml, outHtml, countAction: (a) => calls.filter(c => c.action === a).length,
    lastAction: (a) => calls.slice().reverse().find(c => c.action === a),
    getPending: () => hangingQueue,
    fakeV1Blogger
  };
}

// ============================================================================
// TESTS
// ============================================================================

test("mounts as window.ACTIBloggerV2 without touching window.ACTIBlogger, calls ONLY relative `/api/blogger-v2`, renders 10 tabs with real V2 activeBatch defaults, and mounts all 10 panels", async () => {
  const t = loadApp({
    optionsData: Object.assign({}, DEFAULT_OPTIONS, { activeBatch: "CSA BATCH 19", activeProgram: "CSA" })
  });
  assert.equal(typeof t.context.ACTIBloggerV2.mount, "function");
  assert.equal(typeof t.context.ACTIBloggerV2.unmount, "function");

  await t.mountFresh();

  assert.equal(t.context.ACTIBlogger, t.fakeV1Blogger, "V1 Blogger Automation (`window.ACTIBlogger`) was NOT overwritten");
  assert.ok(t.urlsCalled.length >= 1, "Fetch was called to load options");
  assert.ok(t.urlsCalled.every(u => u === "/api/blogger-v2"), "Every network call went ONLY to relative `/api/blogger-v2`: " + JSON.stringify(t.urlsCalled));

  // 10 phase tab buttons exist:
  for (const key of ["setup", "poster", "phase2", "qr", "results", "emails", "bu", "dates", "phase5", "phase6"]) {
    assert.ok(t.root.querySelector(`[data-bv2-view="${key}"]`), `Tab button ${key} rendered`);
  }
  // Side tools always present on page:
  assert.ok(t.root.querySelector('[data-bv2-run="openRunLog"]'));
  assert.ok(t.root.querySelector('[data-bv2-run="readTab"]'));

  // Verify fields without manual touch follow V2 SETTINGS `activeBatch` ("CSA BATCH 19") from options:
  t.openView("phase2");
  const stGroupSel = t.root.querySelector('select[data-bv2-f="stGroup"]');
  assert.ok(stGroupSel, "Phase 2 group select rendered");
  assert.equal(stGroupSel.value, "CSA BATCH 19", "Group dropdown defaults to V2 `SETTINGS` activeBatch (`CSA BATCH 19`), not the pre-options fallback!");

  // Switch through all 10 views and verify a signature button from each panel renders:
  const signature = {
    setup: "syncSource", poster: "previewPoster", phase2: "previewCreatePages", qr: "previewQr",
    results: "previewResults", emails: "previewEmails", bu: "previewBloggerUpdates",
    dates: "previewDates", phase5: "previewDeleteFailed", phase6: "certCheck"
  };
  for (const [view, btnKey] of Object.entries(signature)) {
    t.openView(view);
    assert.ok(t.root.querySelector(`[data-bv2-run="${btnKey}"]`), `Switching to ${view} renders button ${btnKey}`);
  }

  // Side tools still work after switching views (`switchView` keeps `#bv2ToolsArea` intact):
  t.clickButton("data-bv2-run", "openRunLog");
  await t.settle();
  assert.match(t.outHtml("tlRunLog"), /INIT|RUN LOG/);

  t.api.unmount();
});

test("escapes engine-supplied HTML strings (`<script>` from student names never injected raw) and links use `target=_blank rel=noopener`", async () => {
  const t = loadApp({
    reply(p) {
      if (p.action === "previewPoster") {
        return {
          ok: true, mode: "preview", done: true, summary: { total: 1 },
          message: "Scope preview ok",
          columns: ["FULL NAME", "LIVE URL"],
          rows: [["<script>alert('xss')</script>", "https://acti-passers.com/p/test-page.html"]]
        };
      }
    }
  });
  await t.mountFresh();
  t.openView("poster");
  t.clickButton("data-bv2-run", "previewPoster");
  await t.settle();

  const out = t.outHtml("pPrev");
  assert.ok(out.length > 0, "Preview poster wrote into `outBox('pPrev')` on poster view");
  assert.ok(!out.includes("<script>alert('xss')</script>"), "Unescaped <script> from engine never lands in HTML");
  assert.ok(out.includes("&lt;script&gt;"), "Escaped entity is rendered instead");
  assert.ok(out.includes('rel="noopener noreferrer"'), "External link has rel=noopener noreferrer");
  assert.ok(out.includes('target="_blank"'), "Links open in new tab only on user click");
});

test("FOR BLOGGER List Apply is blocked before Preview and replays the exact previewed group (ignoring dropdown edits after Preview)", async () => {
  const t = loadApp({
    reply(p) {
      if (p.action === "previewForBloggerList") {
        return { ok: true, mode: "preview", done: true, title: "Preview ok", summary: { candidates: 2 }, columns: ["FULL NAME"], rows: [["STUDENT ONE"]] };
      }
      return { ok: true, mode: "done", done: true, summary: { studentsUpdatedInScope: 2 }, message: "Saved to V2 only!" };
    }
  });
  await t.mountFresh();
  t.openView("phase2");

  t.clickButton("data-bv2-run", "applyForBloggerList");
  await t.settle();
  assert.equal(t.countAction("applyForBloggerList"), 0, "Zero apply calls without Preview!");
  assert.match(t.outHtml("stApply"), /Preview first/);

  t.setField("stGroup", "CSA BATCH 19");
  t.clickButton("data-bv2-run", "previewForBloggerList");
  await t.settle();

  const prevCall = t.lastAction("previewForBloggerList");
  assert.equal(prevCall.group, "CSA BATCH 19");
  assert.equal(prevCall.fromSource, false);

  // Change dropdown AFTER Preview to CSA BATCH 18 — Apply must still use CSA BATCH 19!
  t.setField("stGroup", "CSA BATCH 18");
  t.clickButton("data-bv2-run", "applyForBloggerList");
  await t.settle();

  const ap = t.lastAction("applyForBloggerList");
  assert.ok(ap, "applyForBloggerList sent");
  assert.equal(ap.group, "CSA BATCH 19", "Apply used locked preview group, not the later changed dropdown!");
  assert.match(t.outHtml("stApply"), /Saved to V2 only!/);
});

test("Create Pages maps `program: 'ALL'` to `''`, locks previewed `mode` (`DRAFT` vs `LIVE`), and Create Pages modal follows previewed mode", async () => {
  const t = loadApp({
    reply(p) {
      if (p.action === "previewCreatePages") {
        return {
          ok: true, mode: "preview", done: true, title: "Preview Create Pages",
          summary: { willCreate: 3, alreadyHavePageSkip: 1 },
          previewPayload: { group: p.group, program: p.program, allowConsentOverride: p.allowConsentOverride }
        };
      }
      return { ok: true, mode: "done", done: true, title: "Create Pages — DONE", summary: { newlyCreatedPages: 3 } };
    }
  });
  await t.mountFresh();
  t.openView("phase2");

  t.setField("createGroup", "CSA BATCH 19");
  t.setField("createProgram", "ALL");
  t.setField("createMode", "DRAFT", { kind: "radio" });
  t.clickButton("data-bv2-run", "previewCreatePages");
  await t.settle();

  const prev = t.lastAction("previewCreatePages");
  assert.equal(prev.group, "CSA BATCH 19");
  assert.equal(prev.program, "", '`program` sent as empty string (no filter in `scopeFilterFn`), never literal `"ALL"` which matches 0 students!');

  // Change radio to LIVE after Preview — Create Pages uses previewed `DRAFT`!
  t.setField("createMode", "LIVE", { kind: "radio" });
  t.clickButton("data-bv2-run", "createPages");
  await t.settle();
  assert.equal(t.openModals().length, 1, "Confirm modal opened before creating pages");
  assert.ok(t.openModals()[0].innerHTML.includes("DRAFT"), "Modal says DRAFT because that was the Previewed mode");
  t.confirmModal(); // no typed input needed, clicks OK
  await t.settle();

  const created = t.lastAction("createPages");
  assert.ok(created, "createPages action reached `/api/blogger-v2`");
  assert.equal(created.mode, "DRAFT", "Created in previewed DRAFT mode, not LIVE!");
  assert.equal(created.group, "CSA BATCH 19");
});

test("Blogger Updates: `allowStuPhotoFallback` is OFF by default in rendered HTML and payload; `nameSource` defaults to clean reg (`reg`); `STUDENTS` batch `ALL` maps to `batch: ''`", async () => {
  const t = loadApp();
  await t.mountFresh();
  t.openView("bu");

  // Clicking Apply before Preview is blocked locally:
  t.clickButton("data-bv2-run", "applyBloggerUpdates");
  await t.settle();
  assert.equal(t.countAction("applyBloggerUpdates"), 0, "Zero `applyBloggerUpdates` calls without Preview!");
  assert.match(t.outHtml("buRun"), /Preview Blogger Updates first/);

  const cb = t.root.querySelector('input[data-bv2-f="buAllowStuPhotoFallback"]');
  assert.ok(cb, "Found `allowStuPhotoFallback` checkbox in DOM");
  assert.equal(cb.checked, false, "`allowStuPhotoFallback` checkbox is unchecked by default!");
  const checkedByAttr = cb.getAttribute("checked");
  assert.equal(checkedByAttr, null, "`checked` attribute not present in HTML for `buAllowStuPhotoFallback`");

  t.setField("buSource", "STUDENTS");
  t.setField("buBatch", "ALL");
  t.clickButton("data-bv2-run", "previewBloggerUpdates");
  await t.settle();

  let p = t.lastAction("previewBloggerUpdates");
  assert.equal(p.source, "STUDENTS");
  assert.equal(p.allowStuPhotoFallback, false, "Engine receives `allowStuPhotoFallback: false`");
  assert.notEqual(p.nameSource, "16ZF", "`nameSource` defaults to clean registration name (Mary Joy TABARNILLA!), not `16ZF`!");
  assert.equal(p.batch, "", "`batch` sent as `''` (empty = all batches in STUDENTS parser; literal `'ALL'` matches nobody!)");
  assert.equal(p.cleanInnerName, true, "`cleanInnerName` defaults ON");
  assert.equal(p.cleanTitle, true, "`cleanTitle` defaults ON");

  // User explicitly opts in:
  t.setField("buAllowStuPhotoFallback", true, { kind: "checkbox" });
  t.clickButton("data-bv2-run", "previewBloggerUpdates");
  await t.settle();
  assert.equal(t.lastAction("previewBloggerUpdates").allowStuPhotoFallback, true, "Sends true ONLY after user explicitly ticked the opt-in checkbox");

  // For `16ZF` source NEVER send `program: "ALL"` or `"ACTIVE"` (omit `program` when `ACTIVE`):
  t.setField("buSource", "16ZF");
  t.setField("buProgram", "CSA");
  t.clickButton("data-bv2-run", "previewBloggerUpdates");
  await t.settle();
  p = t.lastAction("previewBloggerUpdates");
  assert.equal(p.program, "CSA");
  assert.equal(p.batch, undefined, "`16ZF` source does not pass a batch scope (program-based scope in `parseFrom16zf`)");
});

test("Emails: Send button disabled before preview; FAILED HELD unchecked by default; Send uses server-verified `SEND N` probe + cursor auto-continue; `CFAS` BLOCKED disables Send", async () => {
  let sentChunks = 0;
  const t = loadApp({
    reply(p) {
      if (p.action === "previewEmails") {
        const isCfas = p.program === "CFAS";
        return {
          ok: true, mode: "preview", done: true,
          summary: isCfas ? { readyToSendNow: 0, failedHeldPerStudentOnly: 0, blockedKulangSaDetails: 2 } : { readyToSendNow: 3, failedHeldPerStudentOnly: 2, blockedKulangSaDetails: 1 },
          message: isCfas ? "Lahat BLOCKED — punan ang `EMAIL PROGRAMS` (`CFAS`) details" : "Preview done",
          mailSamples: [{ label: "Sample PASSED", body: "Dear Student, PASSED 90%..." }],
          mailHeldForUi: {
            p: p.program || "", b: p.batch || "",
            baseReadyCount: isCfas ? 0 : 3,
            held: isCfas ? [] : [
              { row: 5, name: "Student Fail A", email: "fail.a@example.com", grade: "62.00%", reason: "FAILED result — held by policy" },
              { row: 8, name: "Student Fail B", email: "fail.b@example.com", grade: "41.00%", reason: "FAILED result — held by policy" }
            ]
          }
        };
      }
      if (p.action === "sendEmails") {
        if (p.typedConfirm === undefined) {
          const n = 3 + (p.selectedFailedRows ? p.selectedFailedRows.length : 0);
          return { ok: false, needConfirmText: true, expectTextForUi: "SEND " + n, error: "Type `SEND " + n + "`" };
        }
        sentChunks++;
        if (!p.cursor) return { ok: true, mode: "progress", done: false, nextCursor: { idx: 2 }, summary: { sentSoFar: 2 } };
        return { ok: true, mode: "done", done: true, title: "Send DONE", summary: { sentTotal: 4 } };
      }
    }
  });
  await t.mountFresh();
  t.openView("emails");

  let mailBtn = t.root.querySelector("#bv2SendMailBtn");
  assert.ok(mailBtn, "Send button exists in emails view");
  assert.equal(mailBtn.disabled, true, "Send button disabled before any email Preview");
  t.clickNode(mailBtn); // real disabled button click -> handler refuses
  await t.settle();
  assert.equal(t.countAction("sendEmails"), 0);

  t.setField("mailProgram", "CSA");
  t.setField("mailBatch", "ALL");
  t.clickButton("data-bv2-run", "previewEmails");
  await t.settle();

  mailBtn = t.root.querySelector("#bv2SendMailBtn");
  assert.equal(mailBtn.disabled, false, "Send button enabled after preview (3 baseReady PASSED)");
  const tick5 = t.root.querySelector('input[data-bv2-mailrow="5"]');
  const tick8 = t.root.querySelector('input[data-bv2-mailrow="8"]');
  assert.ok(tick5 && tick8, "Both FAILED students rendered with tick boxes");
  assert.equal(tick5.checked, false, "FAILED row 5 is HELD (unticked by default)");
  assert.equal(tick8.checked, false, "FAILED row 8 is HELD (unticked by default)");

  // Send with NO ticked FAILED first — modal asks `SEND 3`, Cancel sends ZERO emails:
  t.clickButton("data-bv2-special", "sendEmails");
  await t.settle();
  assert.equal(t.openModals().length, 1, "Send confirmation modal opened");
  assert.ok(t.openModals()[0].innerHTML.includes("SEND 3"), "Modal asks `SEND 3` (3 ready PASSED, 0 unticked FAILED)");
  t.cancelModal();
  await t.settle();
  assert.equal(t.countAction("sendEmails"), 1, "Only the zero-send probe happened before Cancel");
  assert.equal(sentChunks, 0, "Zero actual emails sent on cancel");

  // Tick ONLY FAILED row 5 via real checkbox change event:
  tick5.checked = true;
  t.dispatchRoot("change", tick5);
  await t.settle();

  t.clickButton("data-bv2-special", "sendEmails");
  await t.settle();
  assert.equal(t.openModals().length, 1);
  const m = t.openModals()[0];
  const ok = m.querySelector("#bv2ModalOk");
  const inp = m.querySelector("#bv2ModalType");
  assert.equal(ok.disabled, true, "OK disabled until exact phrase typed");
  inp.value = "SEND 99"; inp.fire("input");
  assert.equal(ok.disabled, true, "Wrong count keeps OK disabled!");
  t.confirmModal("SEND 4");
  await t.settle();

  const realSends = t.calls.filter(c => c.action === "sendEmails" && c.typedConfirm !== undefined);
  assert.equal(realSends.length, 2, "Cursor auto-continue ran chunk 1 and chunk 2");
  assert.deepEqual(JSON.parse(JSON.stringify(realSends[0].selectedFailedRows)), [5], "Only ticked FAILED row 5 in `selectedFailedRows`");
  assert.equal(realSends[0].typedConfirm, "SEND 4");
  assert.deepEqual(JSON.parse(JSON.stringify(realSends[1].cursor)), { idx: 2 }, "Chunk 2 carries `nextCursor` from chunk 1!");
  assert.equal(t.root.querySelector("#bv2SendMailBtn").disabled, true, "After send completes, Send is disabled until fresh Preview");

  // `CFAS` BLOCKED (0 baseReady) disables Send even after preview:
  t.clickButton("data-bv2-pick-mailprog", "CFAS");
  t.clickButton("data-bv2-run", "previewEmails");
  await t.settle();
  assert.equal(t.lastAction("previewEmails").program, "CFAS");
  assert.equal(t.root.querySelector("#bv2SendMailBtn").disabled, true, "Send button DISABLED for CFAS while details are BLOCKED/missing");
});

test("Results Link Import: Preview required first, uses `batch` (never `group`), `passers` default; `mode: all` requires typed `ALL` and sends `confirmAllText: 'ALL'`", async () => {
  const t = loadApp({
    reply(p) {
      if (p.action === "previewResultsLink") {
        return { ok: true, mode: "preview", done: true, summary: { passersFromFile: 2 }, message: "Preview" };
      }
      if (p.action === "importResultsLink") {
        return { ok: true, mode: "done", done: true, summary: { studentsSaved: 2 }, message: "Saved to V2 `STUDENTS`" };
      }
    }
  });
  await t.mountFresh();
  t.openView("results");

  // Apply without Preview refused locally:
  t.clickButton("data-bv2-run", "importResults");
  await t.settle();
  assert.equal(t.countAction("importResultsLink"), 0);

  // Preview with link but `group` must never be sent:
  t.setField("resLink", "https://docs.google.com/spreadsheets/d/RESULTS_SHEET_123/edit");
  t.setField("resProgram", "CSA");
  t.setField("resBatch", "CSA BATCH 18");
  t.clickButton("data-bv2-run", "previewResults");
  await t.settle();

  const prev = t.lastAction("previewResultsLink");
  assert.ok(prev, "previewResultsLink was called");
  assert.equal(prev.link, "https://docs.google.com/spreadsheets/d/RESULTS_SHEET_123/edit");
  assert.equal(prev.batch, "CSA BATCH 18", "Sends `batch` param");
  assert.equal(prev.group, undefined, "Does NOT send `group` (results engine reads `batch`)!");
  assert.equal(prev.mode, "passers", "Default mode is safe `passers` (never marks absent students FAILED)");

  // Switch to `all` mode, preview, then Apply — confirm modal requires `ALL`:
  t.setField("resMode", "all", { kind: "radio" });
  t.clickButton("data-bv2-run", "previewResults");
  await t.settle();
  assert.equal(t.lastAction("previewResultsLink").mode, "all");

  t.clickButton("data-bv2-run", "importResults");
  await t.settle();
  assert.equal(t.countAction("importResultsLink"), 0, "No import call before typing `ALL` in confirm modal!");
  assert.equal(t.openModals().length, 1);
  const ok = t.openModals()[0].querySelector("#bv2ModalOk");
  assert.equal(ok.disabled, true);
  t.confirmModal("ALL");
  await t.settle();

  const imp = t.lastAction("importResultsLink");
  assert.ok(imp, "importResultsLink sent after typing `ALL`");
  assert.equal(imp.confirmAllText, "ALL", "Sends `confirmAllText: 'ALL'` required by engine");
  assert.equal(imp.mode, "all");
  assert.match(t.outHtml("rsImport"), /Saved to V2/);
});

test("Results `all` mode is NOT offered on the `V2 RESULTS` tab pair (always `passers` mode there)", async () => {
  const t = loadApp();
  await t.mountFresh();
  t.openView("results");
  t.setField("resTabProgram", "CSA");
  t.setField("resTabBatch", "CSA BATCH 18");
  t.clickButton("data-bv2-run", "previewResultsTab");
  await t.settle();
  const p = t.lastAction("previewResultsTab");
  assert.equal(p.mode, "passers", "`previewResultsTab` stays `passers` mode");
  assert.equal(p.batch, "CSA BATCH 18");
  assert.equal(p.program, "CSA");
});

test("Dates Update: omits `since` when blank (reads V2 `BLOG DATES`), shows helpful link when blank, auto SINCE+2yr (`validUntil` omitted), and locks `UPDATE N` on `summary.pagesInExactLockedScope`", async () => {
  const t = loadApp({
    reply(p) {
      if (p.action === "previewDates") {
        if (!p.since && !p.pageIdsText) {
          return {
            ok: false, title: "Preview Dates", message: "Blangko pa ang V2 `BLOG DATES` — punan mo muna o maglagay ng `since` sa box!",
            links: [{ label: "Open V2 `BLOG DATES` tab", url: "https://docs.google.com/spreadsheets/d/1xaW06oAS7CbrbIGk-Bkg6EWedyHK3m0l4GSwOUURWVY/edit" }]
          };
        }
        return {
          ok: true, mode: "preview", done: true,
          summary: { pagesInExactLockedScope: 2, sinceTarget: "December 1, 2026", validUntilTarget: "December 1, 2028", willChange: 2 },
          columns: ["PAGE ID"], rows: []
        };
      }
      if (p.action === "applyDates") {
        if (!p.typedConfirm) return { ok: false, needConfirmText: true, error: "Para sa safety, type eksaktong `UPDATE 2` para..." };
        return { ok: true, mode: "done", done: true, title: "Dates updated", summary: { updatedPages: 2 } };
      }
    }
  });
  await t.mountFresh();
  t.openView("dates");

  t.setField("datesBatch", "CSA BATCH 18");
  t.clickButton("data-bv2-run", "previewDates");
  await t.settle();
  const p1 = t.lastAction("previewDates");
  assert.equal(p1.since, undefined, "Blank `since` is omitted from params so engine reads V2 `BLOG DATES`");
  assert.ok(t.outHtml("dPrev").includes("BLOG DATES"), "Displays BLOG DATES guidance/link to user");
  assert.equal(t.datesLockActive, undefined); // (state not exposed — verify via button behavior below)

  // Apply without valid dates lock is refused locally (no applyDates call!):
  t.clickButton("data-bv2-run", "applyDates");
  await t.settle();
  assert.equal(t.countAction("applyDates"), 0, "Apply Dates sends ZERO requests when `datesLock` is null!");

  t.setField("datesSince", "2026-12-01");
  t.clickButton("data-bv2-run", "previewDates");
  await t.settle();
  const p2 = t.lastAction("previewDates");
  assert.equal(p2.since, "2026-12-01");
  assert.equal(p2.validUntil, undefined, "`validUntil` omitted when blank so engine computes `SINCE + 2 years` automatically!");
  assert.equal(p2.until, undefined, "Never sends `until` (engine param is `validUntil`)");

  t.clickButton("data-bv2-run", "applyDates");
  await t.settle();
  assert.equal(t.countAction("applyDates"), 1, "Only the zero-mutation probe ran before user confirms");
  assert.equal(t.openModals().length, 1);
  t.confirmModal("UPDATE 2");
  await t.settle();
  assert.equal(t.lastAction("applyDates").typedConfirm, "UPDATE 2");
  assert.match(t.outHtml("dRun"), /Dates updated/);
});

test("Phase 5 Delete Failed (`group` + `program` + `allowDrafts=false` default) blocks `TRASH 0` from ever opening a modal or applying", async () => {
  const t = loadApp({
    reply(p) {
      if (p.action === "previewDeleteFailed") {
        return {
          ok: true, mode: "preview", done: true,
          summary: { willTrashToTrashBin: 0, draftsSkippedInThisPreview: 2 },
          lockCountForUi: 0, typedPhraseForUi: "TRASH 0", columns: ["Student"], rows: []
        };
      }
      if (p.action === "applyDeleteFailed") {
        return { ok: true, done: true, title: "SHOULD NEVER RUN", summary: {} };
      }
    }
  });
  await t.mountFresh();
  t.openView("phase5");

  // Apply without preview first:
  t.clickButton("data-bv2-run", "applyDeleteFailed");
  await t.settle();
  assert.equal(t.countAction("applyDeleteFailed"), 0);

  t.setField("delFailGroup", "CSA BATCH 18");
  t.clickButton("data-bv2-run", "previewDeleteFailed");
  await t.settle();

  const prevF = t.lastAction("previewDeleteFailed");
  assert.equal(prevF.group, "CSA BATCH 18");
  assert.equal(prevF.program, "", '`delFailProgram` default `ALL` maps to empty string for `planDeleteFailed`');
  assert.equal(prevF.allowDrafts, false, "`allowDrafts` defaults to `false`");

  // Attempt Apply when locked count is 0:
  t.clickButton("data-bv2-run", "applyDeleteFailed");
  await t.settle();
  assert.equal(t.openModals().length, 0, "Does NOT open a `TRASH 0` modal!");
  assert.equal(t.calls.filter(c => c.action === "applyDeleteFailed" && c.typedConfirm !== undefined).length, 0, "ZERO trash applies for `TRASH 0`");
  assert.match(t.outHtml("fRun"), /0 items/);
});

test("Guarded Trash (Phase 5B separate card): refuses blank IDs, verifies IDs via `previewGuardedTrash`, locks exact `TRASH N` from LIVE-only preview, never downloads or opens tabs", async () => {
  const t = loadApp({
    reply(p) {
      if (p.action === "previewGuardedTrash") {
        return {
          ok: true, mode: "preview", done: true,
          summary: { lockedLiveTargets: 1, skippedDraftsOrNotFound: 1 },
          lockCountForUi: 1, typedPhraseForUi: "TRASH 1",
          columns: ["PAGE ID"], rows: []
        };
      }
      if (p.action === "applyGuardedTrash") {
        if (!p.typedConfirm) return { ok: false, needConfirmText: true, error: "Type eksaktong `TRASH 1` para..." };
        return { ok: true, mode: "done", done: true, title: "Guarded Trash DONE (`useTrash=true`)", summary: { movedToBloggerTrash: 1 } };
      }
    }
  });
  await t.mountFresh();
  t.openView("phase5");

  // Blank IDs refused locally:
  t.clickButton("data-bv2-run", "previewGuardedTrash");
  await t.settle();
  assert.equal(t.countAction("previewGuardedTrash"), 0);

  t.setField("guardIdsText", "7503347554170772155, 5312806388103000852");
  t.clickButton("data-bv2-run", "previewGuardedTrash");
  await t.settle();
  assert.equal(t.lastAction("previewGuardedTrash").pageIdsText, "7503347554170772155, 5312806388103000852");

  t.clickButton("data-bv2-run", "applyGuardedTrash");
  await t.settle();
  assert.equal(t.countAction("applyGuardedTrash"), 1, "Only probe sent first");
  t.confirmModal("TRASH 1");
  await t.settle();
  assert.equal(t.lastAction("applyGuardedTrash").typedConfirm, "TRASH 1");
  assert.match(t.outHtml("gRun"), /useTrash=true/);
  assert.equal(t.downloads.length, 0);
});

test("Cert Check & `.xlsx` Download: `ALL` program/batch become `''` (never `'ALL'`), missing-cert passers unticked by default, unticked rows in `excludeRows`, triggers browser download and never opens Google Sheets", async () => {
  const t = loadApp({
    reply(p) {
      if (p.action === "certCheck") {
        return {
          ok: true, mode: "preview", done: true, title: "Cert Check",
          summary: { passersInScope: 3, missingOrForUpdateCert: 1 },
          certPlanUi: {
            summary: { passers: 3, missing: 1 },
            missing: [{ name: "No Cert Student", reason: "no CERT NO." }],
            passers: [
              { row: 10, name: "Ready One", certNumber: "26SA18D0310", hasMissing: false, hasDiff: false },
              { row: 11, name: "Diff Name Student", certNumber: "26SA18D0311", hasMissing: false, hasDiff: true },
              { row: 12, name: "No Cert Student", certNumber: "", hasMissing: true, hasDiff: false }
            ]
          }
        };
      }
      if (p.action === "certExport") {
        return {
          ok: true, isDownload: true, done: true,
          fileName: "Certificate_List_CSA_2026.xlsx",
          mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          base64: Buffer.from("PK\x03\x04mockxlsxbytes").toString("base64"),
          sheetName: "Certificate", columnsInfo: "NAME, CERT. NO.", widthsInfo: "36, 18",
          title: "Cert `.xlsx` ready", message: "Download ready"
        };
      }
    }
  });
  await t.mountFresh();
  t.openView("phase6");

  // Export before Cert Check refused locally:
  t.clickButton("data-bv2-run", "certExport");
  await t.settle();
  assert.equal(t.countAction("certExport"), 0);

  t.setField("certProgram", "ALL");
  t.setField("certBatch", "ALL");
  t.clickButton("data-bv2-run", "certCheck");
  await t.settle();

  const cc = t.lastAction("certCheck");
  assert.equal(cc.program, "", "`certCheck` `program` is `''` for ALL (`computeCertPlan` doesn't treat `'ALL'` as all!)");
  assert.equal(cc.batch, "", "`certCheck` `batch` is `''` for ALL");
  assert.equal(cc.group, undefined, "Does NOT send `group`");

  const r10 = t.root.querySelector('input[data-bv2-certrow="10"]');
  const r11 = t.root.querySelector('input[data-bv2-certrow="11"]');
  const r12 = t.root.querySelector('input[data-bv2-certrow="12"]');
  assert.ok(r10 && r11 && r12, "All 3 passers rendered with tickboxes");
  assert.equal(r10.checked, true, "Ready passer with cert is ticked");
  assert.equal(r11.checked, true, "Passer with name diff is ticked (needs confirmNameDiff or unticking!)");
  assert.equal(r12.checked, false, "Missing-cert passer is UNTICKED by default!");

  // Untick row 11 (name diff) too so `excludeRows` = [11, 12] and `confirmNameDiff` not required:
  r11.checked = false;
  t.dispatchRoot("change", r11);

  t.setField("certKind", "membership", { kind: "radio" });
  t.clickButton("data-bv2-run", "certExport");
  await t.settle();

  const ex = t.lastAction("certExport");
  assert.ok(ex, "`certExport` was called");
  assert.equal(ex.kind, "membership", "Honors `certKind` radio (`membership`)" );
  assert.deepEqual(JSON.parse(JSON.stringify(ex.excludeRows)), [11, 12], "Unticked rows 11 and 12 are in `excludeRows`");
  assert.equal(ex.program, "", "Export uses the Cert Check scope (not form drift)");
  assert.equal(ex.batch, "");

  assert.equal(t.downloads.length, 1, "Triggered exactly ONE browser download");
  assert.equal(t.downloads[0].name, "Certificate_List_CSA_2026.xlsx");
  assert.equal(t.downloads[0].href, "blob:mock-bv2-xlsx");
  // It should also show the "Download ulit" button (re-download from in-memory base64):
  assert.ok(t.outHtml("cExport").includes('data-bv2="redownload"'), "Offers re-download link from saved base64");
  assert.ok(!t.urlsCalled.some(u => /docs\.google\.com/.test(u)), "Never fetches/opens a Google Sheet tab");
});

test("Cert `confirmNameDiff` check: if a ticked passer has `hasDiff: true`, engine refusal surfaces cleanly without silent override", async () => {
  const t = loadApp({
    reply(p) {
      if (p.action === "certCheck") {
        return {
          ok: true, mode: "preview", done: true,
          certPlanUi: { summary: { passers: 1 }, passers: [{ row: 22, name: "Diff Name", certNumber: "26SA18D0399", hasMissing: false, hasDiff: true }] }
        };
      }
      if (p.action === "certExport") {
        return { ok: false, confirmDiffRequired: true, needConfirmNameDiff: true, error: "May `NAME DIFFERENCE` ang naka-tick — i-tick ang Confirm checkbox muna." };
      }
    }
  });
  await t.mountFresh();
  t.openView("phase6");
  t.clickButton("data-bv2-run", "certCheck");
  await t.settle();
  t.clickButton("data-bv2-run", "certExport");
  await t.settle();
  assert.equal(t.downloads.length, 0, "NO download happens when engine says confirmNameDiff is needed");
  assert.match(t.outHtml("cExport"), /NAME DIFFERENCE/);
});

test("Tab Viewer `readTab` sends lowercase `maps`, `search`, 0-based `page`, Prev/Next paging work, and `START HERE` is NOT in viewer dropdown options", async () => {
  const t = loadApp({
    reply(p) {
      if (p.action === "readTab") {
        return {
          ok: true, tab: p.tab, columns: ["KEY", "VALUE"], rows: [["STATUS", "APPROVED"], ["PAGE", String(p.page)]],
          totalMatching: 45, totalRows: 45, page: p.page, pageSize: 30, hasPrev: p.page > 0, hasNext: (p.page + 1) * 30 < 45,
          v2TabUrl: "https://docs.google.com/spreadsheets/d/1xaW06oAS7CbrbIGk-Bkg6EWedyHK3m0l4GSwOUURWVY/edit#gid=1"
        };
      }
    }
  });
  await t.mountFresh();

  const viewerSel = t.root.querySelector('select[data-bv2-f="viewerTab"]');
  assert.ok(viewerSel, "Viewer tab `<select>` rendered in persistent Tools section");
  const optVals = viewerSel.querySelectorAll("option").map(o => o.getAttribute("value"));
  assert.ok(optVals.includes("maps"), "Lowercase `maps` is a viewer option");
  assert.ok(!optVals.includes("START HERE"), "`START HERE` excluded from viewable tabs list");

  // Verify initial search field has empty value (not placeholder text as its value!):
  const searchInp = t.root.querySelector('input[data-bv2-f="viewerSearch"]');
  assert.ok(searchInp);
  assert.equal(searchInp.value, "", "`viewerSearch` input value starts EMPTY (placeholder is separate attribute)");

  t.setField("viewerTab", "maps");
  t.setField("viewerSearch", "ISAT");
  t.clickButton("data-bv2-run", "readTab");
  await t.settle();

  let r = t.lastAction("readTab");
  assert.equal(r.tab, "maps");
  assert.equal(r.search, "ISAT");
  assert.equal(r.page, 0, "0-based page starts at 0");
  assert.ok(t.outHtml("tlTab").includes("Page 1 —"), "Human label shows `Page 1` for page index 0");

  // Next → page 1 (human Page 2); Prev → back to page 0:
  const nextBtn = t.root.querySelector('[data-bv2="tabNext"]');
  assert.ok(nextBtn);
  t.dispatchRoot("click", nextBtn);
  await t.settle();
  assert.equal(t.lastAction("readTab").page, 1);
  assert.ok(t.outHtml("tlTab").includes("Page 2 —"), "Human label shows `Page 2` for 0-based page 1");

  const prevBtn = t.root.querySelector('[data-bv2="tabPrev"]');
  t.dispatchRoot("click", prevBtn);
  await t.settle();
  assert.equal(t.lastAction("readTab").page, 0);
});

test("Sidebar navigation back / hash routing compatibility: `applyOptionsDefaults` never overwrites fields user already touched before options arrived", async () => {
  let resolveOpts;
  const slowOpts = new Promise(r => { resolveOpts = r; });
  const t = loadApp({
    reply(p) {
      if (p.action === "options") return slowOpts.then(v => v);
    }
  });
  t.api.mount(t.root, { api: {}, showToast() {} });
  await t.settle(2);

  // Switch to poster view and pick group "CJB BATCH 05" BEFORE options arrive:
  t.openView("poster");
  t.setField("posterGroup", "CJB BATCH 05");

  // Now options arrive with activeBatch "CSA BATCH 18":
  resolveOpts(DEFAULT_OPTIONS);
  await t.settle(10);

  const pgSel = t.root.querySelector('select[data-bv2-f="posterGroup"]');
  assert.ok(pgSel, "posterGroup select still present after options loaded");
  assert.equal(pgSel.value, "CJB BATCH 05", "User's touched field `posterGroup` was NOT clobbered by `applyOptionsDefaults(true)`!");
  t.api.unmount();
});

test("Missing Vercel env configuration (`missingConfig: true`) shows clear English 4-step setup guide in the UI", async () => {
  const t = loadApp({
    optionsData: {
      ok: false, missingConfig: true,
      error: "Hindi pa naka-set ang BLOGGER_V2_GAS_URL o BLOGGER_V2_GAS_TOKEN sa Vercel environment variables.",
      message: "Kumpletuhin ang deployment setup."
    }
  });
  await t.mountFresh();
  const html = t.root.querySelector("#bv2TopStatus").innerHTML;
  assert.ok(html.includes("BLOGGER_V2_GAS_URL") && html.includes("BLOGGER_V2_GAS_TOKEN"), "Mentions both env var names");
  assert.ok(html.includes("setupWebToken"), "Mentions `setupWebToken` function to run");
  assert.ok(html.includes("Anyone"), "Explains Web App Who has access = Anyone");
});

test("Unmounting Blogger Auto V2 halts cursor-chains immediately and removes root listeners (safe when `app.js` switches to another module)", async () => {
  const t = loadApp({ hangActions: ["previewDates"] });
  await t.mountFresh();
  t.openView("dates");

  t.clickButton("data-bv2-run", "previewDates");
  await new Promise(r => setImmediate(r));

  const pending = t.getPending();
  assert.ok(pending.length === 1, "The slow mock request is currently pending in flight");
  const callsBeforeUnmount = t.calls.length;

  t.api.unmount();
  // Resolve pending chunk with `done:false, nextCursor` — if still mounted, it would chain chunk 2!
  pending.shift()({ ok: true, done: false, nextCursor: { idx: 10 }, title: "Chunk 1", summary: {} });
  await t.settle(10);

  assert.equal(t.calls.length, callsBeforeUnmount, "NO cursor chain continued after `unmount()`!");

  // Simulate clicking buttons on detached old root after unmount:
  const fakeBtn = new FakeEl("button");
  fakeBtn.setAttribute("data-bv2-run", "openRunLog");
  t.dispatchRoot("click", fakeBtn);
  await t.settle();
  assert.equal(t.calls.length, callsBeforeUnmount, "All delegated listeners removed from root on `unmount()`");
});


test("Button-First clean mode: NO prose/notes/Run Log table on mount across all 10 views, output boxes hidden until data arrives, and (i) details popup loads zero network calls", async () => {
  const t = loadApp({});
  await t.mountFresh();

  // Run Log must NOT auto-load on mount (letters/tables only appear when user asks):
  assert.equal(t.countAction("openRunLog"), 0, "Run Log is NOT fetched automatically on page open");
  assert.equal(t.outHtml("tlRunLog"), "", "tlRunLog box stays empty on mount");

  const rootOuts = t.root.querySelectorAll(".bv2-out");
  assert.ok(rootOuts.length >= 9, "Output slots exist for results");
  for (const b of rootOuts) {
    assert.equal(b.innerHTML, "", "Idle result box has no letters");
    assert.ok((b.style && b.style.display === "none") || /display:\s*none/.test(String(b.getAttribute("style") || "")), "Idle result box is hidden (display:none)");
  }

  for (const view of ["setup", "poster", "phase2", "qr", "results", "emails", "bu", "dates", "phase5", "phase6"]) {
    t.openView(view);
    const h = t.mainHtml();
    assert.ok(!h.includes("bv2-note"), view + " has no visible prose notes");
    assert.ok(!h.includes("bv2-panel-title"), view + " has no long panel intro sentences");
  }

  // (i) Details button opens a modal with the full explanation WITHOUT calling the server:
  t.openView("setup");
  const callsBefore = t.calls.length;
  const infoBtn = t.root.querySelector("[data-bv2-help-card]");
  assert.ok(infoBtn, "(i) Details icon button is rendered on cards");
  t.dispatchRoot("click", infoBtn);
  assert.equal(t.calls.length, callsBefore, "Clicking (i) makes ZERO network calls");
  const modals = t.openModals();
  assert.equal(modals.length, 1, "One details modal opened on click");
  assert.ok(modals[0].innerHTML.length > 200, "Details modal shows full explanation on demand");
  assert.ok(modals[0].querySelector("#bv2ModalOk"), "Info modal has Close/OK button");
  modals[0].querySelector("#bv2ModalOk").fire("click");
  assert.equal(t.openModals().length, 0, "Details modal closes cleanly");

  // Data appears ONLY once user clicks a button and data comes back:
  t.clickButton("data-bv2-run", "openRunLog");
  await t.settle();
  assert.equal(t.countAction("openRunLog"), 1, "Run Log fetched once after clicking Run Log");
  assert.ok(t.outHtml("tlRunLog").length > 0, "Run Log data renders in output slot after clicking");
  assert.equal(t.root.querySelector("#bv2Out_tlRunLog").style.display, "block", "Output slot becomes visible when populated");

  t.api.unmount();
});


test("`▶ Start Here` button is in the top bar, guide is OFF on mount (button-first clean idle), and clicking Start Here opens Step 1 on Setup & Sync with zero API calls", async () => {
  const t = loadApp({});
  await t.mountFresh();

  const startBtn = t.root.querySelector("#bv2StartGuideBtn");
  assert.ok(startBtn, "`#bv2StartGuideBtn` Start Here button is rendered");
  assert.equal(startBtn.getAttribute("data-bv2-special"), "startGuide");

  const bar = t.root.querySelector("#bv2GuideBar");
  assert.ok(bar, "`#bv2GuideBar` container exists");
  assert.equal(bar.style.display, "none", "Guide bar stays hidden on mount");
  assert.equal(bar.innerHTML, "", "Guide bar has zero letters when idle");
  assert.equal(t.root.querySelectorAll(".bv2-guide-hl").length, 0, "No buttons highlighted while idle");

  const callsBefore = t.calls.length;
  t.clickButton("data-bv2-special", "startGuide");
  await t.settle(2);

  assert.equal(t.calls.length, callsBefore, "Opening the guide makes ZERO network calls");
  assert.equal(bar.style.display, "block", "Guide bar becomes visible after clicking Start Here");
  assert.match(bar.innerHTML, /Step 1 of 12/, "Shows Step 1 of 12");
  assert.match(bar.innerHTML, /Sync Students &amp; Batches|Sync Students & Batches/, "Shows Step 1 title");

  const activeTab = t.root.querySelector(".bv2-tab.active");
  assert.ok(activeTab && activeTab.getAttribute("data-bv2-view") === "setup", "Opens on `setup` tab");

  const hl = t.root.querySelectorAll(".bv2-guide-hl");
  assert.equal(hl.length, 1, "Exactly one highlighted button on Step 1");
  assert.equal(hl[0].getAttribute("data-bv2-run"), "syncSource", "`Sync SOURCE & PROGRAM` button is highlighted");

  const backBtn = t.root.querySelector('[data-bv2-guide="prev"]');
  assert.ok(backBtn && backBtn.disabled, "Back button is disabled on Step 1");

  t.api.unmount();
});

test("Guide `Next →` walks all 12 steps in workflow order across tabs, highlights the exact buttons, supports `← Back`, and `Done ✓` closes cleanly", async () => {
  const t = loadApp({});
  await t.mountFresh();
  t.clickButton("data-bv2-special", "startGuide");
  await t.settle(2);

  const bar = t.root.querySelector("#bv2GuideBar");
  const expected = [
    { view: "setup", runs: ["syncSource"], special: [], openTab: [] },
    { view: "setup", runs: [], special: [], openTab: ["SCHEDULE"] },
    { view: "poster", runs: ["previewPoster", "buildPoster"], special: [], openTab: [] },
    { view: "poster", runs: ["buildThisWeek"], special: [], openTab: [] },
    { view: "phase2", runs: ["previewForBloggerList", "applyForBloggerList"], special: [], openTab: [] },
    { view: "phase2", runs: ["syncPages"], special: [], openTab: [] },
    { view: "phase2", runs: ["previewCreatePages", "createPages"], special: [], openTab: [] },
    { view: "qr", runs: ["previewQr", "createQr"], special: [], openTab: [] },
    { view: "results", runs: ["previewResults", "importResults"], special: [], openTab: [] },
    { view: "emails", runs: ["previewEmails"], special: [], openTab: [] },
    { view: "emails", runs: [], special: ["sendEmails"], openTab: [] },
    { view: "phase6", runs: ["certCheck", "certExport"], special: [], openTab: [] }
  ];

  const callsBefore = t.calls.length;
  for (let i = 0; i < expected.length; i++) {
    const exp = expected[i];
    assert.match(bar.innerHTML, new RegExp("Step " + (i + 1) + " of 12"), "Step badge matches step " + (i + 1));
    const activeTab = t.root.querySelector(".bv2-tab.active");
    assert.equal(activeTab.getAttribute("data-bv2-view"), exp.view, `Step ${i + 1} is on tab "${exp.view}"`);

    const hl = t.root.querySelectorAll(".bv2-guide-hl");
    assert.equal(hl.length, exp.runs.length + exp.special.length + exp.openTab.length, `Step ${i + 1} highlights exact button count`);
    for (const r of exp.runs) assert.ok(hl.some(n => n.getAttribute("data-bv2-run") === r), `Step ${i + 1} highlights run "${r}"`);
    for (const sp of exp.special) assert.ok(hl.some(n => n.getAttribute("data-bv2-special") === sp), `Step ${i + 1} highlights special "${sp}"`);
    for (const ot of exp.openTab) assert.ok(hl.some(n => n.getAttribute("data-bv2-open-tab") === ot), `Step ${i + 1} highlights open-tab "${ot}"`);

    if (i < expected.length - 1) assert.match(bar.innerHTML, />Next →</, "Next button says Next →");
    else assert.match(bar.innerHTML, />Done ✓</, "Last step button says Done ✓");

    if (i === 7) {
      // Test `← Back` across tabs (Step 8 `qr` → Step 7 `phase2` Create Pages → Step 6 `phase2` Sync Pages), then return to Step 8:
      t.clickButton("data-bv2-guide", "prev");
      assert.match(bar.innerHTML, /Step 7 of 12/, "Back from step 8 goes to step 7");
      assert.ok(t.root.querySelectorAll(".bv2-guide-hl").every(n => ["previewCreatePages", "createPages"].includes(n.getAttribute("data-bv2-run"))));
      t.clickButton("data-bv2-guide", "prev");
      assert.match(bar.innerHTML, /Step 6 of 12/, "Back again goes to step 6");
      t.clickButton("data-bv2-guide", "next");
      t.clickButton("data-bv2-guide", "next");
      assert.match(bar.innerHTML, /Step 8 of 12/, "Two Next clicks return cleanly to step 8");
    }

    t.clickButton("data-bv2-guide", "next");
  }

  // Loop above clicked Next on step 12 — which finishes the guide! (When i===11 loop pressed Done)
  assert.equal(bar.style.display, "none", "Done ✓ closes the guide bar");
  assert.equal(bar.innerHTML, "", "Closed guide bar is empty");
  assert.equal(t.root.querySelectorAll(".bv2-guide-hl").length, 0, "All highlights cleared after Done ✓");
  assert.equal(t.calls.length, callsBefore, "Walking the whole guide makes ZERO engine action calls");
  t.api.unmount();
});

test("Guide follows manual tab clicks on guided tabs, closes cleanly on Close ✕, survives slow options re-render, and resets after unmount/remount", async () => {
  let resolveOpts;
  const slowOpts = new Promise(r => { resolveOpts = r; });
  const t = loadApp({
    reply(p) {
      if (p.action === "options") return slowOpts.then(v => v);
    }
  });
  t.api.mount(t.root, { api: {}, showToast() {} });
  await t.settle(2);

  // Open Start Here BEFORE slow `options` resolves:
  t.clickButton("data-bv2-special", "startGuide");
  assert.match(t.root.querySelector("#bv2GuideBar").innerHTML, /Step 1 of 12/);

  // Async options arrives and re-renders #bv2MainArea — highlights must still be applied!
  resolveOpts(DEFAULT_OPTIONS);
  await t.settle(10);
  const hlAfterOpts = t.root.querySelectorAll(".bv2-guide-hl");
  assert.equal(hlAfterOpts.length, 1, "Highlight re-applied after async options re-render");
  assert.equal(hlAfterOpts[0].getAttribute("data-bv2-run"), "syncSource");

  // Manual tab click on `emails` jumps guide to first emails step (Step 10):
  t.openView("emails");
  assert.match(t.root.querySelector("#bv2GuideBar").innerHTML, /Step 10 of 12/, "Manual click on `emails` tab syncs guide to Step 10");
  assert.ok(t.root.querySelectorAll(".bv2-guide-hl").some(n => n.getAttribute("data-bv2-run") === "previewEmails"));

  // Manual tab click on `bu` (maintenance-only tab not in main sequence): guide bar stays on screen, Next still moves forward in sequence
  t.openView("bu");
  const bar = t.root.querySelector("#bv2GuideBar");
  assert.equal(bar.style.display, "block", "Guide bar stays visible if user peeks at an extra tab");
  assert.equal(t.root.querySelectorAll(".bv2-guide-hl").length, 0, "No foreign-tab highlights shown on peeked tab");

  // Close ✕ turns guide off cleanly:
  t.clickButton("data-bv2-guide", "close");
  assert.equal(bar.style.display, "none");
  assert.equal(t.root.querySelector(".bv2-tab.active").getAttribute("data-bv2-view"), "bu", "Close ✕ does not switch the tab user is on");

  // Unmount and fresh mount -> Start Here is OFF again:
  t.api.unmount();
  await t.mountFresh();
  assert.equal(t.root.querySelector("#bv2GuideBar").style.display, "none", "Fresh mount has guide OFF by default");
  assert.equal(t.root.querySelectorAll(".bv2-guide-hl").length, 0, "No leftover highlight after remount");
  t.api.unmount();
});

test("Retired V1 `Blogger Automation` is hidden from left sidebar & Dashboard shortcut points to Blogger Auto V2, while permission sharing & routes stay intact", async () => {
  const appSrc = fs.readFileSync(path.join(ROOT, "js/app.js"), "utf8");
  const modBloggerLine = appSrc.split("\n").find(l => l.includes('key: "blogger"') && l.includes('label: "Blogger Automation"'));
  assert.ok(modBloggerLine && modBloggerLine.includes("hiddenFromNav: true"), "`blogger` MODULES entry has `hiddenFromNav: true`");

  const modV2Line = appSrc.split("\n").find(l => l.includes('key: "bloggerv2"'));
  assert.ok(modV2Line && !modV2Line.includes("hiddenFromNav"), "`bloggerv2` stays visible in the sidebar");

  assert.ok(appSrc.includes("MODULES.filter(m => !m.hiddenFromNav).forEach(m => {"), "`renderSidebar` skips `hiddenFromNav` entries only");
  assert.ok(appSrc.includes('adminRec.permissions.includes("bloggerv2") || adminRec.permissions.includes("blogger")'), "`blogger` permission still grants `bloggerv2` access");
  assert.ok(appSrc.includes("else if (key === \"blogger\") renderBlogger(content);"), "`#/blogger` direct URL route still works for emergency access (not deleted)");
  assert.ok(!appSrc.includes("onclick=\"appNavigate('blogger')\""), "No Dashboard quick-action button points to V1 Blogger Automation");
  assert.ok(appSrc.includes('onclick="appNavigate(\'bloggerv2\')">Blogger Auto V2</button>'), "Dashboard Quick Actions has a guarded `Blogger Auto V2` shortcut button");
});

// ============================================================================
// NEW FEATURES: Step 1 Pre-Exam Examinee Upload (`setup`) + V2 Email Template Editor (`emails`)
// All network still goes ONLY to relative `"/api/blogger-v2"` (never to Google/Supabase directly).
// ============================================================================

test("Setup `Upload Examinee List (Step 1 — Before Exam)` is the FIRST card with `#bv2ExamFileInput`; Results links to it via `goExamUpload`", async () => {
  const t = loadApp({});
  await t.mountFresh();

  assert.equal(t.mainHtml().includes("bv2-note"), false, "setup stays Button-First clean idle");
  const firstH3 = t.root.querySelector("#bv2MainArea").querySelector("h3");
  assert.ok(firstH3 && /Upload Examinee List/.test(firstH3.textContent || t.mainHtml()), "First card on Setup is Upload Examinee List");
  assert.ok(t.mainHtml().indexOf("Upload Examinee List (Step 1 — Before Exam)") < t.mainHtml().indexOf("Health &amp; Setup") || t.mainHtml().indexOf("Upload Examinee List (Step 1 — Before Exam)") < t.mainHtml().indexOf("Health & Setup"), "Step 1 card comes before Health & Setup");
  assert.ok(t.root.querySelector("#bv2ExamFileInput"), "`#bv2ExamFileInput` file input rendered in Step 1 card");
  assert.equal(t.outHtml("exPrev"), "", "exPrev outBox empty on idle");
  assert.equal(t.outHtml("exApply"), "", "exApply outBox empty on idle");
  assert.equal(t.countAction("previewExamList"), 0, "no exam preview runs on mount");

  t.openView("results");
  assert.ok(!t.mainHtml().includes("bv2-note") && !t.mainHtml().includes("bv2-panel-title"), "results idle clean");
  assert.ok(/post-exam grades/i.test(t.mainHtml()), "Results tab clearly says upload here is post-exam grades");
  const goBtn = t.root.querySelector('[data-bv2-special="goExamUpload"]');
  assert.ok(goBtn, "`goExamUpload` button rendered on Results tab");
  t.clickNode(goBtn);
  await t.settle();

  const activeTab = t.root.querySelector(".bv2-tab.active");
  assert.equal(activeTab && activeTab.getAttribute("data-bv2-view"), "setup", "`goExamUpload` switches to `setup` tab");
  assert.ok(t.root.querySelector("#bv2ExamFileInput"), "Step 1 file input visible after `goExamUpload`");
  t.api.unmount();
});

test("Step 1 Examinee Upload Preview → Save flow: Preview required first, previewHash locked, input change blocks Save, `syncSource` triggers `reapplyExamList`", async () => {
  const t = loadApp({
    reply(p) {
      if (p.action === "previewExamList") {
        return {
          ok: true, mode: "preview", done: true, previewHash: "abc123hashLOCK", sheetName: "CFAS-EXAMLIST",
          sheets: ["PASSED", "CFAS-EXAMLIST"], canApply: true,
          summary: { totalRows: 2, matchedInRegistration: 2, batchesFound: 1 },
          columns: ["Student Name", "Program"], rows: [["MAXENE FLOR O. ABOBO", "CFAS"]], message: "Preview ok — zero writes"
        };
      }
      if (p.action === "applyExamList") {
        return { ok: true, mode: "done", done: true, summary: { totalSaved: 2, studentsAdded: 2 }, message: "Saved 2 examinees to V2" };
      }
      if (p.action === "reapplyExamList") return { ok: true, mode: "done", summary: { reappliedCount: 0 } };
    }
  });
  t.context.FileReader = function () {
    this.readAsDataURL = (file) => {
      this.result = "data:application/octet-stream;base64," + (file.b64 || Buffer.from("dummy").toString("base64"));
      if (this.onload) this.onload();
    };
  };
  await t.mountFresh();

  // Save before Preview is blocked locally (zero `applyExamList` API calls):
  t.clickButton("data-bv2-run", "applyExamList");
  await t.settle();
  assert.equal(t.countAction("applyExamList"), 0, "Save before Preview does NOT call API");
  assert.ok(t.openModals().length === 0, "No confirm modal when Save clicked before Preview");

  // Pick file via `#bv2ExamFileInput` change event:
  const fileInp = t.root.querySelector("#bv2ExamFileInput");
  const rawCsv = "FIRST NAME,LAST NAME,EMAIL ADDRESS,GROUPS\nMAXENE FLOR O.,ABOBO,m@example.com,CFAS BATCH 02\n";
  fileInp.files = [{ name: "CFAS-EXAMLIST.csv", size: rawCsv.length, b64: Buffer.from(rawCsv).toString("base64") }];
  t.dispatchRoot("change", fileInp);
  await t.settle();
  assert.ok(t.root.querySelector("#bv2ExamFileBadge").innerHTML.includes("CFAS-EXAMLIST.csv"), "Chosen filename badge shown");

  t.setField("examUpBatch", "");
  t.setField("examUpDate", "2027-05-20");
  t.clickButton("data-bv2-run", "previewExamList");
  await t.settle();

  assert.equal(t.countAction("previewExamList"), 1, "Preview sent once");
  const pCall = t.lastAction("previewExamList");
  assert.equal(pCall.file.filename, "CFAS-EXAMLIST.csv", "Preview sends `file.filename`");
  assert.ok(typeof pCall.file.base64 === "string" && pCall.file.base64.length > 0, "Preview sends `file.base64`");
  assert.equal(pCall.examDate, "2027-05-20", "Preview passes examDate");
  assert.ok(t.outHtml("exPrev").length > 0, "Preview renders results into `exPrev` slot");

  // Save with valid preview -> confirm modal -> `applyExamList` with exact `previewHash`:
  t.clickButton("data-bv2-run", "applyExamList");
  await t.settle();
  assert.equal(t.openModals().length, 1, "Confirm modal opened after clicking Save with fresh Preview");
  t.confirmModal();
  await t.settle();
  assert.equal(t.countAction("applyExamList"), 1, "`applyExamList` called once after confirm");
  assert.equal(t.lastAction("applyExamList").previewHash, "abc123hashLOCK", "Apply passes exact `previewHash` from Preview");

  // Change an input after Preview -> Save blocked locally again (no new `applyExamList` network call):
  t.setField("examUpDate", "2027-05-21");
  t.clickButton("data-bv2-run", "applyExamList");
  await t.settle();
  assert.equal(t.countAction("applyExamList"), 1, "Changing exam date invalidates Preview lock -> Save blocked");
  assert.ok(/Preview Again|Inputs Changed|changed/i.test(t.outHtml("exApply")), "Explains why Preview Again is needed");

  // Sync SOURCE & PROGRAM also reapplies uploaded GROUPS (step 1 batches survive `Sync`):
  t.clickButton("data-bv2-run", "syncSource");
  await t.settle();
  assert.equal(t.countAction("syncSource"), 1);
  assert.equal(t.countAction("reapplyExamList"), 1, "`syncSource` automatically calls `reapplyExamList` afterwards");

  assert.ok(t.urlsCalled.every(u => u === "/api/blogger-v2"), "All requests go ONLY to `/api/blogger-v2`");
  t.api.unmount();
});

test("Result Emails: clean idle until `Edit / Save Email Templates` clicked; loads from V2, warns on fake `[...]` tokens with 0 writes, saves valid templates/programs/institutes to `/api/blogger-v2`", async () => {
  const setupReply = {
    ok: true,
    templates: { PASSED: { subject: "PASSED Subj from Sheet", body: "PASSED body for [Name] in [Program]" }, FAILED: { subject: "FAILED Subj from Sheet", body: "FAILED body for [Name]" } },
    programs: [
      { program: "CSA", programName: "Certified Accounting System Auditor", examName: "CSA Exam", designation: "CSA", institute: "NCBI", formsLink: "https://forms.gle/csa", membershipEmail: "csa@acti.ph", applicationSubject: "CSA Mem", fbGroupLink: "" },
      { program: "CFAS", programName: "", examName: "", designation: "", institute: "", formsLink: "", membershipEmail: "", applicationSubject: "", fbGroupLink: "" }
    ],
    institutes: [
      { institute: "NCBI", instituteName: "Real NCBI Institute", bankName: "BDO", accountName: "NCBI", accountNumber: "00123" },
      { institute: "IAT", instituteName: "Real IAT Institute", bankName: "BPI", accountName: "IAT", accountNumber: "00456" }
    ],
    programReadiness: [
      { program: "CFAS", programName: "Certified Fundamental Accounting Specialist", exists: true, readyForEmails: false, missingCount: 6, missingFields: ["Program Name", "Exam Name"], missingTokens: ["[Program Name]", "[Exam Name]"] },
      { program: "QB&XA", programName: "QuickBooks ProAdvisor and Xero Advisor", exists: true, readyForEmails: false, missingCount: 6, missingFields: ["Program Name"], missingTokens: ["[Program Name]"] },
      { program: "CSA", programName: "Certified Accounting System Auditor", exists: true, readyForEmails: true, missingCount: 0, missingFields: [], missingTokens: [] }
    ],
    placeholders: [
      { name: "Name", token: "[Name]" }, { name: "First Name", token: "[First Name]" }, { name: "Grade", token: "[Grade]" },
      { name: "Exam Date", token: "[Exam Date]" }, { name: "Result", token: "[Result]" }, { name: "Program", token: "[Program]" },
      { name: "Program Name", token: "[Program Name]" }, { name: "Exam Name", token: "[Exam Name]" }, { name: "Designation", token: "[Designation]" },
      { name: "Forms Link", token: "[Forms Link]" }, { name: "Membership Email", token: "[Membership Email]" },
      { name: "Application Subject", token: "[Application Subject]" }, { name: "FB Group", token: "[FB Group]", optional: true },
      { name: "Institute", token: "[Institute]" }, { name: "Institute Name", token: "[Institute Name]" },
      { name: "Bank Name", token: "[Bank Name]" }, { name: "Account Name", token: "[Account Name]" }, { name: "Account Number", token: "[Account Number]" }
    ]
  };
  const t = loadApp({
    reply(p) {
      if (p.action === "emailSetupRead") return setupReply;
      if (p.action === "emailTemplateSave") return { ok: true, mode: "done", verified: true, templates: p.passed ? { PASSED: p.passed, FAILED: p.failed } : undefined, message: "Saved PASSED & FAILED!" };
      if (p.action === "emailProgramSave") return { ok: true, mode: "done", program: p.program, message: "Program saved" };
      if (p.action === "emailInstituteSave") return { ok: true, mode: "done", institute: p.institute, message: "Institute saved" };
    }
  });
  await t.mountFresh();

  t.openView("emails");
  assert.ok(!t.mainHtml().includes("bv2-note") && !t.mainHtml().includes("bv2-panel-title"), "emails idle clean");
  assert.ok(t.root.querySelector('[data-bv2-special="openEmailTpl"]'), "`Edit / Save Email Templates` button present");
  assert.equal(t.root.querySelector("#bv2EmailTplBox"), null, "Email editor box NOT rendered on idle");
  assert.equal(t.outHtml("emTpl"), "", "`emTpl` outBox empty on idle");
  assert.equal(t.countAction("emailSetupRead"), 0, "no `emailSetupRead` call on mount");

  // Open editor -> calls `emailSetupRead` -> shows editor with PASSED + FAILED templates and 18 chips:
  t.clickButton("data-bv2-special", "openEmailTpl");
  await t.settle();
  assert.equal(t.countAction("emailSetupRead"), 1, "`emailSetupRead` fetched once");
  assert.ok(t.root.querySelector("#bv2EmailTplBox"), "`#bv2EmailTplBox` rendered when editor open");
  assert.equal(t.root.querySelector('[data-bv2-f="etPasSubj"]').value, "PASSED Subj from Sheet", "Live PASSED subject pre-filled from sheet");
  assert.equal(t.root.querySelector('[data-bv2-f="etPasBody"]').value, "PASSED body for [Name] in [Program]", "Live PASSED body pre-filled from sheet");
  assert.equal(t.root.querySelector('[data-bv2-f="etFailSubj"]').value, "FAILED Subj from Sheet", "Live FAILED subject pre-filled");
  assert.equal(t.getInputsByAttr("data-bv2-email-chip").length, 18, "18 clickable placeholder chips rendered");

  // Click inside PASSED Body textarea then click `[Grade]` chip -> token inserted:
  const taPas = t.root.querySelector('[data-bv2-f="etPasBody"]');
  t.dispatchRoot("click", taPas);
  t.clickButton("data-bv2-email-chip", "[Grade]");
  assert.ok(t.root.querySelector('[data-bv2-f="etPasBody"]').value.includes("[Grade]"), "Chip click inserted `[Grade]` into PASSED Body textarea");

  // Fake tokens `[Fee Amount]` and `[Student Name]` -> local warning, ZERO `emailTemplateSave` calls:
  t.setField("etFailBody", "Dear [Student Name], please pay [Fee Amount] soon.");
  t.clickButton("data-bv2-special", "saveEmailTpl");
  await t.settle();
  assert.equal(t.countAction("emailTemplateSave"), 0, "Invalid tokens block `emailTemplateSave` network call");
  assert.ok(t.openModals().length === 0, "No save confirm modal shown for invalid tokens");
  assert.ok(/Student Name/.test(t.outHtml("emTpl")) && /\[Name\]/.test(t.outHtml("emTpl")), "Warns to use `[Name]` instead of `[Student Name]`");
  assert.ok(/Fee Amount/.test(t.outHtml("emTpl")) && /P350|P1,000/.test(t.outHtml("emTpl")), "Explains no `[Fee Amount]` token exists and to write P350/P1,000 directly");

  // Fix templates & save:
  t.setField("etPasBody", "Dear [Name], you passed [Program] on [Exam Date]!");
  t.setField("etFailBody", "Dear [Name], retake fee P350.");
  t.clickButton("data-bv2-special", "saveEmailTpl");
  await t.settle();
  assert.equal(t.openModals().length, 1, "Confirm modal opens on valid Save Email Templates click");
  t.confirmModal();
  await t.settle();
  assert.equal(t.countAction("emailTemplateSave"), 1);
  const saveCall = t.lastAction("emailTemplateSave");
  assert.equal(saveCall.passed.body, "Dear [Name], you passed [Program] on [Exam Date]!");
  assert.equal(saveCall.failed.body, "Dear [Name], retake fee P350.");

  // Programs sub-tab: shows CFAS & QB&XA readiness badges, never invents CFAS values, saves `EMAIL PROGRAMS`:
  t.clickButton("data-email-tpl-tab", "programs");
  await t.settle();
  assert.ok(t.mainHtml().includes("CFAS") && t.mainHtml().includes("QB&amp;XA"), "Programs pane shows CFAS and QB&amp;XA readiness badges");
  const epPnInput = t.root.querySelector('[data-bv2-f="epProgramName"]');
  assert.equal(epPnInput.value, "", "CFAS programName input stays BLANK (never invented!)");
  t.setField("epProgramName", "User Typed Real CFAS Name");
  t.setField("epFormsLink", "https://forms.gle/user-real-cfas");
  t.clickButton("data-bv2-special", "saveEmailProgram");
  await t.settle();
  assert.equal(t.countAction("emailProgramSave"), 1);
  assert.equal(t.lastAction("emailProgramSave").program.program, "CFAS");
  assert.equal(t.lastAction("emailProgramSave").program.programName, "User Typed Real CFAS Name");
  assert.equal(t.lastAction("emailProgramSave").program.examName, "", "unfilled fields saved as typed (empty) — not auto-filled!");

  // Institutes sub-tab: dropdown with `Add new` + 5 fields -> save institute:
  t.clickButton("data-email-tpl-tab", "institutes");
  await t.settle();
  const instSel = t.root.querySelector("#bv2EtInstPick");
  assert.ok(instSel && instSel.querySelector('option[value="__new__"]'), "Institutes dropdown has `Add new` (`__new__`) option");
  t.setField("etInstPick", "__new__");
  t.setField("eiInstitute", "NEWI");
  t.setField("eiBankName", "Landbank");
  t.setField("eiAccountNumber", "00098765");
  t.clickButton("data-bv2-special", "saveEmailInstitute");
  await t.settle();
  assert.equal(t.countAction("emailInstituteSave"), 1);
  assert.equal(t.lastAction("emailInstituteSave").institute.institute, "NEWI");
  assert.equal(t.lastAction("emailInstituteSave").institute.accountNumber, "00098765");

  // Switching away resets editor `open` back to clean Button-First idle:
  t.openView("poster");
  await t.settle();
  t.openView("emails");
  await t.settle();
  assert.equal(t.root.querySelector("#bv2EmailTplBox"), null, "Switching tabs closes email editor -> Button-First idle preserved");
  assert.ok(!t.mainHtml().includes("bv2-note"), "emails still clean idle after roundtrip");

  assert.ok(t.urlsCalled.every(u => u === "/api/blogger-v2"), "Every fetch URL is ONLY `/api/blogger-v2`");
  assert.ok(!t.calls.some(c => JSON.stringify(c).includes("supabase")), "No Supabase action calls from browser");
  t.api.unmount();
});

test("`Download FOR POSTER (.xlsx)` works directly in Step 1 (after EXAM LIST flow) and in `Poster & This Week` — batch dropdown + ALL default, direct browser download + Download again button, no Google Sheet tab opened", async () => {
  const t = loadApp({
    optionsData: Object.assign({}, DEFAULT_OPTIONS, {
      activeBatch: "CFAS BATCH 02",
      groups: ["CFAS BATCH 02", "CFAS BATCH", "NCB BATCH 155"],
      scopesOnStudents: {}
    }),
    reply(p) {
      if (p.action === "downloadForPoster") {
        const b = String(p.batch || "ALL");
        return {
          ok: true, isDownload: true, done: true, mode: "done",
          fileName: "FOR POSTER - " + b + ".xlsx",
          mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          base64: Buffer.from("PK\\x03\\x04mockFORPOSTER_" + b).toString("base64"),
          sheetName: "FOR POSTER",
          columnsInfo: "17 columns A–Q (SOURCE EMAIL → RESULT)",
          title: "FOR POSTER .xlsx Ready — 2 row(s)",
          summary: { rowsExported: 2 },
          message: "Downloaded only FOR POSTER"
        };
      }
    }
  });
  await t.mountFresh();

  // 1) Visible right inside Step 1 on `Setup & Sync` (`setup` view):
  assert.equal(t.root.querySelector(".bv2-tab.active").getAttribute("data-bv2-view"), "setup");
  assert.ok(t.root.querySelector('button[data-bv2-run="downloadForPoster"]'), "`Download FOR POSTER (.xlsx)` button is in Step 1 card on `Setup & Sync`");
  assert.ok(t.root.querySelector('select[data-bv2-f="fpDlBatch"]'), "Batch dropdown (`fpDlBatch`) is present");

  // Default click downloads `ALL`:
  t.clickButton("data-bv2-run", "downloadForPoster");
  await t.settle();
  assert.equal(t.countAction("downloadForPoster"), 1, "downloadForPoster called once");
  assert.equal(t.lastAction("downloadForPoster").batch, "ALL", "Default scope is `ALL` rows on FOR POSTER");
  assert.equal(t.downloads.length, 1, "Triggered exactly ONE browser .xlsx download");
  assert.equal(t.downloads[0].name, "FOR POSTER - ALL.xlsx");
  assert.ok(t.outHtml("fpDlOut").includes("✓ Ready to Download") || t.outHtml("fpDlOut").includes("FOR POSTER - ALL.xlsx"));
  assert.ok(t.outHtml("fpDlOut").includes('data-bv2="redownload"'), "Has `Download again` button for the exact file");

  // Pick specific batch (`CFAS BATCH 02`) — sends `batch` cleanly:
  t.setField("fpDlBatch", "CFAS BATCH 02");
  t.clickButton("data-bv2-run", "downloadForPoster");
  await t.settle();
  assert.equal(t.countAction("downloadForPoster"), 2);
  assert.equal(t.lastAction("downloadForPoster").batch, "CFAS BATCH 02", "Sends selected batch filter to server");

  // 2) Also present on `Poster & This Week` (`poster` view) `FOR POSTER` card:
  t.openView("poster");
  await t.settle();
  assert.ok(t.root.querySelector('button[data-bv2-run="downloadForPoster"]'), "`Download FOR POSTER (.xlsx)` button is also in `Poster & This Week` `FOR POSTER` card");
  t.clickButton("data-bv2-run", "downloadForPoster");
  await t.settle();
  assert.equal(t.countAction("downloadForPoster"), 3);
  assert.equal(t.downloads.length, 3);

  assert.ok(t.urlsCalled.every(u => u === "/api/blogger-v2"), "Every browser request goes ONLY to `/api/blogger-v2`");
  assert.ok(!t.urlsCalled.some(u => /docs\\.google\\.com|script\\.google\\.com/.test(u)), "Download NEVER opens a Google Sheet tab in browser");
  t.api.unmount();
});

test("`Download FOR POSTER (.xlsx)` shows clean read-only message (and triggers NO browser download) when `FOR POSTER` is still empty", async () => {
  const t = loadApp({
    reply(p) {
      if (p.action === "downloadForPoster") {
        return {
          ok: false, done: true, mode: "done",
          title: "FOR POSTER is still empty — 0 rows",
          summary: { rowsExported: 0, totalOnForPoster: 0 },
          error: "V2 `FOR POSTER` still has **0 examinee rows**. Upload your EXAM LIST first in **Upload Examinee List (Step 1)** above (**Save Examinee List to V2**).",
          message: "Read-only: nothing was changed."
        };
      }
    }
  });
  await t.mountFresh();
  t.clickButton("data-bv2-run", "downloadForPoster");
  await t.settle();
  assert.equal(t.countAction("downloadForPoster"), 1);
  assert.equal(t.downloads.length, 0, "Zero downloads when FOR POSTER is empty");
  assert.match(t.outHtml("fpDlOut"), /FOR POSTER is still empty|Upload your EXAM LIST/);
  t.api.unmount();
});
