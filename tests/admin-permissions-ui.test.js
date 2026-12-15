/* The "Select all" / "Deselect all" buttons above the menu checkboxes of the
   Add Admin window and of the Edit Permissions window, and the Admin Controls
   table (one row per e-mail, the three buttons on one line).

   js/app.js is loaded in a vm with the smallest browser that can run it.
   Run with:  node --test tests/*.test.js */

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");

function loadApp() {
  let src = fs.readFileSync(path.join(ROOT, "js/app.js"), "utf8");
  src = src.replace(/^import \{ api \} from "\.\/apiClient\.js";\s*$/m, "const api = globalThis.__api;");
  src = src.replace(/^window\.addEventListener\("hashchange"[^\n]*\n/m, "");
  src = src.replace(/initApp\(\)\.catch\([^\n]*\);\s*$/, "");
  src += `
;globalThis.__exports = {
  MODULES, renderAdmin, appOpenAdminModal, appEditAdminModal,
  appSetAllPerms, appSaveNewAdmin, appSaveAdminPerms, appDeleteAdmin,
  renderModule, renderSidebar, renderApplicationDashboard, hashToModule, moduleToHash, hasModuleAccess,
  setState: (s) => { state = s; }, getState: () => state, setCurrentUser: (u) => { currentUser = u; }
};
`;

  /* The smallest DOM: nodes by id, the checkboxes of the open window read from
     its HTML, and an api that only remembers what was sent. */
  const nodes = new Map();
  const boxes = { admPerm: [], editAdmPerm: [] };
  const alerts = [];
  const calls = [];
  let modal = null;
  const dom = { boxes, alerts, calls, get modal() { return modal; } };

  function node(id) {
    if (!nodes.has(id)) {
      const n = {
        id, innerHTML: "", value: "", disabled: false, hidden: false, style: {}, className: "",
        classList: { add() {}, remove() {}, toggle() {} },
        children: [],
        appendChild(child) {
          this.children.push(child);
          if (this.id === "modals") openModal(child);
          return child;
        },
        remove() {},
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

  function readBoxes(name) {
    const html = modal ? modal.innerHTML : "";
    const re = new RegExp(`<input type="checkbox" name="${name}" value="([^"]+)"([^>]*)>`, "g");
    const found = [];
    let m;
    while ((m = re.exec(html))) found.push({ value: m[1], checked: /\bchecked\b/.test(m[2]) });
    return found;
  }

  function openModal(child) {
    modal = child;
    boxes.admPerm = readBoxes("admPerm");
    boxes.editAdmPerm = readBoxes("editAdmPerm");
    for (const id of ["admName", "admEmail", "admSaveBtn", "editAdmName", "editAdmEmail"]) nodes.delete(id);
  }

  const context = {
    console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { sendBeacon: () => false },
    fetch: async () => { throw new Error("no network"); },
    alert: (m) => alerts.push(String(m)),
    confirm: () => true,
    document: {
      querySelector: (sel) => (sel === ".modal-overlay" ? (modal || node("none")) : node(sel.startsWith("#") ? sel.slice(1) : sel)),
      querySelectorAll: (sel) => {
        const m = sel.match(/^input\[name="(\w+)"\](:checked)?$/);
        if (!m) return [];
        return boxes[m[1]].filter(cb => !m[2] || cb.checked);
      },
      createElement: () => node("created-" + nodes.size),
      addEventListener() {}, body: node("body"), cookie: ""
    },
    __api: {
      addAdmin: async (email, name) => { calls.push(["add", email, name]); return { id: "a9", email, name }; },
      editAdmin: async (id, updates) => { calls.push(["edit", id, updates]); return { id, ...updates }; },
      deleteAdmin: async (id) => { calls.push(["delete", id]); return true; },
      listAdminsStrict: async () => { calls.push(["list"]); return []; }
    }
  };
  context.window = context;
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(src, context);

  dom.app = context.__exports;
  dom.app.setCurrentUser({ id: "u0", email: "actinst.admin@gmail.com", role: "admin" });
  return dom;
}

const checked = (list) => list.filter(cb => cb.checked).map(cb => cb.value);
/* arrays and objects made inside the vm have the vm's prototypes: compare plain copies */
const plain = (value) => JSON.parse(JSON.stringify(value));
const emptyState = (extra = {}) => ({
  users: [], admins: [], sessions: [], audit: [], notifications: [], employees: [], removedStaff: [], ...extra
});
/* the two buttons, in the order they are written */
const toggleLabels = (html, name) => {
  const re = new RegExp(`onclick="appSetAllPerms\\('${name}', (?:true|false)\\)"[^>]*>([^<]+)</button>`, "g");
  return [...html.matchAll(re)].map(m => m[1]);
};

test("Add Admin: Select all and Deselect all sit above the menu checkboxes", () => {
  const dom = loadApp();
  const { app, boxes } = dom;
  app.appOpenAdminModal();

  const html = dom.modal.innerHTML;
  assert.deepEqual(toggleLabels(html, "admPerm"), ["Select all", "Deselect all"]);
  assert.match(html, /<button type="button" class="perm-toggle"/);
  assert.ok(html.indexOf("Select all") < html.indexOf("Deselect all"), "Select all comes first");
  assert.ok(html.indexOf("Deselect all") < html.indexOf('name="admPerm"'), "the buttons are above the checkboxes");
  assert.match(html, /<div class="perm-header">/);

  // a new admin starts with every menu ticked
  assert.equal(boxes.admPerm.length, app.MODULES.length);
  assert.equal(checked(boxes.admPerm).length, app.MODULES.length);
});

test("Add Admin: Deselect all clears every box, Select all fills them again", () => {
  const dom = loadApp();
  const { app, boxes } = dom;
  app.appOpenAdminModal();

  app.appSetAllPerms("admPerm", false);
  assert.equal(checked(boxes.admPerm).length, 0);

  app.appSetAllPerms("admPerm", true);
  assert.equal(checked(boxes.admPerm).length, app.MODULES.length);
});

test("Add Admin: a box unticked by hand is filled by Select all, without touching the others", () => {
  const dom = loadApp();
  const { app, boxes } = dom;
  app.appOpenAdminModal();

  boxes.admPerm[4].checked = false;
  boxes.admPerm[7].checked = false;
  app.appSetAllPerms("admPerm", true);
  assert.equal(checked(boxes.admPerm).length, app.MODULES.length);

  app.appSetAllPerms("admPerm", false);
  assert.equal(checked(boxes.admPerm).length, 0);
});

test("Add Admin: only the ticked menus are saved", async () => {
  const dom = loadApp();
  const { app, boxes, node, calls, alerts } = dom;
  app.setState(emptyState());
  app.appOpenAdminModal();
  node("admName").value = "Princess Monica";
  node("admEmail").value = "actimonica.ph@gmail.com";

  app.appSetAllPerms("admPerm", false); // Deselect all
  boxes.admPerm.find(cb => cb.value === "dashboard").checked = true;
  boxes.admPerm.find(cb => cb.value === "studentconcerns").checked = true;
  await app.appSaveNewAdmin();

  assert.deepEqual(alerts, []);
  const edit = calls.find(c => c[0] === "edit");
  assert.deepEqual(plain(edit[2].permissions), ["dashboard", "studentconcerns"]);
});

test("Edit Permissions: the buttons start from what the admin has, then toggle both ways", () => {
  const dom = loadApp();
  const { app, boxes } = dom;
  app.setState(emptyState({
    admins: [{ id: "a7", email: "actimonica.ph@gmail.com", name: "Princess Monica", status: "active", permissions: ["dashboard", "studentconcerns"] }]
  }));
  app.appEditAdminModal("a7");

  assert.deepEqual(toggleLabels(dom.modal.innerHTML, "editAdmPerm"), ["Select all", "Deselect all"]);
  assert.equal(boxes.editAdmPerm.length, app.MODULES.length);
  assert.deepEqual(checked(boxes.editAdmPerm), ["dashboard", "studentconcerns"]);

  app.appSetAllPerms("editAdmPerm", true);
  assert.equal(checked(boxes.editAdmPerm).length, app.MODULES.length);

  app.appSetAllPerms("editAdmPerm", false);
  assert.equal(checked(boxes.editAdmPerm).length, 0);
});

test("Edit Permissions: an admin with every menu can be cleared and filled", () => {
  const dom = loadApp();
  const { app, boxes } = dom;
  app.setState(emptyState({
    admins: [{ id: "a8", email: "actianj@gmail.com", name: "Angelina", status: "active", permissions: app.MODULES.map(m => m.key) }]
  }));
  app.appEditAdminModal("a8");
  assert.equal(checked(boxes.editAdmPerm).length, app.MODULES.length);

  app.appSetAllPerms("editAdmPerm", false);
  assert.equal(checked(boxes.editAdmPerm).length, 0);
  app.appSetAllPerms("editAdmPerm", true);
  assert.equal(checked(boxes.editAdmPerm).length, app.MODULES.length);
});

test("Edit Permissions: Select all then Save gives the admin every menu", async () => {
  const dom = loadApp();
  const { app, node, calls, alerts } = dom;
  const admin = { id: "a7", email: "actimonica.ph@gmail.com", name: "Princess Monica", status: "active", permissions: ["dashboard"] };
  app.setState(emptyState({ admins: [admin] }));
  app.appEditAdminModal("a7");
  node("editAdmName").value = "Princess Monica M. Manipon";

  app.appSetAllPerms("editAdmPerm", true);
  await app.appSaveAdminPerms("a7");

  assert.deepEqual(alerts, []);
  const edit = calls.find(c => c[0] === "edit");
  assert.equal(edit[1], "a7");
  assert.equal(edit[2].permissions.length, app.MODULES.length);
  assert.equal(admin.permissions.length, app.MODULES.length);
});

test("Edit Permissions: Deselect all then Save takes every menu away", async () => {
  const dom = loadApp();
  const { app, calls, alerts } = dom;
  const admin = { id: "a7", email: "actimonica.ph@gmail.com", name: "Princess Monica", status: "active", permissions: ["dashboard", "leave"] };
  app.setState(emptyState({ admins: [admin] }));
  app.appEditAdminModal("a7");

  app.appSetAllPerms("editAdmPerm", false);
  await app.appSaveAdminPerms("a7");

  assert.deepEqual(alerts, []);
  assert.deepEqual(plain(calls.find(c => c[0] === "edit")[2].permissions), []);
  assert.deepEqual(plain(admin.permissions), []);
});

test("the two lists do not touch each other", () => {
  const dom = loadApp();
  const { app, boxes } = dom;
  app.setState(emptyState({
    admins: [{ id: "a7", email: "actimonica.ph@gmail.com", name: "Princess Monica", status: "active", permissions: ["dashboard"] }]
  }));
  app.appOpenAdminModal();
  app.appEditAdminModal("a7");

  app.appSetAllPerms("admPerm", false);
  assert.equal(checked(boxes.admPerm).length, 0);
  assert.deepEqual(checked(boxes.editAdmPerm), ["dashboard"]);

  app.appSetAllPerms("editAdmPerm", true);
  assert.equal(checked(boxes.admPerm).length, 0);
  assert.equal(checked(boxes.editAdmPerm).length, app.MODULES.length);

  assert.doesNotThrow(() => app.appSetAllPerms("somethingElse", true));
});

test("Admin Controls: one row per e-mail, three buttons in one row", () => {
  const dom = loadApp();
  const { app, node } = dom;
  app.setState(emptyState({
    admins: [
      { id: "a20", email: "actimonica.ph@gmail.com", name: "Princess Monica M. Manipon", status: "active", permissions: ["dashboard"], createdAt: "2026-12-04T09:10:51Z" },
      { id: "a21", email: "ACTIMONICA.PH@gmail.com", name: "Princess Monica M. Manipon", status: "active", permissions: ["dashboard"], createdAt: "2026-12-04T09:10:50Z" },
      { id: "a0", email: "actinst.admin@gmail.com", name: "ACTI Admin", status: "active", permissions: ["*"], createdAt: "2026-12-03T12:38:49Z" }
    ],
    users: [{ id: "u0", email: "actinst.admin@gmail.com", name: "ACTI Admin", role: "admin", status: "active" }]
  }));

  app.renderAdmin(node("appContent"));
  const rows = node("adminList").innerHTML.split("<tr>").slice(1);
  assert.equal(rows.length, 2, "the doubled e-mail is one row");
  assert.equal(rows.filter(r => r.includes("actimonica.ph@gmail.com")).length, 1);
  assert.equal(rows.filter(r => r.includes("admin-actions-row")).length, 1, "only the staff admin has buttons");

  const actions = rows.find(r => r.includes("admin-actions-row"));
  assert.match(actions, /<div class="admin-actions-row">\s*<button[^>]*>Block<\/button>\s*<button[^>]*>Edit Perms<\/button>\s*<button[^>]*>Delete<\/button>\s*<\/div>/);
  assert.match(actions, /appBlockAdmin\('a20', true\)/, "the row keeps the first record of the e-mail");
});

test("Admin Controls: Delete takes every record of the e-mail out of the page", async () => {
  const dom = loadApp();
  const { app, node, calls } = dom;
  app.setState(emptyState({
    admins: [
      { id: "a20", email: "actimonica.ph@gmail.com", name: "Princess Monica", status: "active", permissions: [] },
      { id: "a21", email: "actimonica.ph@gmail.com", name: "Princess Monica", status: "active", permissions: [] }
    ],
    users: [
      { id: "u20", email: "actimonica.ph@gmail.com", name: "Princess Monica", role: "admin", status: "active" },
      { id: "u21", email: "actimonica.ph@gmail.com", name: "Princess Monica", role: "admin", status: "active" }
    ]
  }));

  await app.appDeleteAdmin("a20");

  assert.deepEqual(plain(calls.filter(c => c[0] === "delete")), [["delete", "a20"]]);
  assert.deepEqual(plain(app.getState().admins), []);
  assert.deepEqual(plain(app.getState().users), []);
  assert.equal(node("adminList").innerHTML.includes("actimonica.ph@gmail.com"), false);
});

test('Exam and Membership Application menus route to honest dashboard placeholders and are permissioned', () => {
  const dom = loadApp(); const app = dom.app;
  assert.deepEqual(plain(app.MODULES.filter(m => ['examapplication','membershipapplication'].includes(m.key)).map(m => [m.label,m.hash])), [['Exam Application','#/examapplication'],['Membership Application','#/membershipapplication']]);
  assert.equal(app.hashToModule('#/examapplication'), 'examapplication');
  assert.equal(app.hashToModule('#/exam-application'), 'examapplication');
  assert.equal(app.moduleToHash('membershipapplication'), '#/membershipapplication');
  app.renderSidebar();
  assert.ok(dom.node('navList').children.some(li => li.children.some(a => a.getAttribute('data-module') === 'examapplication')));
  app.renderModule('examapplication');
  assert.match(dom.node('appContent').innerHTML, /Exam Application Dashboard/);
  assert.match(dom.node('appContent').innerHTML, /Coming soon/);
  assert.match(dom.node('appContent').innerHTML, /No application records or counts are displayed/);
  app.renderModule('membershipapplication');
  assert.match(dom.node('appContent').innerHTML, /Membership Application Dashboard/);
  assert.match(dom.node('appContent').innerHTML, /Phase 2\.5 membership-link email/);
  const staticHtml = fs.readFileSync(path.join(ROOT, 'dashboard.html'), 'utf8');
  assert.match(staticHtml, /data-module="examapplication" href="#\/examapplication"/);
  assert.match(staticHtml, /data-module="membershipapplication" href="#\/membershipapplication"/);
  app.setCurrentUser({id:'s1',email:'staff@example.com',role:'staff'});
  app.setState(emptyState());
  assert.equal(app.hasModuleAccess('examapplication'), false);
  assert.equal(app.hasModuleAccess('membershipapplication'), false);
  app.setCurrentUser({id:'a1',email:'admin@example.com',role:'admin'});
  app.setState(emptyState({admins:[{id:'a1',email:'admin@example.com',role:'admin',permissions:['dashboard','examapplication']}]}));
  assert.equal(app.hasModuleAccess('examapplication'), true);
  assert.equal(app.hasModuleAccess('membershipapplication'), false);
});
