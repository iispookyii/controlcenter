/* ==========================================================================
   CONTROL CENTER — Admins API (CRUD + block/unblock)
   Endpoints (require session cookie cc_sid):
     GET    /api/admins              -> list admins
     POST   /api/admins              -> add admin  {email, name}
     PUT    /api/admins/:id          -> edit admin {email, name, permissions}
     DELETE /api/admins/:id          -> delete admin
     PATCH  /api/admins/:id/block    -> block/unblock {blocked: boolean}
   ========================================================================== */

const store = require("./_store");
const {
  SUPER_ADMINS,
  json,
  preflight,
  uid,
  readJson,
  requireAdmin,
  logAudit
} = require("./_lib");

function sameEmail(a, b) {
  return String(a || "").toLowerCase() === String(b || "").toLowerCase();
}

module.exports = async (req, res) => {
  if (req.method === "OPTIONS") return preflight(res, "GET, POST, PUT, DELETE, PATCH, OPTIONS");

  const url = (req.url || "").split("?")[0];
  const method = req.method;
  const idMatch = url.match(/^\/api\/admins\/([^\/]+)$/);
  const blockMatch = url.match(/^\/api\/admins\/([^\/]+)\/block$/);

  try {
    const check = await requireAdmin(req);
    if (!check.ok) return json(res, check.status, { error: check.error, detail: check.detail });
    const user = check.user;

    // ---- GET /api/admins ----
    if (method === "GET" && url === "/api/admins") {
      return json(res, 200, { ok: true, admins: await store.list("admins") });
    }

    // ---- POST /api/admins ----
    if (method === "POST" && url === "/api/admins") {
      let body;
      try { body = await readJson(req); }
      catch (e) { return json(res, e.status || 400, { error: e.message }); }

      const gmail = String(body.email || "").trim().toLowerCase();
      if (!gmail) return json(res, 400, { error: "Email required" });
      if (await store.find("admins", a => sameEmail(a.email, gmail))) {
        return json(res, 409, { error: "Admin already exists" });
      }
      const admin = {
        id: uid("a"),
        email: gmail,
        name: body.name || gmail.split("@")[0],
        role: "admin",
        status: "active",
        permissions: Array.isArray(body.permissions) ? body.permissions : [],
        createdAt: new Date().toISOString()
      };
      // The admin record comes first. Two clicks can arrive together, and both
      // pass the check above; a unique index on the e-mail (cc_records) makes
      // the database refuse the second record, which is answered like the check.
      try { await store.create("admins", admin); }
      catch (e) {
        if (/\b409\b/.test(String(e && e.message))) return json(res, 409, { error: "Admin already exists" });
        throw e;
      }
      // also ensure a user record exists
      if (!(await store.find("users", u => sameEmail(u.email, gmail)))) {
        await store.create("users", { id: uid("u"), email: gmail, name: admin.name, role: "admin", status: "active", createdAt: admin.createdAt });
      }
      await logAudit(user, "admin_added", gmail, `${user.name} added admin ${admin.name}`);
      return json(res, 200, { ok: true, admin });
    }

    // ---- PUT /api/admins/:id ----
    if (method === "PUT" && idMatch) {
      const id = decodeURIComponent(idMatch[1]);
      let body;
      try { body = await readJson(req); }
      catch (e) { return json(res, e.status || 400, { error: e.message }); }

      const admin = await store.get("admins", id);
      if (!admin) return json(res, 404, { error: "Admin not found" });

      const updates = {};
      if (body.email) {
        const gmail = String(body.email).trim().toLowerCase();
        if (!gmail.endsWith("@gmail.com")) return json(res, 400, { error: "Only Gmail" });
        if (await store.find("admins", a => a.id !== id && sameEmail(a.email, gmail))) {
          return json(res, 409, { error: "Email already in use" });
        }
        updates.email = gmail;
      }
      if (body.name) updates.name = body.name;
      if (Array.isArray(body.permissions)) updates.permissions = body.permissions;

      let updated;
      try { updated = await store.update("admins", id, updates); }
      catch (e) {
        if (/\b409\b/.test(String(e && e.message))) return json(res, 409, { error: "Email already in use" });
        throw e;
      }
      // sync user record
      const linked = await store.find("users", u => sameEmail(u.email, updated.email));
      if (linked && body.name) await store.update("users", linked.id, { name: body.name });

      await logAudit(user, "admin_edited", id, `edited admin ${updated.name}`);
      return json(res, 200, { ok: true, admin: updated });
    }

    // ---- DELETE /api/admins/:id ----
    if (method === "DELETE" && idMatch) {
      const id = decodeURIComponent(idMatch[1]);
      const admin = await store.get("admins", id);
      if (!admin) return json(res, 404, { error: "Admin not found" });
      if (SUPER_ADMINS.includes(String(admin.email || "").toLowerCase())) {
        return json(res, 403, { error: "Cannot delete a super admin owner" });
      }
      await store.remove("admins", id);
      await logAudit(user, "admin_deleted", admin.email, `${user.name} deleted admin ${admin.name}`);
      return json(res, 200, { ok: true });
    }

    // ---- PATCH /api/admins/:id/block ----
    if (method === "PATCH" && blockMatch) {
      const id = decodeURIComponent(blockMatch[1]);
      let body;
      try { body = await readJson(req); }
      catch (e) { return json(res, e.status || 400, { error: e.message }); }

      const admin = await store.get("admins", id);
      if (!admin) return json(res, 404, { error: "Admin not found" });
      if (SUPER_ADMINS.includes(String(admin.email || "").toLowerCase())) {
        return json(res, 403, { error: "Cannot block a super admin owner" });
      }
      const status = body.blocked === true ? "blocked" : "active";
      const updated = await store.update("admins", id, { status });
      // also block the user record
      const linked = await store.find("users", u => sameEmail(u.email, admin.email));
      if (linked) await store.update("users", linked.id, { status });

      await logAudit(user, status === "blocked" ? "admin_blocked" : "admin_unblocked", admin.email, `${user.name} ${status === "blocked" ? "blocked" : "unblocked"} ${admin.name}`);
      return json(res, 200, { ok: true, admin: updated });
    }
  } catch (e) {
    return json(res, 500, { error: "Request failed", detail: String(e && e.message || e) });
  }

  json(res, 404, { error: "Not found" });
};
