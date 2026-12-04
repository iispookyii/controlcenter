/* ==========================================================================
   CONTROL CENTER — Student Concerns: e-mail templates
   The words of the automatic e-mails to students and staff. The layout stays
   in api/_mailer.js; this route only stores and previews the text.

     GET    /api/concerns/templates           -> the six templates
     PUT    /api/concerns/templates           -> { id, template } saves one
     DELETE /api/concerns/templates?id=<id>   -> back to the default text
     POST   /api/concerns/templates/preview   -> { id, template } renders it
                                                 with a sample ticket

   Same access as the Student Concerns dashboard (api/concerns.js canView).
   Records live in the database collection "concerns_templates", one per id:
   { id, template, updatedAt, updatedBy }.
   ========================================================================== */

const store = require("./_store");
const { json, preflight, requireSession, readJson, logAudit } = require("./_lib");
const mailer = require("./_mailer");
const concerns = require("./concerns");

const COLLECTION = mailer.COLLECTION;

const INFO = {
  acknowledgment: {
    label: "Received",
    description: "Sent to the student when a new answer in the form becomes a ticket."
  },
  pending: {
    label: "Pending",
    description: "Sent when the e-mail of a ticket that is still Pending is resent."
  },
  needs_more: {
    label: "Needs more info",
    description: "Sent when staff asks for more details or proof. Carries the upload link."
  },
  on_process: {
    label: "On-Process",
    description: "Sent when staff marks the ticket On-Process."
  },
  resolved: {
    label: "Resolved",
    description: "Sent when staff marks the ticket as resolved."
  },
  new_ticket: {
    label: "Staff notice",
    description: "Sent to the staff assigned to the concerns when a new ticket arrives. Needs an Email column in the sheet's Staff tab."
  }
};

async function entry(id) {
  let record = null;
  try { record = await store.get(COLLECTION, id); }
  catch (_) { record = null; } // the default text is still shown
  return {
    id,
    label: INFO[id].label,
    description: INFO[id].description,
    template: await mailer.getTemplate(id), // the stored text when it is valid, otherwise the default
    fields: mailer.fieldsFor(id),           // the form the editor shows
    isDefault: !record,
    updatedAt: record ? String(record.updatedAt || "") : "",
    updatedBy: record ? String(record.updatedBy || "") : ""
  };
}

module.exports = async (req, res) => {
  if (req.method === "OPTIONS") return preflight(res, "GET, POST, PUT, DELETE, OPTIONS");

  const check = await requireSession(req);
  if (!check.ok) return json(res, check.status, { error: check.error, detail: check.detail });

  let allowed;
  try { allowed = await concerns.canView(check.user); }
  catch (e) { return json(res, 503, { error: "Storage unavailable", detail: String(e && e.message || e) }); }
  if (!allowed) return json(res, 403, { error: "You do not have access to Student Concerns" });

  let url;
  try { url = new URL(req.url || "/api/concerns/templates", "http://localhost"); }
  catch (_) { url = new URL("/api/concerns/templates", "http://localhost"); }
  const isPreview = /\/preview\/?$/.test(url.pathname);

  // ---- GET: the templates, with the fields of each one ----
  if (req.method === "GET" && !isPreview) {
    try {
      const templates = [];
      for (const id of mailer.TEMPLATE_IDS) templates.push(await entry(id));
      return json(res, 200, { ok: true, storage: store.backend(), templates, placeholders: mailer.PLACEHOLDERS });
    } catch (e) {
      return json(res, 500, { error: "Could not load the e-mail templates", detail: String(e && e.message || e) });
    }
  }

  // ---- POST /preview: what the student would receive (nothing is saved) ----
  if (req.method === "POST" && isPreview) {
    let body;
    try { body = await readJson(req, 256 * 1024); }
    catch (e) { return json(res, e.status || 400, { error: e.message }); }
    const id = String((body && body.id) || "");
    if (!mailer.DEFAULT_TEMPLATES[id]) return json(res, 400, { error: "Unknown e-mail template." });
    let template;
    try { template = mailer.sanitizeTemplate(id, body && body.template, { strict: false }); }
    catch (e) { return json(res, 400, { error: e.message }); }
    return json(res, 200, { ok: true, preview: mailer.previewMail(id, template) });
  }

  // ---- PUT: save one template ----
  if (req.method === "PUT") {
    let body;
    try { body = await readJson(req, 256 * 1024); }
    catch (e) { return json(res, e.status || 400, { error: e.message }); }
    const id = String((body && body.id) || "");
    if (!mailer.DEFAULT_TEMPLATES[id]) return json(res, 400, { error: "Unknown e-mail template." });
    let template;
    try { template = mailer.sanitizeTemplate(id, body && body.template); }
    catch (e) { return json(res, 400, { error: e.message }); }

    const record = { id, template, updatedAt: new Date().toISOString(), updatedBy: String(check.user.email || "") };
    try {
      const existing = await store.get(COLLECTION, id);
      if (existing) await store.update(COLLECTION, id, record);
      else await store.create(COLLECTION, record);
    } catch (e) {
      return json(res, 503, { error: "The template could not be saved", detail: String(e && e.message || e) });
    }
    await logAudit(check.user, "concern_template_saved", id, `Subject: ${template.subject}`);
    return json(res, 200, { ok: true, template: await entry(id) });
  }

  // ---- DELETE: back to the default text ----
  if (req.method === "DELETE") {
    const id = String(url.searchParams.get("id") || "");
    if (!mailer.DEFAULT_TEMPLATES[id]) return json(res, 400, { error: "Unknown e-mail template." });
    try {
      const existing = await store.get(COLLECTION, id);
      if (existing) await store.remove(COLLECTION, id);
    } catch (e) {
      return json(res, 503, { error: "The template could not be reset", detail: String(e && e.message || e) });
    }
    await logAudit(check.user, "concern_template_reset", id, "Back to the default text");
    return json(res, 200, { ok: true, template: await entry(id) });
  }

  return json(res, 405, { error: "Method not allowed" });
};
