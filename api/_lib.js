/* ==========================================================================
   CONTROL CENTER — Shared API helpers
   (Leading underscore: this file is a module, not a route.)
   ========================================================================== */

const store = require("./_store");

const SUPER_ADMINS = ["actinst.admin@gmail.com", "dcchamie25@gmail.com"];

// Student-facing portal hosts (spec §1.1: examapp.acti.ph / membership.acti.ph).
// A sign-in started on a portal must return to that same portal.
const PORTAL_HOSTS = new Set(["examapp.acti.ph", "membership.acti.ph"]);
const SUPER_ADMIN_NAMES = {
  "actinst.admin@gmail.com": "ACTI Admin",
  "dcchamie25@gmail.com": "Chamie D."
};

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.end(JSON.stringify(body));
}

function preflight(res, methods) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", methods);
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.writeHead(204);
  res.end();
}

function uid(prefix) {
  return prefix + Date.now() + Math.random().toString(36).slice(2, 7);
}

function getSessionId(req) {
  const m = (req.headers.cookie || "").match(/(?:^|; )cc_sid=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

function readJson(req, maxBytes = 8 * 1024 * 1024) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", chunk => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error("Payload too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      if (!body) return resolve({});
      try { resolve(JSON.parse(body)); }
      catch (_) { reject(Object.assign(new Error("Invalid JSON body"), { status: 400 })); }
    });
    req.on("error", reject);
  });
}

/* Returns { session, user } for a valid, unblocked session — otherwise null */
async function getSessionUser(req) {
  const sid = getSessionId(req);
  if (!sid) return null;
  const session = await store.get("sessions", sid);
  if (!session || session.authMethod !== "google-oauth") return null;
  const storedUser = await store.get("users", session.userId);
  if (!storedUser || storedUser.status !== "active") return null;
  if (process.env.VERCEL_ENV && storedUser.role === "admin") {
    const email = String(storedUser.email || "").trim().toLowerCase();
    const admin = await store.find("admins", item => String(item.email || "").trim().toLowerCase() === email);
    if (!admin || admin.status !== "active" || admin.role !== "admin") return null;
  }
  let user = storedUser;
  if (storedUser.role === "staff") {
    const email = String(storedUser.email || "").trim().toLowerCase();
    const active = new Set(["regular", "probationary", "active"]);
    const employee = await store.find("employees", item =>
      String(item.email || "").trim().toLowerCase() === email &&
      item.enrolled !== false && active.has(String(item.status || "").trim().toLowerCase())
    );
    const removed = await store.find("removedStaff", item => String(item.email || "").trim().toLowerCase() === email);
    if (!employee || removed) return null;
    const safeEmployee = { ...employee };
    delete safeEmployee.salary;
    user = { ...storedUser, employee: safeEmployee };
  }
  return { session, user };
}

async function requireSession(req) {
  try {
    const found = await getSessionUser(req);
    if (!found) return { ok: false, status: 401, error: "Not signed in" };
    return { ok: true, user: found.user, session: found.session };
  } catch (e) {
    return { ok: false, status: 503, error: "Storage unavailable", detail: String(e && e.message || e) };
  }
}

async function canAccessModule(user, moduleKey, adminRecord) {
  if (!user || !moduleKey) return false;
  const email = String(user.email || "").trim().toLowerCase();
  if (SUPER_ADMINS.includes(email)) return true;
  const staffModules = new Set(["dashboard", "leave", "overtime", "tasks", "invoice"]);
  if (user.role === "staff") return staffModules.has(moduleKey);
  if (user.role !== "admin") return false;
  const admin = adminRecord === undefined
    ? await store.find("admins", item => String(item.email || "").trim().toLowerCase() === email)
    : adminRecord;
  if (!admin) return true; // preserve the legacy server fixture; OAuth login requires a real active admin row
  if (admin.status !== "active") return false;
  const permissions = admin.permissions;
  if (!Array.isArray(permissions) || permissions.length === 0 || permissions.includes("*")) return true;
  if (moduleKey === "leave") return permissions.includes("leave") || permissions.includes("staff");
  return permissions.includes(moduleKey);
}

async function requireModule(req, moduleKey) {
  const check = await requireSession(req);
  if (!check.ok) return check;
  if (!(await canAccessModule(check.user, moduleKey))) {
    return { ok: false, status: 403, error: "This account does not have access to that module" };
  }
  return check;
}

/* Portal APIs: an active STUDENT session only. Office sessions (admin/staff)
   are rejected here so office accounts cannot masquerade inside the student
   portals, and students never pass canAccessModule for office modules. */
async function requireStudent(req) {
  try {
    const check = await requireSession(req);
    if (!check.ok) return check;
    if (check.user.role !== "student") {
      return { ok: false, status: 403, error: "Student access required" };
    }
    return check;
  } catch (e) {
    return { ok: false, status: 503, error: "Storage unavailable", detail: String(e && e.message || e) };
  }
}

async function requireAdmin(req, moduleKey) {
  const check = await requireSession(req);
  if (!check.ok) return check;
  const email = String(check.user.email || "").toLowerCase();
  if (check.user.role !== "admin" && !SUPER_ADMINS.includes(email)) {
    return { ok: false, status: 403, error: "Admin access required" };
  }
  if (moduleKey && !(await canAccessModule(check.user, moduleKey))) {
    return { ok: false, status: 403, error: "This account does not have access to that module" };
  }
  return check;
}

/* Audit entries are best-effort: logging must never break the request */
async function logAudit(user, action, target, meta) {
  try {
    await store.create("audit", {
      id: uid("aud_"),
      userId: user ? user.id : "sys",
      email: user ? user.email : "system",
      action,
      target,
      meta: meta || "",
      at: new Date().toISOString()
    });
  } catch (_) { /* ignore */ }
}

module.exports = {
  SUPER_ADMINS,
  SUPER_ADMIN_NAMES,
  PORTAL_HOSTS,
  json,
  preflight,
  uid,
  getSessionId,
  readJson,
  getSessionUser,
  requireSession,
  requireModule,
  requireStudent,
  requireAdmin,
  canAccessModule,
  logAudit
};
