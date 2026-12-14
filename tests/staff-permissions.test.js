/* Who may change the staff list behind "Total Leave per Employee": the Super
   Admins only.  Run with:  node --test tests/*.test.js

   The direct endpoints (/api/data/employees, /api/data/removedStaff) and the
   full sync (/api/sync) are both checked, because the browser saves through
   the sync. What another account may still do is read, enroll a new staff
   member and save a leave balance (the Manager approves a proposal). */

const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");

const ROOT = path.join(__dirname, "..");

/* The store writes db.json into the working directory: keep that out of the repo */
const WORK_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cc-staff-test-"));
process.chdir(WORK_DIR);

const FILES = ["api/_supabase.js", "api/_store.js", "api/_lib.js", "api/data.js", "api/sync.js"]
  .map(p => path.join(ROOT, p));
const ENV_KEYS = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_TABLE"];

const SUPER = "s0";  // actinst.admin@gmail.com (seed user u0)
const OTHER = "s2";  // a plain admin account

function load() {
  for (const file of FILES) delete require.cache[require.resolve(file)];
  for (const key of ENV_KEYS) delete process.env[key];
  return {
    store: require(path.join(ROOT, "api/_store.js")),
    data: require(path.join(ROOT, "api/data.js")),
    sync: require(path.join(ROOT, "api/sync.js"))
  };
}

function makeRes() {
  const res = { statusCode: 200, headers: {}, body: "", ended: false };
  res.setHeader = (name, value) => { res.headers[String(name).toLowerCase()] = value; };
  res.writeHead = (code, headers) => { res.statusCode = code; Object.assign(res.headers, headers || {}); };
  res.end = (chunk) => {
    if (chunk !== undefined && chunk !== null) res.body += Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
    res.ended = true;
  };
  return res;
}

async function call(handler, method, url, sid, body) {
  const req = Readable.from([Buffer.from(JSON.stringify(body === undefined ? {} : body), "utf8")]);
  req.method = method;
  req.url = url;
  req.headers = { cookie: sid ? `cc_sid=${sid}` : "", "content-type": "application/json" };
  const res = makeRes();
  await handler(req, res);
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
}

/* A fresh database with two Super Admins (the seed) and one plain admin */
async function setup() {
  const m = load();
  await m.store.create("users", { id: "u2", email: "angie@gmail.com", name: "Angelina A. Aquino", role: "admin", status: "active" });
  await m.store.create("sessions", { id: SUPER, userId: "u0", email: "actinst.admin@gmail.com", authMethod: "google-oauth" });
  await m.store.create("sessions", { id: OTHER, userId: "u2", email: "angie@gmail.com" , authMethod: "google-oauth" });
  return m;
}

const STAFF = {
  id: "e20",
  name: "Marissa R. Visitacion",
  email: "marissavisitacion822@gmail.com",
  designation: "Admin Staff",
  contactNumber: "9287701217",
  status: "Probationary",
  joinDate: "2026-08-03",
  contractStartDate: "2026-08-03",
  permanentDate: "2026-08-03",
  type: "staff",
  leaveBalance: 0,
  annualEntitlement: 5,
  enrolled: true
};

beforeEach(() => {
  fs.rmSync(path.join(WORK_DIR, "db.json"), { force: true });
});

/* ---------- /api/data ---------- */

test("without a session nothing can be changed", async () => {
  const m = load();
  const res = await call(m.data, "PUT", "/api/data/employees/e0", "", { name: "Someone" });
  assert.equal(res.status, 401);
});

test("a Super Admin edits and deletes a staff member", async () => {
  const m = await setup();
  const created = await call(m.data, "POST", "/api/data/employees", SUPER, { ...STAFF });
  assert.equal(created.status, 200);

  const edited = await call(m.data, "PUT", "/api/data/employees/e20", SUPER, { name: "Marissa Visitacion", status: "Regular" });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.item.name, "Marissa Visitacion");
  assert.equal((await m.store.get("employees", "e20")).status, "Regular");

  const deleted = await call(m.data, "DELETE", "/api/data/employees/e20", SUPER);
  assert.equal(deleted.status, 200);
  assert.equal(await m.store.get("employees", "e20"), null);
});

test("anyone else may read and enroll, but not edit or delete a staff member", async () => {
  const m = await setup();
  const list = await call(m.data, "GET", "/api/data/employees", OTHER);
  assert.equal(list.status, 200);
  assert.equal(list.body.items.length, m.store.SEED.employees.length); // built-ins plus the shared active staff roster
  assert.ok(list.body.items.some(employee => employee.email === "actianj@gmail.com"));

  const created = await call(m.data, "POST", "/api/data/employees", OTHER, { ...STAFF });
  assert.equal(created.status, 200);

  const edited = await call(m.data, "PUT", "/api/data/employees/e20", OTHER, { name: "Somebody Else" });
  assert.equal(edited.status, 403);
  assert.match(edited.body.error, /Super Admin/);
  assert.equal((await m.store.get("employees", "e20")).name, STAFF.name);

  const deleted = await call(m.data, "DELETE", "/api/data/employees/e20", OTHER);
  assert.equal(deleted.status, 403);
  assert.ok(await m.store.get("employees", "e20"), "the staff member is still there");

  // the built-in admin accounts are protected the same way
  assert.equal((await call(m.data, "DELETE", "/api/data/employees/e0", OTHER)).status, 403);
});

test("the removed-staff list is written by a Super Admin only", async () => {
  const m = await setup();
  const entry = { id: "e20", email: STAFF.email, removedAt: "2026-12-04T00:00:00.000Z" };

  for (const [method, url, body] of [
    ["POST", "/api/data/removedStaff", entry],
    ["PUT", "/api/data/removedStaff/e20", entry],
    ["DELETE", "/api/data/removedStaff/e20", undefined]
  ]) {
    const refused = await call(m.data, method, url, OTHER, body);
    assert.equal(refused.status, 403, `${method} ${url}`);
    assert.match(refused.body.error, /Super Admin/);
  }
  assert.deepEqual(await m.store.list("removedStaff"), []);

  const allowed = await call(m.data, "POST", "/api/data/removedStaff", SUPER, entry);
  assert.equal(allowed.status, 200);
  assert.equal((await m.store.list("removedStaff")).length, 1);
});

/* ---------- /api/sync ---------- */

async function sync(m, sid, collections) {
  return call(m.sync, "POST", "/api/sync", sid, { collections });
}

test("sync: a Super Admin may add, rename and remove staff", async () => {
  const m = await setup();
  const added = await sync(m, SUPER, { employees: [STAFF, ...(await m.store.list("employees"))] });
  assert.equal(added.status, 200);
  assert.equal(added.body.results.employees.ok, true);

  const renamed = await sync(m, SUPER, { employees: [{ ...STAFF, name: "Marissa Visitacion" }, ...(await m.store.list("employees")).filter(e => e.id !== "e20")] });
  assert.equal(renamed.body.results.employees.ok, true);
  assert.equal((await m.store.get("employees", "e20")).name, "Marissa Visitacion");

  const removed = await sync(m, SUPER, { employees: (await m.store.list("employees")).filter(e => e.id !== "e20"), removedStaff: [{ id: STAFF.email, email: STAFF.email }] });
  assert.equal(removed.status, 200);
  assert.equal(await m.store.get("employees", "e20"), null);
  assert.equal((await m.store.list("removedStaff")).length, 1);
});

test("sync: anyone else cannot add, rename or remove a staff member", async () => {
  const m = await setup();
  await m.store.create("employees", { ...STAFF });
  const stored = await m.store.list("employees");
  const withStaff = rows => rows.map(row => (row.id === "e20" ? { ...row } : row));

  const cases = {
    "adding a staff member": [...stored, { ...STAFF, id: "e21", email: "new@gmail.com" }],
    "editing a staff member": withStaff(stored).map(row => (row.id === "e20" ? { ...row, designation: "Manager" } : row)),
    "deleting a staff member": stored.filter(row => row.id !== "e20")
  };
  for (const [change, employees] of Object.entries(cases)) {
    const res = await sync(m, OTHER, { employees });
    assert.equal(res.status, 207, change);
    assert.equal(res.body.results.employees.ok, false, change);
    assert.match(res.body.results.employees.error, /Only a Super Admin can edit or delete staff/);
    assert.match(res.body.results.employees.error, new RegExp(change));
    assert.deepEqual(await m.store.list("employees"), stored, `${change}: the staff list is untouched`);
  }
});

test("sync: anyone else may still save a leave balance (a Manager approval)", async () => {
  const m = await setup();
  await m.store.create("employees", { ...STAFF });
  const employees = (await m.store.list("employees")).map(row => (row.id === "e20" ? { ...row, leaveBalance: 3 } : row));

  const res = await sync(m, OTHER, { employees, balanceAdjustments: [{ id: "adj_1", employeeId: "e20", requestedBalance: 3, status: "approved" }] });
  assert.equal(res.status, 200);
  assert.equal(res.body.results.employees.ok, true);
  assert.equal((await m.store.get("employees", "e20")).leaveBalance, 3);
  assert.equal((await m.store.list("balanceAdjustments")).length, 1);
});

test("sync: anyone else cannot change the removed-staff list; other collections still sync", async () => {
  const m = await setup();
  await m.store.create("employees", { ...STAFF });
  const employees = (await m.store.list("employees")).filter(row => row.id !== "e20");

  const res = await sync(m, OTHER, {
    employees,
    removedStaff: [{ id: STAFF.email, email: STAFF.email }],
    tasks: [{ id: "t1", title: "Follow up" }]
  });
  assert.equal(res.status, 207);
  assert.equal(res.body.results.employees.ok, false);
  assert.equal(res.body.results.removedStaff.ok, false);
  assert.match(res.body.results.removedStaff.error, /Super Admin/);
  assert.equal(res.body.results.tasks.ok, true);

  assert.ok(await m.store.get("employees", "e20"), "the staff member is still on the list");
  assert.deepEqual(await m.store.list("removedStaff"), []);
  assert.equal((await m.store.list("tasks")).length, 1);
});

test("sync: an unchanged removed-staff list is accepted", async () => {
  const m = await setup();
  await m.store.create("removedStaff", { id: STAFF.email, email: STAFF.email });
  const res = await sync(m, OTHER, { removedStaff: [{ id: STAFF.email, email: STAFF.email }] });
  assert.equal(res.status, 200);
  assert.equal(res.body.results.removedStaff.ok, true);
});
