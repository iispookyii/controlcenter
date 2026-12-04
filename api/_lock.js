/* ==========================================================================
   CONTROL CENTER — short-lived lease, shared by every serverless instance

   Several people can open the dashboard (and the daily cron can run) at the
   same time. The lease makes sure only one of them creates tickets and sends
   the "we received your concern" e-mail, so nothing is duplicated.

   Backed by the records table when Supabase is configured (the primary key
   gives the uniqueness); otherwise by an in-process map, which is enough for
   local runs.
   ========================================================================== */

const supa = require("./_supabase");

const COLLECTION = "concerns_locks";
const memory = new Map(); // name -> { owner, at }

function newOwner() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

/* Returns { ok: true, release() } when the lease was taken, { ok: false } when
   somebody else is still working. A lease older than ttlMs is taken over. */
async function acquire(name, ttlMs = 120000) {
  const owner = newOwner();
  const now = Date.now();
  const stamp = new Date(now).toISOString();

  if (!supa.enabled()) {
    const held = memory.get(name);
    if (held && now - held.at < ttlMs) return { ok: false };
    memory.set(name, { owner, at: now });
    return {
      ok: true,
      release: async () => { const cur = memory.get(name); if (cur && cur.owner === owner) memory.delete(name); }
    };
  }

  const inserted = await supa.request("", {
    method: "POST",
    body: [{ collection: COLLECTION, id: name, seq: 0, data: { owner, at: now }, created_at: stamp, updated_at: stamp }],
    prefer: "resolution=ignore-duplicates,return=representation"
  });
  if (Array.isArray(inserted) && inserted.length) return { ok: true, release: () => releaseRemote(name, owner) };

  // Somebody holds it. Take over only when their lease has expired.
  const rows = await supa.request(`collection=eq.${supa.enc(COLLECTION)}&id=eq.${supa.enc(name)}&select=updated_at&limit=1`);
  const row = Array.isArray(rows) && rows[0];
  if (!row) return { ok: false };
  const heldAt = Date.parse(row.updated_at) || 0;
  if (now - heldAt < ttlMs) return { ok: false };

  const taken = await supa.request(
    `collection=eq.${supa.enc(COLLECTION)}&id=eq.${supa.enc(name)}&updated_at=eq.${supa.enc(row.updated_at)}`,
    {
      method: "PATCH",
      body: { data: { owner, at: now }, updated_at: stamp },
      prefer: "return=representation"
    }
  );
  if (!Array.isArray(taken) || !taken.length) return { ok: false };
  return { ok: true, release: () => releaseRemote(name, owner) };
}

async function releaseRemote(name, owner) {
  try {
    await supa.request(
      `collection=eq.${supa.enc(COLLECTION)}&id=eq.${supa.enc(name)}&data->>owner=eq.${supa.enc(owner)}`,
      { method: "DELETE", prefer: "return=minimal" }
    );
  } catch (_) { /* it expires by itself */ }
}

module.exports = { acquire };
