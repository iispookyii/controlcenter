/* ==========================================================================
   CONTROL CENTER — Cloud Sync API (persists the Control Center to Supabase)
   Endpoints (require session cookie cc_sid):
     GET  /api/sync   -> { ok, storage: "supabase" | "json", table }
     POST /api/sync   -> { collections: { <name>: [records] } }
                         Replaces the listed collections with the records sent
                         by the browser, keeping the order of each array.
   Only the app's own data collections can be synced. Users, admins and
   sessions stay server-managed.
   ========================================================================== */

const store = require("./_store");
const supa = require("./_supabase");
const { json, preflight, readJson, requireSession, canAccessModule, SUPER_ADMINS } = require("./_lib");

const SYNCABLE = new Set(["vouchers","cashflow","payroll","blogs","leaves","overtime","tasks","audit","employees","notifications","balanceAdjustments","removedStaff"]);
const MODULE_BY_COLLECTION = {
  vouchers: "voucher", cashflow: "cashflow", payroll: "payroll", blogs: "blogger", leaves: "leave",
  overtime: "overtime", tasks: "tasks", audit: "audit", employees: "leave", notifications: "dashboard",
  balanceAdjustments: "leave", removedStaff: "leave"
};

const isSuperAdmin = user => SUPER_ADMINS.includes(String(user && user.email || "").toLowerCase());
const STAFF_ONLY = "Only a Super Admin can edit or delete staff";

/* Who a staff row is. A sync that changes one of these, or that adds or
   removes a row, is an edit or a delete of the staff list. */
const IDENTITY_FIELDS = ["name", "email", "designation", "contactNumber", "status", "joinDate", "contractStartDate", "permanentDate", "type"];
const sameText = (a, b) => String(a === undefined || a === null ? "" : a) === String(b === undefined || b === null ? "" : b);
const sameEmail = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();

function staffLeadership(user) {
  const employee = user && user.employee || {};
  return ["manager", "supervisor"].includes(String(employee.type || "").toLowerCase()) || /manager|supervisor/i.test(String(employee.designation || ""));
}
function staffManager(user) {
  const employee = user && user.employee || {};
  return String(employee.type || "").toLowerCase() === "manager" || /manager/i.test(String(employee.designation || ""));
}
function staffOwns(name, row, user) {
  if (name === "leaves") return sameEmail(row.employeeEmail, user.email);
  if (name === "tasks" || name === "overtime") return String(row.employeeId || "") === String(user.employee && user.employee.id || "");
  if (name === "notifications") return String(row.userId || "") === String(user.id);
  if (name === "balanceAdjustments") return sameText(row.requestedBy, user.name) || sameEmail(row.requestedBy, user.email);
  return false;
}

async function syncStaffCollection(name, records, user, submitted) {
  const employee = user.employee || {};
  const leadership = staffLeadership(user);
  const manager = staffManager(user);
  const permitted = new Set(["employees", "leaves", "overtime", "tasks", "notifications", "balanceAdjustments"]);
  if (!permitted.has(name)) return { ok: true, ignored: true };

  const stored = await store.list(name);
  if (name === "employees") {
    const byId = new Map(stored.map(row => [String(row.id), row]));
    if (records.length !== stored.length || records.some(row => !byId.has(String(row.id)))) {
      return { ok: false, error: "Staff accounts cannot add or remove employee records" };
    }
    const storedApprovals = await store.list("balanceAdjustments");
    const submittedApprovals = Array.isArray(submitted.balanceAdjustments) ? submitted.balanceAdjustments : [];
    const next = stored.map(old => {
      const incoming = records.find(row => String(row.id) === String(old.id));
      const changedFields = Object.keys(incoming).filter(field => field !== "salary" && field !== "leaveBalance" && !sameText(JSON.stringify(incoming[field]), JSON.stringify(old[field])));
      if (changedFields.length) throw Object.assign(new Error("Staff accounts cannot edit employee records"), { staffSync: true });
      if (!sameText(incoming.leaveBalance, old.leaveBalance)) {
        const approval = storedApprovals.find(item => {
          const submittedItem = submittedApprovals.find(candidate => String(candidate.id) === String(item.id));
          return String(item.employeeId) === String(old.id) && item.status === "pending" &&
            submittedItem && submittedItem.status === "approved" &&
            sameText(item.requestedBalance, incoming.leaveBalance) &&
            (sameText(submittedItem.approvedBy, user.name) || sameEmail(submittedItem.approvedBy, user.email));
        });
        if (!manager || !approval) throw Object.assign(new Error("Only a manager can apply a matching approved leave-balance adjustment"), { staffSync: true });
        return { ...old, leaveBalance: incoming.leaveBalance };
      }
      return old;
    });
    await store.replace(name, next);
    return { ok: true, count: next.length };
  }

  if ((name === "leaves" || name === "overtime" || name === "tasks") && !leadership || name === "notifications") {
    if (records.some(row => !staffOwns(name, row, user))) return { ok: false, error: "Staff sync contains another user's record" };
  }
  if (name === "balanceAdjustments" && !leadership) return { ok: true, ignored: true };

  const storedById = new Map(stored.map(row => [String(row.id), row]));
  const normalized = records.map(row => {
    const old = storedById.get(String(row.id));
    if (name === "leaves" && !leadership) {
      if (!old) return { ...row, employeeEmail: user.email, employeeName: user.name, status: "pending", approvedBy: "" };
      return old; // employees may file their own request, not approve or rewrite it
    }
    if (name === "overtime" && !leadership) {
      if (!old) return { ...row, employeeId: employee.id, status: "pending", approvedBy: "" };
      return old;
    }
    if (name === "tasks" && !leadership) {
      return old ? { ...old, ...row, employeeId: employee.id } : { ...row, employeeId: employee.id };
    }
    if (name === "notifications") return old ? { ...old, read: !!row.read } : { ...row, userId: user.id };
    if (name === "balanceAdjustments") {
      if (!old) return { ...row, requestedBy: user.name || user.email, status: "pending", approvedBy: "", approvedAt: "" };
      if (manager && old.status === "pending" && ["approved", "disapproved", "rejected"].includes(String(row.status || "").toLowerCase())) {
        return { ...old, status: row.status, approvedBy: user.name || user.email, approvedAt: row.approvedAt || new Date().toISOString() };
      }
      return old;
    }
    return row;
  });
  const owned = row => staffOwns(name, row, user);
  const preserved = leadership && name !== "notifications"
    ? []
    : stored.filter(row => !owned(row));
  await store.replace(name, [...normalized, ...preserved]);
  return { ok: true, count: normalized.length };
}

/* "" when the records only move leave balances (what a Manager approval
   saves), otherwise what the sync tried to do to the staff list. */
async function staffListChange(collection, incoming) {
  const stored = await store.list(collection);
  const byId = new Map(stored.map(row => [String(row.id), row]));
  if (collection === "removedStaff") {
    // an entry on this list takes a staff member off the roster
    const same = stored.length === incoming.length && incoming.every(row => {
      const old = byId.get(String(row.id));
      return old && sameText(old.email, row.email);
    });
    return same ? "" : "changing the list of removed staff";
  }
  const seen = new Set();
  for (const row of incoming) {
    const old = byId.get(String(row.id));
    if (!old) return "adding a staff member";
    seen.add(String(row.id));
    if (IDENTITY_FIELDS.some(field => !sameText(old[field], row[field]))) return "editing a staff member";
  }
  if (stored.some(row => !seen.has(String(row.id)))) return "deleting a staff member";
  return "";
}

module.exports = async (req, res) => {
  if (req.method === "OPTIONS") return preflight(res, "GET, POST, OPTIONS");

  const check = await requireSession(req);
  if (!check.ok) return json(res, check.status, { error: check.error, detail: check.detail });

  // ---- GET /api/sync : storage status ----
  if (req.method === "GET") {
    const storage = store.backend();
    if (storage !== "supabase") return json(res, 200, { ok: true, storage, table: null });
    try {
      await supa.ping();
      return json(res, 200, { ok: true, storage, table: supa.TABLE });
    } catch (e) {
      return json(res, 503, { ok: false, storage, table: supa.TABLE, error: String(e && e.message || e) });
    }
  }

  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });

  // ---- POST /api/sync : replace collections ----
  let body;
  try { body = await readJson(req); }
  catch (e) { return json(res, e.status || 400, { error: e.message }); }

  const collections = body && body.collections;
  if (!collections || typeof collections !== "object" || Array.isArray(collections)) {
    return json(res, 400, { error: "collections object required" });
  }

  const results = {};
  for (const name of Object.keys(collections)) {
    if (!SYNCABLE.has(name)) { results[name] = { ok: false, error: "Collection is not syncable" }; continue; }
    const moduleKey = MODULE_BY_COLLECTION[name];
    if (moduleKey && !(await canAccessModule(check.user, moduleKey))) {
      results[name] = { ok: false, error: "This account does not have access to that module" };
      continue;
    }
    const items = collections[name];
    if (!Array.isArray(items)) { results[name] = { ok: false, error: "Expected an array of records" }; continue; }
    const records = items
      .filter(item => item && typeof item === "object" && !Array.isArray(item) && item.id != null)
      .map(item => ({ ...item, id: String(item.id) }));
    try {
      if (check.user.role === "staff") {
        results[name] = await syncStaffCollection(name, records, check.user, collections);
        continue;
      }
      // The staff list is a Super Admin matter: nobody else adds, removes or
      // renames a staff member, not even through a full sync. Only the leave
      // balance of the existing rows may still be saved (Manager approvals).
      if (!isSuperAdmin(check.user) && (name === "employees" || name === "removedStaff")) {
        const change = await staffListChange(name, records);
        if (change) { results[name] = { ok: false, error: `${STAFF_ONLY} (${change})` }; continue; }
      }
      await store.replace(name, records);
      results[name] = { ok: true, count: records.length };
    } catch (e) {
      results[name] = { ok: false, error: String(e && e.message || e) };
    }
  }

  const allOk = Object.keys(results).every(name => results[name].ok);
  return json(res, allOk ? 200 : 207, { ok: allOk, storage: store.backend(), results });
};
