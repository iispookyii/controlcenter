/* ==========================================================================
   CONTROL CENTER — Data API (vouchers, cashflow, payroll, blogs, leaves,
   overtime, tasks, audit, employees, soaUploads, removedStaff)
   Endpoints (require session cookie cc_sid):
     GET    /api/data/:collection   -> list
     POST   /api/data/:collection   -> create
     PUT    /api/data/:collection/:id  -> update
     DELETE /api/data/:collection/:id  -> delete
   Collections: users, vouchers, cashflow, payroll, blogs, leaves,
   overtime, tasks, audit, employees, notifications, soaUploads,
   balanceAdjustments, removedStaff
   (sessions are deliberately NOT exposed here — they hold sign-in tokens)
   employees: only a Super Admin may update or delete a record;
   removedStaff: only a Super Admin may write.
   ========================================================================== */

const store = require("./_store");
const { json, preflight, uid, readJson, requireSession, getSessionUser, canAccessModule, logAudit, SUPER_ADMINS } = require("./_lib");

const MODULE_BY_COLLECTION = {
  users: "admin", vouchers: "voucher", cashflow: "cashflow", payroll: "payroll", blogs: "blogger",
  leaves: "leave", overtime: "overtime", tasks: "tasks", audit: "audit", employees: "leave",
  notifications: "dashboard", soaUploads: "cashflow", balanceAdjustments: "leave", removedStaff: "leave"
};
const ALLOWED = new Set(["users","vouchers","cashflow","payroll","blogs","leaves","overtime","tasks","audit","employees","notifications","soaUploads","balanceAdjustments","removedStaff"]);

/* /api/bootstrap: the signed-in user, the admins and every collection in one
   request, made from `api/bootstrap.js` when Vercel counted it as a 13th
   Serverless Function — the Hobby plan allows 12. The code is unchanged; only
   the file that hosts it is different. */



async function bootstrap(req, res) {
  if (req.method === "OPTIONS") return preflight(res, "GET, OPTIONS");
  if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" });

  res.setHeader("Cache-Control", "no-store");

  let found;
  try {
    found = await getSessionUser(req);
  } catch (e) {
    return json(res, 503, { error: "Storage unavailable", detail: String(e && e.message || e) });
  }

  // Not signed in, or the account is blocked / missing.
  if (!found) return json(res, 200, { ok: true, signedIn: false, user: null, admins: null, collections: null });

  const user = found.user;
  const email = String(user.email || "").toLowerCase();
  const isStaff = user.role === "staff";
  const isAdmin = user.role === "admin" || SUPER_ADMINS.includes(email);
  const staffRecord = user.employee || {};
  const leadership = ["manager", "supervisor"].includes(String(staffRecord.type || "").toLowerCase()) ||
    /manager|supervisor/i.test(String(staffRecord.designation || ""));

  try {
    const currentAdmin = user.role === "admin" && !SUPER_ADMINS.includes(email)
      ? await store.find("admins", item => String(item.email || "").trim().toLowerCase() === email)
      : null;
    const moduleAccess = {};
    for (const moduleKey of new Set(Object.values(MODULE_BY_COLLECTION))) {
      moduleAccess[moduleKey] = await canAccessModule(user, moduleKey, currentAdmin);
    }
    const rows = await Promise.all([...ALLOWED].map(name =>
      store.list(name).then(items => [name, items], () => [name, null])
    ));
    const collections = {};
    rows.forEach(([name, items]) => {
      const moduleKey = MODULE_BY_COLLECTION[name];
      if (moduleKey && !moduleAccess[moduleKey]) { collections[name] = []; return; }
      if (!isStaff) { collections[name] = items; return; }
      const all = Array.isArray(items) ? items : [];
      let scoped = [];
      if (name === "users") scoped = all.filter(item => String(item.id) === String(user.id));
      else if (name === "employees") scoped = all.map(item => { const safe = { ...item }; delete safe.salary; return safe; });
      else if (name === "leaves") scoped = leadership ? all : all.filter(item => String(item.employeeEmail || "").trim().toLowerCase() === email);
      else if (name === "overtime") scoped = leadership ? all : all.filter(item => String(item.employeeId || "") === String(staffRecord.id));
      else if (name === "tasks") scoped = leadership ? all : all.filter(item => String(item.employeeId || "") === String(staffRecord.id));
      else if (name === "notifications") scoped = all.filter(item => String(item.userId || "") === String(user.id));
      else if (name === "balanceAdjustments" && leadership) scoped = all;
      collections[name] = scoped;
    });

    let admins = isStaff ? [] : null;
    if (isAdmin && moduleAccess.admin) {
      try { admins = await store.list("admins"); } catch (_) { admins = null; }
    } else if (isAdmin && currentAdmin) {
      admins = [currentAdmin]; // needed to enforce this admin's menu permissions client-side
    }

    return json(res, 200, { ok: true, signedIn: true, user, admins, collections });
  } catch (e) {
    return json(res, 500, { error: "Request failed", detail: String(e && e.message || e) });
  }
}

const isSuperAdmin = user => SUPER_ADMINS.includes(String(user && user.email || "").toLowerCase());
const STAFF_ONLY = "Only a Super Admin can edit or delete staff";

/* The staff list behind "Total Leave per Employee" belongs to the Super
   Admins: editing or deleting an employee record, and the list of staff taken
   off the roster, is refused for every other account. (Enrolling a new staff
   member stays open, and so does reading.) */
function staffWriteRefused(collection, method, user) {
  if (isSuperAdmin(user)) return false;
  if (collection === "employees") return method === "PUT" || method === "DELETE";
  if (collection === "removedStaff") return method !== "GET";
  return false;
}

module.exports = async (req, res) => {
  /* /api/bootstrap is served from here so that one file fewer is billed as a
     Serverless Function: the Hobby plan allows 12 and this project had 13. */
  if (String(req.url || "").split("?")[0] === "/api/bootstrap") return bootstrap(req, res);

  if (req.method === "OPTIONS") return preflight(res, "GET, POST, PUT, DELETE, OPTIONS");

  const cleanUrl = (req.url || "").split("?")[0];
  const parts = cleanUrl.split("/").filter(Boolean); // ['api', 'data', 'collection', 'id']
  if (parts[0] !== "api" || parts[1] !== "data") return json(res, 404, { error: "Not found" });
  const collection = parts[2];
  const id = parts[3] ? decodeURIComponent(parts[3]) : undefined;
  if (!collection || !ALLOWED.has(collection)) return json(res, 404, { error: "Unknown collection" });

  const check = await requireSession(req);
  if (!check.ok) return json(res, check.status, { error: check.error, detail: check.detail });
  const user = check.user;
  const moduleKey = MODULE_BY_COLLECTION[collection];
  if (moduleKey && !(await canAccessModule(user, moduleKey))) {
    return json(res, 403, { error: "This account does not have access to that module." });
  }

  if (staffWriteRefused(collection, req.method, user)) {
    return json(res, 403, { error: STAFF_ONLY });
  }
  const employee = user && user.role === "staff" ? user.employee : null;
  const leadership = employee && (["manager", "supervisor"].includes(String(employee.type || "").toLowerCase()) ||
    /manager|supervisor/i.test(String(employee.designation || "")));
  const staffReadable = new Set(["employees", "leaves", "overtime", "tasks", "notifications", "balanceAdjustments"]);
  if (employee && !staffReadable.has(collection)) return json(res, 403, { error: "This collection is not available to staff accounts." });
  if (employee && req.method !== "GET") return json(res, 403, { error: "Staff changes must use the approved workflow." });

  try {
    // ---- GET list ----
    if (req.method === "GET" && !id) {
      let items = await store.list(collection);
      if (employee) {
        const email = String(user.email || "").toLowerCase();
        if (collection === "employees") items = items.map(item => { const safe = { ...item }; delete safe.salary; return safe; });
        else if (collection === "leaves") items = leadership ? items : items.filter(item => String(item.employeeEmail || "").toLowerCase() === email);
        else if (collection === "overtime" || collection === "tasks") items = leadership ? items : items.filter(item => String(item.employeeId || "") === String(employee.id));
        else if (collection === "notifications") items = items.filter(item => String(item.userId || "") === String(user.id));
        else if (collection === "balanceAdjustments") items = leadership ? items : [];
      }
      return json(res, 200, { ok: true, items });
    }
    if (req.method === "GET" && id && employee) {
      const item = await store.get(collection, id);
      if (!item) return json(res, 404, { error: "Not found" });
      let visible = true;
      if (collection === "employees") { delete item.salary; }
      else if (collection === "leaves") visible = leadership || String(item.employeeEmail || "").toLowerCase() === String(user.email || "").toLowerCase();
      else if (collection === "overtime" || collection === "tasks") visible = leadership || String(item.employeeId || "") === String(employee.id);
      else if (collection === "notifications") visible = String(item.userId || "") === String(user.id);
      else if (collection === "balanceAdjustments") visible = !!leadership;
      return visible ? json(res, 200, { ok: true, item }) : json(res, 404, { error: "Not found" });
    }

    // ---- POST create ----
    if (req.method === "POST" && !id) {
      let item;
      try { item = await readJson(req); }
      catch (e) { return json(res, e.status || 400, { error: e.message }); }
      if (!item || typeof item !== "object" || Array.isArray(item)) return json(res, 400, { error: "Expected a record object" });

      item.id = item.id || uid(collection.slice(0, 1));
      item.createdBy = item.createdBy || user.email;
      item.createdAt = item.createdAt || new Date().toISOString();
      await store.create(collection, item);
      await logAudit(user, collection + "_created", item.id, `${user.name} created ${collection}`);
      return json(res, 200, { ok: true, item });
    }

    // ---- PUT update ----
    if (req.method === "PUT" && id) {
      let updates;
      try { updates = await readJson(req); }
      catch (e) { return json(res, e.status || 400, { error: e.message }); }

      const item = await store.update(collection, id, updates || {});
      if (!item) return json(res, 404, { error: "Not found" });
      await logAudit(user, collection + "_updated", id, `${user.name} updated ${collection}`);
      return json(res, 200, { ok: true, item });
    }

    // ---- DELETE ----
    if (req.method === "DELETE" && id) {
      const removed = await store.remove(collection, id);
      if (!removed) return json(res, 404, { error: "Not found" });
      await logAudit(user, collection + "_deleted", id, `${user.name} deleted ${collection}`);
      return json(res, 200, { ok: true, removed });
    }
  } catch (e) {
    return json(res, 500, { error: "Request failed", detail: String(e && e.message || e) });
  }

  json(res, 404, { error: "Not found" });
};
