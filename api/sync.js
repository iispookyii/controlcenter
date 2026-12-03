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

const store = require("./store");
const supa = require("./supabase");
const { json, preflight, readJson, requireSession } = require("./_lib");

const SYNCABLE = new Set(["vouchers","cashflow","payroll","blogs","invoices","leaves","overtime","tasks","audit","employees","notifications","studentRequests","balanceAdjustments"]);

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
    const items = collections[name];
    if (!Array.isArray(items)) { results[name] = { ok: false, error: "Expected an array of records" }; continue; }
    const records = items
      .filter(item => item && typeof item === "object" && !Array.isArray(item) && item.id != null)
      .map(item => ({ ...item, id: String(item.id) }));
    try {
      await store.replace(name, records);
      results[name] = { ok: true, count: records.length };
    } catch (e) {
      results[name] = { ok: false, error: String(e && e.message || e) };
    }
  }

  const allOk = Object.keys(results).every(name => results[name].ok);
  return json(res, allOk ? 200 : 207, { ok: allOk, storage: store.backend(), results });
};
