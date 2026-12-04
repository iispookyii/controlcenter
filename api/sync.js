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
const { json, preflight, readJson, requireSession, SUPER_ADMINS } = require("./_lib");

const SYNCABLE = new Set(["vouchers","cashflow","payroll","blogs","leaves","overtime","tasks","audit","employees","notifications","balanceAdjustments","removedStaff"]);

const isSuperAdmin = user => SUPER_ADMINS.includes(String(user && user.email || "").toLowerCase());
const STAFF_ONLY = "Only a Super Admin can edit or delete staff";

/* Who a staff row is. A sync that changes one of these, or that adds or
   removes a row, is an edit or a delete of the staff list. */
const IDENTITY_FIELDS = ["name", "email", "designation", "contactNumber", "status", "joinDate", "contractStartDate", "permanentDate", "type"];
const sameText = (a, b) => String(a === undefined || a === null ? "" : a) === String(b === undefined || b === null ? "" : b);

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
    const items = collections[name];
    if (!Array.isArray(items)) { results[name] = { ok: false, error: "Expected an array of records" }; continue; }
    const records = items
      .filter(item => item && typeof item === "object" && !Array.isArray(item) && item.id != null)
      .map(item => ({ ...item, id: String(item.id) }));
    try {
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
