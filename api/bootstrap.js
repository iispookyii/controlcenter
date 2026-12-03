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

const store = require("./store");
const { SUPER_ADMINS, json, preflight, getSessionUser } = require("./_lib");

// Keep in sync with ALLOWED in api/data.js
const COLLECTIONS = [
  "users", "vouchers", "cashflow", "payroll", "blogs", "invoices", "leaves",
  "overtime", "tasks", "audit", "employees", "notifications", "soaUploads",
  "studentRequests", "balanceAdjustments"
];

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
  const isAdmin = user.role === "admin" || SUPER_ADMINS.includes(email);

  try {
    const rows = await Promise.all(COLLECTIONS.map(name =>
      store.list(name).then(items => [name, items], () => [name, null])
    ));
    const collections = {};
    rows.forEach(([name, items]) => { collections[name] = items; });

    let admins = null;
    if (isAdmin) {
      try { admins = await store.list("admins"); } catch (_) { admins = null; }
    }

    return json(res, 200, { ok: true, signedIn: true, user, admins, collections });
  } catch (e) {
    return json(res, 500, { error: "Request failed", detail: String(e && e.message || e) });
  }
};
