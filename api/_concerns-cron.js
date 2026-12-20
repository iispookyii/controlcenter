/* ==========================================================================
   CONTROL CENTER — Student Concerns: scheduled check for new form answers

   GET /api/concerns/cron   (Vercel Cron — see vercel.json)

   Turns new answers in the sheet into tickets and sends the "we received your
   concern" e-mail even when nobody has opened the dashboard yet. The dashboard
   does the same check when it loads, and a lease makes sure the two never
   create a ticket twice. The same run warns the staff about concerns that
   passed their target date.

   Set CRON_SECRET in Vercel to lock this endpoint (Vercel then sends
   "Authorization: Bearer <CRON_SECRET>" automatically).
   ========================================================================== */

const { json } = require("./_lib");
const concerns = require("./concerns");

module.exports = async (req, res) => {
  if (req.method !== "GET" && req.method !== "POST") return json(res, 405, { error: "Method not allowed" });

  const secret = String(process.env.CRON_SECRET || process.env.CONCERNS_CRON_SECRET || "").trim();
  if (secret && String(req.headers.authorization || "") !== "Bearer " + secret) {
    return json(res, 401, { error: "Unauthorized" });
  }

  let result;
  let failure = null;
  try { result = await concerns.processNewTickets(req); }
  catch (e) { failure = e; result = { error: String(e && e.message ? e.message : e) }; }

  // a concern that passed its target date is reported to the staff once
  let overdue;
  try { overdue = await concerns.processOverdue(); }
  catch (e) { overdue = { error: String(e && e.message ? e.message : e) }; }

  if (failure) return json(res, 500, { error: "Processing failed", detail: String(failure && failure.message ? failure.message : failure), overdue });
  return json(res, 200, { ok: true, result, overdue });
};

module.exports.config = { maxDuration: 60 };
