/* ==========================================================================
   CONTROL CENTER — Supabase (PostgREST) client
   Talks to the Supabase REST API with the built-in fetch, so the serverless
   functions need no SDK, no build step and no node_modules.

   Environment variables (set in Vercel → Project → Settings → Environment Variables):
     SUPABASE_URL                 e.g. https://abcdefghijklm.supabase.co
     SUPABASE_SERVICE_ROLE_KEY    server-only key (never exposed to the browser)
     SUPABASE_TABLE               optional, defaults to "cc_records"

   Storage model — one table, one row per record:
     collection  text    e.g. "vouchers", "leaves", "audit"
     id          text    the record id used by the app
     seq         bigint  position inside the collection (0 = newest)
     data        jsonb   the record itself
   ========================================================================== */

const BASE = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_SECRET_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.SUPABASE_KEY ||
  "";
const TABLE = process.env.SUPABASE_TABLE || "cc_records";

// Keep every request well under the 1 MB body limit common to proxies in front of Postgres
const MAX_BODY_BYTES = 800 * 1024;

function enabled() {
  return !!(BASE && KEY);
}

function enc(value) {
  return encodeURIComponent(String(value));
}

async function request(query, opts = {}) {
  const { method = "GET", body, prefer } = opts;
  const headers = { apikey: KEY, Authorization: `Bearer ${KEY}` };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (prefer) headers.Prefer = prefer;

  const res = await fetch(`${BASE}/rest/v1/${TABLE}${query ? "?" + query : ""}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });

  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }

  if (!res.ok) {
    const detail = data && typeof data === "object"
      ? (data.message || data.error || data.hint || JSON.stringify(data))
      : String(data || res.statusText);
    const err = new Error(`Supabase ${res.status}: ${detail}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

function rowToItem(row) {
  const item = row && row.data && typeof row.data === "object" ? row.data : {};
  return { ...item, id: row.id };
}

function toRow(collection, item, seq, now) {
  const stamp = now || new Date().toISOString();
  const id = String(item && item.id != null ? item.id : collection.slice(0, 1) + Date.now());
  return {
    collection,
    id,
    seq,
    data: { ...item, id },
    created_at: stamp,
    updated_at: stamp
  };
}

/* Upsert rows in batches that stay below the request size limit */
async function upsert(rows) {
  let batch = [];
  let size = 0;
  for (const row of rows) {
    const bytes = JSON.stringify(row).length;
    if (batch.length && size + bytes > MAX_BODY_BYTES) {
      await send(batch);
      batch = [];
      size = 0;
    }
    batch.push(row);
    size += bytes;
  }
  if (batch.length) await send(batch);

  async function send(payload) {
    await request("", { method: "POST", body: payload, prefer: "resolution=merge-duplicates,return=minimal" });
  }
}

/* ---------- Collection operations (newest first, like the app's arrays) ---------- */

async function list(collection) {
  const rows = await request(`collection=eq.${enc(collection)}&select=id,data&order=seq.asc`);
  return Array.isArray(rows) ? rows.map(rowToItem) : [];
}

async function get(collection, id) {
  const rows = await request(`collection=eq.${enc(collection)}&id=eq.${enc(id)}&select=id,data&limit=1`);
  return Array.isArray(rows) && rows.length ? rowToItem(rows[0]) : null;
}

async function create(collection, item) {
  // New records go to the front of the collection
  const head = await request(`collection=eq.${enc(collection)}&select=seq&order=seq.asc&limit=1`);
  const minSeq = Array.isArray(head) && head.length ? Number(head[0].seq) || 0 : 0;
  const row = toRow(collection, item, minSeq - 1);
  await upsert([row]);
  return row.data;
}

async function update(collection, id, updates) {
  const current = await get(collection, id);
  if (!current) return null;
  const merged = { ...current, ...updates, id: String(id) };
  await request(`collection=eq.${enc(collection)}&id=eq.${enc(id)}`, {
    method: "PATCH",
    body: { data: merged, updated_at: new Date().toISOString() },
    prefer: "return=minimal"
  });
  return merged;
}

async function remove(collection, id) {
  const rows = await request(`collection=eq.${enc(collection)}&id=eq.${enc(id)}&select=id,data`, {
    method: "DELETE",
    prefer: "return=representation"
  });
  return Array.isArray(rows) && rows.length ? rowToItem(rows[0]) : null;
}

async function replace(collection, items) {
  await request(`collection=eq.${enc(collection)}`, { method: "DELETE", prefer: "return=minimal" });
  if (!items.length) return 0;
  const now = new Date().toISOString();
  const rows = items.map((item, index) => toRow(collection, item, index, now));
  await upsert(rows);
  return rows.length;
}

/* Cheap connectivity check used by GET /api/sync */
async function ping() {
  await request("select=collection&limit=1");
  return true;
}

module.exports = { enabled, request, enc, list, get, create, update, remove, replace, ping, TABLE };
