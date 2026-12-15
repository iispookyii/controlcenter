/* ==========================================================================
   CONTROL CENTER — Bootstrap API (one request instead of eighteen)
   GET /api/bootstrap -> { ok, signedIn, user, admins, collections }

   The browser needs the signed-in user, the admin list and every collection
   when a page opens. Asking for them one by one meant 18 serverless
   invocations per visit (16 collections + admins + session), so this endpoint
   returns them together.

   - No session (or a blocked account): 200 with signedIn:false and nothing
     else. The browser then keeps whatever it already has on the device.
   - Signed in: user + every collection that /api/data/:collection exposes.
     "sessions" is never included (it holds sign-in tokens).
   - admins is only filled for admin accounts, exactly like GET /api/admins.

   A collection that cannot be read comes back as null, which the browser
   treats the same way as a failed /api/data/:collection call.
   ========================================================================== */

const store = require("./_store");
const { SUPER_ADMINS, json, preflight, getSessionUser, canAccessModule } = require("./_lib");

// Keep in sync with ALLOWED in api/data.js
const COLLECTIONS = [
  "users", "vouchers", "cashflow", "payroll", "blogs", "leaves",
  "overtime", "tasks", "audit", "employees", "notifications", "soaUploads",
  "balanceAdjustments", "removedStaff"
];
const MODULE_BY_COLLECTION = {
  users: "admin", vouchers: "voucher", cashflow: "cashflow", payroll: "payroll", blogs: "blogger",
  leaves: "leave", overtime: "overtime", tasks: "tasks", audit: "audit", employees: "leave",
  notifications: "dashboard", soaUploads: "cashflow", balanceAdjustments: "leave", removedStaff: "leave"
};

module.exports = async (req, res) => {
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
    const rows = await Promise.all(COLLECTIONS.map(name =>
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
};
