/* ==========================================================================
   CONTROL CENTER — Serverless Database Store
   Primary backend: Supabase (Postgres) when SUPABASE_URL + key are set.
   Fallback backend: db.json on localhost, in-memory on serverless.
   Both backends expose the same async collection API.
   ========================================================================== */

const fs = require("fs");
const path = require("path");
const supa = require("./_supabase");
const STAFF_ROSTER = require("../js/staffRoster.js");

const DB_PATH = path.join(process.cwd(), "db.json");

const SEED = {
  users: [
    { id: "u0", email: "actinst.admin@gmail.com", name: "ACTI Admin", role: "admin", status: "active", createdAt: new Date().toISOString() },
    { id: "u1", email: "dcchamie25@gmail.com", name: "Chamie D.", role: "admin", status: "active", createdAt: new Date().toISOString() }
  ],
  admins: [
    { id: "a0", email: "actinst.admin@gmail.com", name: "ACTI Admin", role: "admin", status: "active", permissions: ["*"], createdAt: new Date().toISOString() },
    { id: "a1", email: "dcchamie25@gmail.com", name: "Chamie D.", role: "admin", status: "active", permissions: ["*"], createdAt: new Date().toISOString() }
  ],
  // The two built-in admin accounts. The staff themselves are enrolled by the
  // browser from its staff list (js/app.js -> STAFF_LIST), so there is one
  // list to maintain.
  employees: [
    { id: "e0", email: "actinst.admin@gmail.com", name: "ACTI Admin", type: "super_admin", builtInAdmin: true, status: "Active", joinDate: "2022-01-01", contractStartDate: "2022-01-01", permanentDate: "2022-01-01", salary: 50000, leaveBalance: 0, enrolled: true, leaveEntitlement: 5, leaveType: "paid" },
    { id: "e6", email: "dcchamie25@gmail.com", name: "Chamie D.", type: "super_admin", builtInAdmin: true, status: "Active", joinDate: "2022-01-01", contractStartDate: "2022-01-01", permanentDate: "2022-01-01", salary: 50000, leaveBalance: 0, enrolled: true, leaveEntitlement: 5, leaveType: "paid" },
    ...STAFF_ROSTER.map(person => ({
      ...person,
      contractStartDate: person.joinDate,
      permanentDate: person.joinDate,
      annualEntitlement: 5,
      salary: 0,
      leaveBalance: 0,
      enrolled: true
    }))
  ],
  sessions: [],
  vouchers: [],
  cashflow: [],
  payroll: [],
  blogs: [],
  leaves: [],
  overtime: [],
  tasks: [],
  audit: [],
  notifications: [],
  soaUploads: [],  // Statement of Account uploads
  balanceAdjustments: [], // Supervisor adjustments awaiting Manager approval
  removedStaff: [] // Staff taken off the staff list with Delete: [{ id, email }]
};

let memory = null;

function clone(o) { return JSON.parse(JSON.stringify(o)); }

function load() {
  try {
    if (fs.existsSync(DB_PATH)) {
      const raw = fs.readFileSync(DB_PATH, "utf8");
      return JSON.parse(raw);
    }
  } catch (e) { /* fall through to memory */ }
  if (!memory) memory = clone(SEED);
  return memory;
}

function save(data) {
  try {
    fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
    return true;
  } catch (e) {
    memory = data;
    return false;
  }
}

/* The client roster is also the bootstrap roster for a fresh database. Rows
   already stored by an administrator win; explicit removals stay removed. */
function withSeedEmployees(items, removedRows = []) {
  const existing = Array.isArray(items) ? items : [];
  const ids = new Set(existing.map(item => String(item.id)));
  const removed = new Set((Array.isArray(removedRows) ? removedRows : []).map(item => String(item.email || "").trim().toLowerCase()));
  const missing = SEED.employees.filter(item => !ids.has(String(item.id)) && !removed.has(String(item.email || "").trim().toLowerCase()));
  return clone([...existing, ...missing]);
}

/* ---------- Collection API (Supabase when configured, JSON/in-memory otherwise) ---------- */

function backend() {
  return supa.enabled() ? "supabase" : "json";
}

async function list(collection) {
  if (supa.enabled()) {
    const items = await supa.list(collection);
    if (collection !== "employees") return items;
    let removed = [];
    try { removed = await supa.list("removedStaff"); } catch (_) { /* use the unremoved default roster */ }
    return withSeedEmployees(items, removed);
  }
  const state = load();
  const items = Array.isArray(state[collection]) ? state[collection] : [];
  return collection === "employees" ? withSeedEmployees(items, state.removedStaff) : clone(items);
}

async function get(collection, id) {
  if (supa.enabled()) return supa.get(collection, id);
  const items = await list(collection);
  return items.find(i => String(i.id) === String(id)) || null;
}

async function find(collection, predicate) {
  const items = await list(collection);
  return items.find(predicate) || null;
}

async function create(collection, item) {
  if (supa.enabled()) return supa.create(collection, item);
  const state = load();
  if (!Array.isArray(state[collection])) state[collection] = [];
  state[collection].unshift(item);
  save(state);
  return item;
}

async function update(collection, id, updates) {
  if (supa.enabled()) return supa.update(collection, id, updates);
  const state = load();
  const items = Array.isArray(state[collection]) ? state[collection] : [];
  const idx = items.findIndex(i => String(i.id) === String(id));
  if (idx === -1) return null;
  items[idx] = { ...items[idx], ...updates, id: items[idx].id };
  state[collection] = items;
  save(state);
  return items[idx];
}

async function remove(collection, id) {
  if (supa.enabled()) return supa.remove(collection, id);
  const state = load();
  const items = Array.isArray(state[collection]) ? state[collection] : [];
  const idx = items.findIndex(i => String(i.id) === String(id));
  if (idx === -1) return null;
  const [removed] = items.splice(idx, 1);
  state[collection] = items;
  save(state);
  return removed;
}

async function replace(collection, items) {
  if (supa.enabled()) return supa.replace(collection, items);
  const state = load();
  state[collection] = items;
  save(state);
  return items.length;
}

module.exports = { backend, list, get, find, create, update, remove, replace, load, save, SEED, clone };
