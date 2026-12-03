/* ==========================================================================
   CONTROL CENTER — Data API (vouchers, cashflow, payroll, blogs, leaves,
   overtime, tasks, invoices, audit, employees, soaUploads)
   Endpoints (require session cookie cc_sid):
     GET    /api/data/:collection   -> list
     POST   /api/data/:collection   -> create
     PUT    /api/data/:collection/:id  -> update
     DELETE /api/data/:collection/:id  -> delete
   Collections: users, vouchers, cashflow, payroll, blogs, invoices, leaves,
   overtime, tasks, audit, employees, notifications, soaUploads,
   studentRequests, balanceAdjustments
   (sessions are deliberately NOT exposed here — they hold sign-in tokens)
   ========================================================================== */

const store = require("./store");
const { json, preflight, uid, readJson, requireSession, logAudit } = require("./_lib");

const ALLOWED = new Set(["users","vouchers","cashflow","payroll","blogs","invoices","leaves","overtime","tasks","audit","employees","notifications","soaUploads","studentRequests","balanceAdjustments"]);

module.exports = async (req, res) => {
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

  try {
    // ---- GET list ----
    if (req.method === "GET" && !id) {
      return json(res, 200, { ok: true, items: await store.list(collection) });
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
