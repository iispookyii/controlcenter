/* ==========================================================================
   CONTROL CENTER — Auth API (Google-only, admin restricted)
   Endpoints:
     POST  /api/auth/login    { email }  -> sign in (Gmail only, main admin)
     GET   /api/auth/session              -> current session user
     POST  /api/auth/logout               -> clear session
   Sessions are stored in the database (Supabase when configured), so they
   survive serverless restarts and work across instances.
   ========================================================================== */

const store = require("./_store");
const {
  SUPER_ADMINS,
  SUPER_ADMIN_NAMES,
  json,
  preflight,
  uid,
  getSessionId,
  readJson,
  getSessionUser,
  logAudit
} = require("./_lib");

module.exports = async (req, res) => {
  if (req.method === "OPTIONS") return preflight(res, "GET, POST, OPTIONS");

  const url = (req.url || "").split("?")[0];
  const method = req.method;

  try {
    // ---- POST /api/auth/login ----
    if (method === "POST" && url === "/api/auth/login") {
      let body;
      try { body = await readJson(req); }
      catch (e) { return json(res, e.status || 400, { error: e.message }); }

      const gmail = String(body.email || "").trim().toLowerCase();
      if (!gmail.endsWith("@gmail.com")) {
        return json(res, 400, { error: "Only Gmail accounts are allowed." });
      }
      if (!SUPER_ADMINS.includes(gmail)) {
        return json(res, 403, { error: "Access denied. Only super admins (" + SUPER_ADMINS.join(" or ") + ") can sign in." });
      }

      let user = await store.find("users", u => String(u.email || "").toLowerCase() === gmail);
      if (!user) {
        user = {
          id: uid("u"),
          email: gmail,
          name: SUPER_ADMIN_NAMES[gmail] || gmail.split("@")[0],
          role: "admin",
          status: "active",
          createdAt: new Date().toISOString()
        };
        await store.create("users", user);
        await logAudit(user, "user_created", user.email, "Auto-registered on Google login");
      }
      if (user.status === "blocked") {
        return json(res, 403, { error: "Your account is blocked. Contact the main admin." });
      }

      // Super admins always get an admin record so the Admins module lists them
      const admin = await store.find("admins", a => String(a.email || "").toLowerCase() === gmail);
      if (!admin) {
        await store.create("admins", {
          id: uid("a"),
          email: gmail,
          name: user.name,
          role: "admin",
          status: "active",
          permissions: ["*"],
          createdAt: new Date().toISOString()
        });
      }

      const session = { id: uid("s"), userId: user.id, email: user.email, loginAt: new Date().toISOString() };
      await store.create("sessions", session);
      await logAudit(user, "login", user.email, "Signed in with Google");

      res.setHeader("Set-Cookie", `cc_sid=${session.id}; Path=/; SameSite=Lax`);
      return json(res, 200, { ok: true, user, sessionId: session.id });
    }

    // ---- GET /api/auth/session ----
    if (method === "GET" && url === "/api/auth/session") {
      const sid = getSessionId(req);
      if (!sid) return json(res, 401, { error: "Not signed in" });
      const session = await store.get("sessions", sid);
      if (!session) return json(res, 401, { error: "Not signed in" });
      const user = await store.get("users", session.userId);
      if (!user || user.status === "blocked") return json(res, 403, { error: "Account blocked or not found" });
      return json(res, 200, { ok: true, user });
    }

    // ---- POST /api/auth/logout ----
    if (method === "POST" && url === "/api/auth/logout") {
      const sid = getSessionId(req);
      if (sid) {
        try { await store.remove("sessions", sid); } catch (_) { /* already gone */ }
      }
      res.setHeader("Set-Cookie", "cc_sid=; Path=/; Max-Age=0");
      return json(res, 200, { ok: true });
    }
  } catch (e) {
    return json(res, 500, { error: "Request failed", detail: String(e && e.message || e) });
  }

  json(res, 404, { error: "Not found" });
};
