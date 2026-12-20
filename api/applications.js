/* ==========================================================================
   CONTROL CENTER — Exam & Membership application records (SKELETON)
   Endpoints:
     GET    /api/applications?type=exam|membership   -> the records of a type
     POST   /api/applications                        -> save one application
     PATCH  /api/applications/:id                     -> a status change

   This is the shape the prototype will use once there is a student sign-in.
   It is deliberately switched off until someone turns it on:

     EXAM_MEMBERSHIP_API=on

   With the variable unset the route answers 501 and touches nothing, so a
   deployment of this branch cannot start collecting exam or membership data by
   accident. Nothing here sends e-mail, writes to Drive/Sheets, takes a payment
   or talks to Canva — those are separate, later decisions.

   Storage: the shared collections store ("applications"), which is the generic
   Supabase cc_records table or db.json locally. No schema change is needed.
   ========================================================================== */

const store = require("./_store");
const { json, preflight, uid, readJson, requireAdmin, logAudit } = require("./_lib");

const TYPES = {
  exam: {
    module: "examapplications",
    // what the student may not edit once the record exists
    locked: ["email", "program", "batch", "eligibility"],
    statuses: ["submitted", "needs_correction", "reopened", "approved", "rejected"],
    initial: "submitted"
  },
  membership: {
    module: "membershipapplications",
    locked: ["email", "program", "batch", "result"],
    statuses: ["invite_ready", "submitted", "needs_correction", "reopened", "approved", "rejected"],
    initial: "invite_ready"
  }
};

/* submitted -> needs_correction / approved / rejected; needs_correction ->
   reopened; reopened -> submitted. Anything else is refused, so a record can
   never jump back from approved to submitted. */
const TRANSITIONS = {
  submitted: ["needs_correction", "approved", "rejected"],
  needs_correction: ["reopened"],
  reopened: ["submitted"],
  invite_ready: ["submitted", "needs_correction", "rejected"],
  approved: [],
  rejected: []
};

const PERSON_FIELDS = ["firstName", "middleName", "lastName"];
const PROFILE_FIELDS = [
  "eligibility", "homeAddress", "dateOfBirth", "gender", "civilStatus", "school",
  "schoolAddress", "course", "yearGraduated", "contact", "shippingAddress"
];

function enabled() {
  return String(process.env.EXAM_MEMBERSHIP_API || "").trim().toLowerCase() === "on";
}

function text(value, max = 200) {
  return String(value == null ? "" : value).trim().slice(0, max);
}

function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || ""));
}

class Fail extends Error {
  constructor(status, error) { super(error); this.status = status; this.error = error; }
}

function fail(status, error) { throw new Fail(status, error); }

/* The record the database keeps. Only known fields are copied, so a browser
   cannot park arbitrary data (or a status of its choosing) on the row. */
function buildRecord(body) {
  const type = text(body.type, 20).toLowerCase();
  const spec = TYPES[type];
  if (!spec) fail(400, "type must be exam or membership");

  const email = text(body.email, 160).toLowerCase();
  if (!isEmail(email)) fail(400, "A valid e-mail address is required");
  const program = text(body.program, 40);
  if (!program) fail(400, "program is required");
  const batch = text(body.batch, 60);
  if (!batch) fail(400, "batch is required");

  const names = {};
  for (const field of PERSON_FIELDS) names[field] = text(body[field], 80);
  if (!names.firstName || !names.lastName) fail(400, "firstName and lastName are required");

  const record = {
    id: uid("app_"),
    type,
    email,
    program,
    batch,
    ...names,
    status: spec.initial,
    prototype: true,
    history: []
  };
  if (type === "membership") record.result = "PASSED";
  else {
    const examDate = text(body.examDate, 20);
    if (examDate) record.examDate = examDate;
  }
  for (const field of PROFILE_FIELDS) {
    const value = text(body[field], 200);
    if (value) record[field] = value;
  }
  const certificateNumber = text(body.certificateNumber, 40);
  if (certificateNumber) record.certificateNumber = certificateNumber;
  return record;
}

function limitOf(url) {
  const asked = Number(url.searchParams.get("limit"));
  if (!Number.isFinite(asked) || asked <= 0) return 200;
  return Math.min(Math.floor(asked), 500);
}

async function list(req, res, url) {
  const type = text(url.searchParams.get("type"), 20).toLowerCase();
  const spec = TYPES[type];
  if (!spec) return json(res, 400, { ok: false, error: "type must be exam or membership" });

  const limit = limitOf(url);
  const rows = await store.list("applications");
  const mine = rows.filter(row => row && row.type === type);
  const records = mine.slice(0, limit).map(row => ({ ...row }));
  return json(res, 200, { ok: true, type, count: records.length, total: mine.length, applications: records });
}

async function show(req, res, id) {
  const record = await store.get("applications", id);
  if (!record) return json(res, 404, { ok: false, error: "Application not found" });
  return json(res, 200, { ok: true, application: record });
}

async function create(req, res) {
  let body;
  try { body = await readJson(req); }
  catch (e) { return json(res, e.status || 400, { ok: false, error: e.message }); }

  let record;
  try { record = buildRecord(body); }
  catch (e) {
    if (e instanceof Fail) return json(res, e.status, { ok: false, error: e.error });
    throw e;
  }

  /* One record per student, program and batch — the same rule the roster import
     uses, checked here because two requests can arrive together. */
  const existing = await store.list("applications");
  const clash = existing.find(row =>
    row && row.type === record.type &&
    String(row.email || "").toLowerCase() === record.email &&
    String(row.program || "").toLowerCase() === record.program.toLowerCase() &&
    String(row.batch || "").toLowerCase() === record.batch.toLowerCase()
  );
  if (clash) return json(res, 409, { ok: false, error: "An application for this student, program and batch already exists" });

  const saved = await store.create("applications", record);
  await logAudit(req.user, "application_created", record.email, `${record.type} · ${record.program} · ${record.batch}`);
  return json(res, 201, { ok: true, application: saved });
}

/* A membership name correction travels two ways:
     PATCH { nameCorrection: {firstName, middleName, lastName, reason} }  -> a pending request
     PATCH { decideCorrection: "approve" | "reject" }                     -> the staff decision
   The verified result, program, batch and certificate number never change; only
   the name on the membership record moves, and only when a request is approved. */
function readCorrection(body) {
  const source = body && typeof body.nameCorrection === "object" ? body.nameCorrection : null;
  if (!source) return null;
  const correction = {};
  for (const field of PERSON_FIELDS) correction[field] = text(source[field], 80);
  if (!correction.firstName || !correction.lastName) return { error: "A correction needs a first name and a last name" };
  correction.reason = text(source.reason, 300);
  return { correction };
}

function sameNames(a, b) {
  return PERSON_FIELDS.every(field => String(a[field] || "") === String(b[field] || ""));
}

async function patch(req, res, id) {
  let body;
  try { body = await readJson(req); }
  catch (e) { return json(res, e.status || 400, { ok: false, error: e.message }); }

  const record = await store.get("applications", id);
  if (!record) return json(res, 404, { ok: false, error: "Application not found" });

  const note = text(body.note, 500);
  const by = req.user ? req.user.email : "unknown";
  const at = new Date().toISOString();
  const history = Array.isArray(record.history) ? record.history.slice(-19) : [];
  const updates = { updatedAt: at };
  let action = "";

  const next = text(body.status, 40).toLowerCase();
  const asked = readCorrection(body);
  const decision = text(body.decideCorrection, 20).toLowerCase();

  if (!next && !asked && !decision) {
    return json(res, 400, { ok: false, error: "Send a status, a nameCorrection or a decideCorrection" });
  }

  /* ---- a status change ---- */
  if (next) {
    const allowed = TRANSITIONS[record.status] || [];
    if (!allowed.includes(next)) {
      return json(res, 400, {
        ok: false,
        error: `A ${record.status} application cannot become ${next}`,
        allowed
      });
    }
    updates.status = next;
    history.push({ at, from: record.status, to: next, note, by });
    action = "application_status";
    if (note) updates.note = note;
    /* the names a student proposed are applied only when staff approve them */
    if (next === "approved" && body.approveNames && record.nameCorrection) {
      for (const field of PERSON_FIELDS) {
        if (record.nameCorrection[field]) updates[field] = record.nameCorrection[field];
      }
      updates.nameCorrection = { ...record.nameCorrection, status: "approved", decidedAt: at };
    }
  }

  /* ---- asking for a correction ---- */
  if (asked) {
    if (asked.error) return json(res, 400, { ok: false, error: asked.error });
    if (["approved", "rejected"].includes(record.status)) {
      return json(res, 400, { ok: false, error: `A ${record.status} application cannot take a name correction` });
    }
    if (record.nameCorrection && record.nameCorrection.status === "pending") {
      return json(res, 409, { ok: false, error: "A correction is already waiting for a decision" });
    }
    if (sameNames(asked.correction, record)) {
      return json(res, 400, { ok: false, error: "That is already the name on the record" });
    }
    updates.nameCorrection = { ...asked.correction, status: "pending", at, askedBy: by };
    if (!next) {
      history.push({ at, from: record.status, to: record.status, note: `name correction asked: ${asked.correction.firstName} ${asked.correction.lastName}`, by });
      action = "application_correction_asked";
    }
  }

  /* ---- the staff decision ---- */
  if (decision) {
    if (!["approve", "reject"].includes(decision)) {
      return json(res, 400, { ok: false, error: "decideCorrection must be approve or reject" });
    }
    if (!record.nameCorrection || record.nameCorrection.status !== "pending") {
      return json(res, 400, { ok: false, error: "There is no name correction waiting" });
    }
    if (decision === "approve") {
      for (const field of PERSON_FIELDS) {
        if (record.nameCorrection[field]) updates[field] = record.nameCorrection[field];
      }
    }
    updates.nameCorrection = { ...record.nameCorrection, status: decision === "approve" ? "approved" : "rejected", decidedAt: at, decidedBy: by };
    history.push({ at, from: record.status, to: record.status, note: `name correction ${decision === "approve" ? "approved" : "rejected"}${note ? `: ${note}` : ""}`, by });
    action = "application_correction_decided";
  }

  updates.history = history;
  const saved = await store.update("applications", id, updates);
  await logAudit(req.user, action, record.email, `${record.status}${updates.status ? ` -> ${updates.status}` : ""}`);
  return json(res, 200, { ok: true, application: saved });
}

module.exports = async (req, res) => {
  if (req.method === "OPTIONS") return preflight(res, "GET, POST, PATCH, OPTIONS");

  if (!enabled()) {
    return json(res, 501, {
      ok: false,
      error: "The Exam and Membership application API is a prototype and is switched off",
      detail: "Set EXAM_MEMBERSHIP_API=on to enable it. Nothing is stored while it is off."
    });
  }

  const url = new URL(req.url || "/", "http://localhost");
  const method = req.method;
  const idMatch = url.pathname.match(/^\/api\/applications\/([^/]+)$/);

  try {
    const typeParam = text(url.searchParams.get("type"), 20).toLowerCase();
    const wanted = idMatch ? null : TYPES[typeParam] ? TYPES[typeParam].module : "examapplications";

    if (method === "GET" && url.pathname === "/api/applications") {
      const check = await requireAdmin(req, "examapplications");
      if (!check.ok) return json(res, check.status, { ok: false, error: check.error });
      if (!TYPES[typeParam]) return json(res, 400, { ok: false, error: "type must be exam or membership" });
      if (!(await requireAdmin(req, TYPES[typeParam].module)).ok) {
        return json(res, 403, { ok: false, error: "This account does not have access to that module" });
      }
      return await list(req, res, url);
    }

    const check = await requireAdmin(req, wanted || "examapplications");
    if (!check.ok) return json(res, check.status, { ok: false, error: check.error });
    req.user = check.user;

    if (method === "POST" && url.pathname === "/api/applications") {
      let body;
      try { body = req.body && typeof req.body === "object" ? req.body : await readJson(req); }
      catch (e) { return json(res, e.status || 400, { ok: false, error: e.message }); }
      const type = text(body.type, 20).toLowerCase();
      if (!TYPES[type]) return json(res, 400, { ok: false, error: "type must be exam or membership" });
      if (!(await requireAdmin(req, TYPES[type].module)).ok) {
        return json(res, 403, { ok: false, error: "This account does not have access to that module" });
      }
      req.body = body;
      return await create(req, res);
    }

    if (method === "GET" && idMatch) {
      const record = await store.get("applications", idMatch[1]);
      if (!record) return json(res, 404, { ok: false, error: "Application not found" });
      if (!(await requireAdmin(req, TYPES[record.type] ? TYPES[record.type].module : "examapplications")).ok) {
        return json(res, 403, { ok: false, error: "This account does not have access to that module" });
      }
      return await show(req, res, idMatch[1]);
    }

    if (method === "PATCH" && idMatch) {
      const record = await store.get("applications", idMatch[1]);
      if (!record) return json(res, 404, { ok: false, error: "Application not found" });
      if (!(await requireAdmin(req, TYPES[record.type] ? TYPES[record.type].module : "examapplications")).ok) {
        return json(res, 403, { ok: false, error: "This account does not have access to that module" });
      }
      return await patch(req, res, idMatch[1]);
    }

    return json(res, 404, { ok: false, error: "Not found" });
  } catch (e) {
    const status = e && e.status ? e.status : 500;
    return json(res, status, { ok: false, error: e && (e.error || e.message) || "Unexpected error" });
  }
};

module.exports.TYPES = TYPES;
module.exports.TRANSITIONS = TRANSITIONS;
module.exports.enabled = enabled;
