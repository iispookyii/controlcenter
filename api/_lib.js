/* ==========================================================================
   CONTROL CENTER — Shared API helpers
   (Leading underscore: this file is a module, not a route.)
   ========================================================================== */

const store = require("./_store");

const SUPER_ADMINS = ["actinst.admin@gmail.com", "dcchamie25@gmail.com"];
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
  if (!session) return null;
  const user = await store.get("users", session.userId);
  if (!user || user.status === "blocked") return null;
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

async function requireAdmin(req) {
  const check = await requireSession(req);
  if (!check.ok) return check;
  const email = String(check.user.email || "").toLowerCase();
  if (check.user.role !== "admin" && !SUPER_ADMINS.includes(email)) {
    return { ok: false, status: 403, error: "Admin access required" };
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
  json,
  preflight,
  uid,
  getSessionId,
  readJson,
  getSessionUser,
  requireSession,
  requireAdmin,
  logAudit
};
