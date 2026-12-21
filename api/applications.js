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
const google = require("./_google");
const student = require("./_student");
const awarding = require("./_awarding.js");
const { json, preflight, uid, readJson, requireAdmin, logAudit } = require("./_lib");
const mailer = require("./_mailer");
const trackingMail = require("./_tracking-mail");
const trackingTemplate = require("./_tracking-template");

/* Where a finished PDF is kept. Each module may have its own folder (the Drive
   already has "EXAM APPLICATION FILES" and a membership folder); one shared
   folder is the fallback. Unset everywhere means files are not stored at all:
   the route says so instead of writing anywhere. */
const env = name => String(process.env[name] || "").trim();
/* Made once in Drive, kept here by id. A signature or a 2x2 photo lands in the
   exam folder; a membership document lands in the membership folder. */
const SUBFOLDERS = {
  signatures: "1e6Vdr0e2mr7OeUJIyqkkxWG3hCF7FCAY",
  photos: "1EVAJ__St5bz58Ixlru61JP7rq9rYs_A2",
  payments: "16JrjqZKfnn3oYTDqQ2REDbJN3UaAvHza"
};
const PDF_FOLDERS = () => ({
  exam: env("APPLICATIONS_EXAM_FOLDER_ID") || env("APPLICATIONS_DRIVE_FOLDER_ID"),
  membership: env("APPLICATIONS_MEMBERSHIP_FOLDER_ID") || env("APPLICATIONS_DRIVE_FOLDER_ID")
});
/* Where a kind of document belongs, and which top-level folder holds it. An
   env var wins when one is set, so the office can move a folder without a code
   change; otherwise the folder made for this prototype is used. */
const SUBFOLDER_FOR = {
  signature: { key: "signatures", variable: "APPLICATIONS_SIGNATURE_FOLDER_ID" },
  photo: { key: "photos", variable: "APPLICATIONS_PHOTO_FOLDER_ID" },
  payment: { key: "payments", variable: "APPLICATIONS_PAYMENT_FOLDER_ID" }
};
function targetFolder(type, kind) {
  const spec = SUBFOLDER_FOR[kind];
  if (!spec) return "";
  return env(spec.variable) || SUBFOLDERS[spec.key] || pdfFolderFor(type);
}
/* true when at least one folder is configured, whichever module it belongs to */
const anyPdfFolder = () => Boolean(PDF_FOLDERS().exam || PDF_FOLDERS().membership);
const pdfFolderFor = type => PDF_FOLDERS()[type] || "";
const folderVariableFor = type => (type === "membership" ? "APPLICATIONS_MEMBERSHIP_FOLDER_ID" : "APPLICATIONS_EXAM_FOLDER_ID");
const PDF_MAX_BYTES = 1024 * 1024;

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
    statuses: ["invite_ready", "submitted", "needs_correction", "reopened", "approved", "shipped", "rejected"],
    initial: "invite_ready"
  }
};

/* submitted -> needs_correction / approved / rejected; needs_correction ->
   reopened; reopened -> submitted; approved -> shipped (a membership card that
   has left the office). Anything else is refused, so a record can never jump
   back from shipped to submitted. */
const TRANSITIONS = {
  submitted: ["needs_correction", "approved", "rejected"],
  needs_correction: ["reopened"],
  reopened: ["submitted"],
  invite_ready: ["submitted", "needs_correction", "rejected"],
  approved: ["shipped"],
  shipped: [],
  rejected: []
};

/* Only a membership record travels: an exam application has no card to hand to
   a courier, so "shipped" is never offered there. */
function nextStatuses(record) {
  const allowed = TRANSITIONS[(record && record.status) || ""] || [];
  return record && record.type === "membership" ? allowed.slice() : allowed.filter(status => status !== "shipped");
}

/* How a membership card travels: the courier that took it and the number the
   institute or the student can be given. "Emailed" is a note, not a send — this
   module never sends e-mail, so staff record that the tracking went out. */
const COURIERS = ["J&T", "LBC", "Lalamove", "2GO", "DHL", "Philpost", "Pickup", "Other"];

/* The exact sentence the student agrees to when they submit their own details.
   The text is stored with the record, so changing the wording later cannot
   rewrite what a past applicant consented to. */
const CONSENT_TEXT = "I agree that the signature I submit may be used on my Membership ID if I pass the exam.";

/* What a signed-in student may fill in themselves. Names go through the name
   correction flow, and e-mail, program, batch, eligibility, result and exam date
   stay locked to the office. */
const STUDENT_EDITABLE = [
  "homeAddress", "dateOfBirth", "gender", "civilStatus", "school", "schoolAddress",
  "course", "yearGraduated", "contact", "shippingAddress"
];

/* A status in which the student is not the one who has to act */
const STUDENT_WAITS = ["needs_correction", "approved", "rejected"];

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

/* A claim code is never part of a response. Only the moment a code is made is
   it ever shown, and only to the staff member who made it. */
function publicRecord(row) {
  if (!row || typeof row !== "object") return row;
  const copy = { ...row };
  /* Who awards this program's designation — the same table the result e-mails
     read, so the seal on the page and the institute in the letter agree. */
  copy.awarding = awarding.forProgram(row.program);
  delete copy.claimCodeHash;
  delete copy.claimSalt;
  delete copy.claimAttempts;
  delete copy.claimLockedUntil;
  return copy;
}

function withClaim(record, code) {
  const body = { ok: true, application: publicRecord(record) };
  if (code) {
    body.claimCode = code;
    body.claimNote = "Shown once. Give it to the student; only the hash is kept on the record.";
  }
  return body;
}

/* How many records one list answer carries. 500 is the whole of a full batch,
   and it is also the ceiling: a bigger answer would be a slow response, so a
   caller above 500 is narrowed rather than served. */
const LIST_MAX = 500;
function limitOf(url) {
  const asked = Number(url.searchParams.get("limit"));
  if (!Number.isFinite(asked) || asked <= 0) return LIST_MAX;
  return Math.min(Math.floor(asked), LIST_MAX);
}

/* A list row carries what the table draws and nothing else: the history of one
   record can be twenty entries, and 500 of those would be a needlessly large
   answer. GET /api/applications/:id still returns the whole record. */
function listRecord(row) {
  const copy = publicRecord(row);
  if (!copy || typeof copy !== "object") return copy;
  copy.historyCount = Array.isArray(row.history) ? row.history.length : 0;
  delete copy.history;
  return copy;
}

async function list(req, res, url) {
  const type = text(url.searchParams.get("type"), 20).toLowerCase();
  const spec = TYPES[type];
  if (!spec) return json(res, 400, { ok: false, error: "type must be exam or membership" });

  const limit = limitOf(url);
  const rows = await store.list("applications");
  const mine = rows.filter(row => row && row.type === type);
  const records = mine.slice(0, limit).map(listRecord);
  /* total is everything saved; count is what this answer carries. A caller that
     sees count < total knows to narrow the filter (or ask for a bigger limit). */
  return json(res, 200, { ok: true, type, count: records.length, total: mine.length, limit, applications: records });
}

async function show(req, res, id) {
  const record = await store.get("applications", id);
  if (!record) return json(res, 404, { ok: false, error: "Application not found" });
  return json(res, 200, { ok: true, application: publicRecord(record) });
}

/* The saved Phase 2 batches (api/blogger.js → blogger_existing_results) are the
   official results. A membership record takes its result and certificate number
   from there, never from the request body. */
async function phaseTwoResult(email, program, batch) {
  const lc = value => String(value || "").trim().toLowerCase();
  let batches;
  try { batches = await store.list("blogger_existing_results"); }
  catch (e) { return { unavailable: true, error: String(e && e.message || e) }; }
  for (const entry of Array.isArray(batches) ? batches : []) {
    for (const student of (entry && entry.students) || []) {
      if (lc(student.email) !== lc(email)) continue;
      if (program && lc(student.program) !== lc(program)) continue;
      if (batch && lc(student.batch) !== lc(batch)) continue;
      return { batch: entry.id, student };
    }
  }
  return { student: null };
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

  /* ---- a membership record only exists for a confirmed passer ---- */
  if (record.type === "membership") {
    /* The exam list the office uploaded is the source of truth for the program
       and the batch: a membership is made for the program and batch the student
       actually sat, and the record names the exam application it came from. A
       request naming another program or batch is refused, never quietly
       rewritten — a wrong batch is a wrong certificate. */
    const exams = existing.filter(row => row && row.type === "exam" &&
      String(row.email || "").toLowerCase() === record.email);
    if (exams.length) {
      const same = exams.find(row =>
        String(row.program || "").toLowerCase() === record.program.toLowerCase() &&
        String(row.batch || "").toLowerCase() === record.batch.toLowerCase());
      if (!same) {
        return json(res, 409, {
          ok: false,
          error: "This program and batch are not on the student's exam application",
          detail: `On the exam list: ${exams.map(row => `${row.program} · ${row.batch}`).join("; ")}`
        });
      }
      record.program = same.program;
      record.batch = same.batch;
      record.batchSource = {
        source: "exam-list",
        applicationId: same.id,
        program: same.program,
        batch: same.batch,
        verifiedAt: new Date().toISOString()
      };
    } else if (record.batchSource === undefined) {
      record.batchSource = { source: "phase2", note: "No exam application for this student; the batch comes from the Phase 2 result" };
    }
    const proof = await phaseTwoResult(record.email, record.program, record.batch);
    if (proof.student) {
      if (proof.student.result !== "PASSED") {
        return json(res, 409, {
          ok: false,
          error: "That student is not a PASSED result in Phase 2",
          detail: `Phase 2 row ${proof.student.line}: ${proof.student.result || "no result"}`
        });
      }
      record.result = "PASSED";
      if (proof.student.certNumber) record.certificateNumber = proof.student.certNumber;
      record.resultSource = { source: "phase2", batch: proof.batch, line: proof.student.line, verifiedAt: new Date().toISOString() };
    } else {
      record.resultSource = {
        source: proof.unavailable ? "unavailable" : "unverified",
        note: proof.unavailable
          ? "The saved Phase 2 results could not be read"
          : "No saved Phase 2 batch covers this program and batch yet",
        at: new Date().toISOString()
      };
    }
  }

  /* A claim code is made only when student sign-in is configured. While it is
     not, no code exists and nobody can pretend to sign in. */
  let claimCode = "";
  if (student.configured()) {
    const claim = student.issueClaim(record.email);
    claimCode = claim.code;
    const { code, ...stored } = claim;
    Object.assign(record, stored);
  }

  const saved = await store.create("applications", record);
  await logAudit(req.user, "application_created", record.email, `${record.type} · ${record.program} · ${record.batch}`);
  return json(res, 201, withClaim(saved, claimCode || null));
}

/* A membership name correction travels two ways:
     PATCH { nameCorrection: {firstName, middleName, lastName, reason} }  -> a pending request
     PATCH { decideCorrection: "approve" | "reject" }                     -> the staff decision
   The verified result, program, batch and certificate number never change; only
   the name on the membership record moves, and only when a request is approved. */
/* {courier, trackingNumber, emailedAt} from a PATCH body, or null when the
   caller said nothing about shipping. Nothing is invented: an empty block is an
   error the caller sees. */
function readShipping(body) {
  const raw = body && body.shipping;
  if (!raw) return null;
  if (typeof raw !== "object") return { error: "shipping must be an object" };
  const courier = text(raw.courier, 40);
  const trackingNumber = text(raw.trackingNumber, 60);
  const emailedAt = raw.trackingEmailed === true || raw.emailedAt === true;
  if (!courier && !trackingNumber && !emailedAt) return null;
  if (courier && !COURIERS.some(name => name.toLowerCase() === courier.toLowerCase())) {
    return { error: `Unknown courier “${courier}”`, couriers: COURIERS };
  }
  return { values: { courier, trackingNumber, emailedAt } };
}

/* The office's own words for the tracking notice. A missing or unreadable row is
   the default, never an error that stops a send. */
async function readTrackingTemplate() {
  try {
    const row = await store.get(trackingTemplate.COLLECTION, trackingTemplate.ID);
    return trackingTemplate.sanitize(row || {});
  } catch (_) {
    return trackingTemplate.defaults();
  }
}

async function trackingTemplateRoute(req, res, method) {
  const check = await requireAdmin(req, "membershipapplications");
  if (!check.ok) return json(res, check.status || 403, { ok: false, error: check.error });
  if (method === "GET") {
    const stored = await readTrackingTemplate();
    return json(res, 200, {
      ok: true,
      subject: stored.subject,
      body: stored.body,
      defaults: trackingTemplate.defaults(),
      placeholders: trackingTemplate.PLACEHOLDERS,
      preview: trackingMail.preview(stored)
    });
  }
  let body;
  try { body = await readJson(req); }
  catch (e) { return json(res, e.status || 400, { ok: false, error: e.message }); }
  const checked = trackingTemplate.validate(body);
  if (!checked.ok) return json(res, 400, { ok: false, error: checked.error });
  const existing = await store.get(trackingTemplate.COLLECTION, trackingTemplate.ID);
  const row = {
    id: trackingTemplate.ID,
    ...checked.template,
    updatedAt: new Date().toISOString(),
    updatedBy: req.user ? req.user.email : "unknown"
  };
  if (existing) await store.update(trackingTemplate.COLLECTION, trackingTemplate.ID, row);
  else await store.create(trackingTemplate.COLLECTION, row);
  await logAudit(req.user, "tracking_template_saved", trackingTemplate.ID, checked.template.subject.slice(0, 60));
  return json(res, 200, {
    ok: true,
    subject: checked.template.subject,
    body: checked.template.body,
    defaults: trackingTemplate.defaults(),
    placeholders: trackingTemplate.PLACEHOLDERS,
    preview: trackingMail.preview(checked.template)
  });
}

/* The tracking goes to the member once, when the number is written. A send that
   fails never loses the record: the courier and the number are already saved,
   and the reason is returned to the page so somebody can send it again. */
async function sendTrackingMail(record) {
  const email = String((record && record.email) || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "The record has no usable e-mail address", code: "no_address" };
  }
  if (!record.shipping || !record.shipping.trackingNumber) {
    return { ok: false, error: "There is no tracking number on the record yet", code: "no_tracking" };
  }
  const stored = await readTrackingTemplate();
  const sent = await mailer.sendMail({
    to: email,
    toName: trackingMail.fullName(record) || email,
    subject: trackingMail.subject(record, stored),
    text: trackingMail.text(record, stored),
    html: trackingMail.html(record, stored)
  });
  return sent.ok ? { ok: true, id: sent.id } : { ok: false, error: sent.error, code: sent.code || "" };
}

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
  const shipping = readShipping(body);

  const membershipNumber = text(body.membershipNumber, 40);

  if (!next && !asked && !decision && !body.reissueClaimCode && body.reuseProfile !== true && !shipping && body.sendTracking !== true && !membershipNumber) {
    return json(res, 400, { ok: false, error: "Send a status, a nameCorrection, a decideCorrection, reissueClaimCode, reuseProfile, shipping, sendTracking or membershipNumber" });
  }

  /* ---- the institute's own number for the member ----
     Written on the card by the institute, so it is recorded on the record and
     printed on the sheet; it does not exist before the card does. */
  if (membershipNumber) {
    if (record.type !== "membership") {
      return json(res, 400, { ok: false, error: "Only a membership card carries a membership number" });
    }
    if (!["approved", "shipped"].includes(record.status)) {
      return json(res, 409, {
        ok: false,
        error: `A ${record.status} membership has no card yet, so there is no number to record`
      });
    }
    updates.membershipNumber = membershipNumber;
    history.push({ at, from: record.status, to: record.status, note: `membership no. recorded: ${membershipNumber}`, by });
    action = action || "application_membership_number";
  }

  /* ---- reuse the profile the student already filled in for the exam ----
     Field by field: an empty membership field takes the exam value, a field
     that already has one is left alone. Nothing is guessed and nothing is
     overwritten silently. */
  if (body.reuseProfile === true) {
    const rows = await store.list("applications");
    const exam = rows.find(row => row && row.type === "exam"
      && String(row.email || "").toLowerCase() === String(record.email || "").toLowerCase());
    if (!exam) return json(res, 404, { ok: false, error: "No exam record for this student yet" });

    const copied = {};
    const kept = [];
    for (const field of STUDENT_EDITABLE) {
      const value = text(exam[field], 300);
      if (!value) continue;
      if (text(record[field], 300)) { kept.push(field); continue; }
      copied[field] = value;
    }
    if (!Object.keys(copied).length) {
      return json(res, 409, {
        ok: false,
        error: kept.length ? "This membership record already has every profile field" : "The exam record has no profile details to reuse",
        kept
      });
    }
    history.push({ at, from: record.status, to: record.status, note: `profile reused from the exam record: ${Object.keys(copied).join(", ")}`, by });
    const saved = await store.update("applications", record.id, { ...copied, updatedAt: at, history });
    await logAudit(req.user, "application_profile_reused", record.email, `membership · ${Object.keys(copied).join(", ")}`);
    return json(res, 200, { ok: true, application: publicRecord(saved), copied: Object.keys(copied), kept });
  }

  /* ---- the card leaves the office ----
     Only an approved membership travels. The courier and the tracking number are
     kept on the record (and in its history) instead of in a spreadsheet beside
     it, so whoever answers the student's question can see where the card is. */
  if (shipping) {
    if (shipping.error) return json(res, 400, { ok: false, error: shipping.error });
    if (record.type !== "membership") {
      return json(res, 400, { ok: false, error: "Only a membership card is shipped" });
    }
    if (!["approved", "shipped"].includes(record.status)) {
      return json(res, 409, {
        ok: false,
        error: `A ${record.status} membership is not approved yet, so there is nothing to ship`
      });
    }
    const before = record.shipping && typeof record.shipping === "object" ? record.shipping : {};
    const merged = { ...before };
    for (const field of ["courier", "trackingNumber"]) {
      if (shipping.values[field]) merged[field] = shipping.values[field];
    }
    if (!merged.trackingNumber && !merged.courier) {
      return json(res, 400, { ok: false, error: "Give the courier or the tracking number" });
    }
    if (shipping.values.emailedAt) {
      merged.emailedAt = at;
      merged.emailedBy = by;
    }
    if (!merged.shippedAt) {
      merged.shippedAt = at;
      merged.shippedBy = by;
    }
    updates.shipping = merged;
    if (record.status === "approved") {
      updates.status = "shipped";
      history.push({
        at, from: record.status, to: "shipped", by,
        note: [merged.courier, merged.trackingNumber].filter(Boolean).join(" · ") + (note ? ` — ${note}` : "")
      });
      action = "application_shipped";
    } else if (shipping.values.emailedAt) {
      history.push({ at, from: record.status, to: record.status, note: `tracking sent: ${[merged.courier, merged.trackingNumber].filter(Boolean).join(" · ")}`, by });
      action = "application_tracking_sent";
    } else {
      history.push({ at, from: record.status, to: record.status, note: `courier details updated: ${[merged.courier, merged.trackingNumber].filter(Boolean).join(" · ")}`, by });
      action = "application_shipping_updated";
    }
  }

  /* ---- a status change ---- */
  if (next) {
    const allowed = nextStatuses(record);
    if (!allowed.includes(next)) {
      return json(res, 400, {
        ok: false,
        error: `A ${record.status} application cannot become ${next}`,
        allowed
      });
    }
    if (next === "shipped" && !updates.shipping) {
      return json(res, 400, {
        ok: false,
        error: "Marking a card shipped needs the courier or the tracking number — send shipping together with the status"
      });
    }
    updates.status = next;
    history.push({ at, from: record.status, to: next, note, by });
    action = action || "application_status";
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

  /* ---- a fresh claim code, for a student who lost the slip ---- */
  let reissued = "";
  if (body.reissueClaimCode) {
    if (!student.configured()) {
      return json(res, 400, {
        ok: false,
        error: "Student sign-in is not configured",
        detail: "Set STUDENT_SESSION_SECRET (16+ characters) before handing out a claim code."
      });
    }
    const claim = student.issueClaim(record.email);
    reissued = claim.code;
    const { code, ...stored } = claim;
    Object.assign(updates, stored);
    history.push({ at, from: record.status, to: record.status, note: "claim code reissued", by });
    action = action || "application_claim_reissued";
  }

  updates.history = history;
  let saved = await store.update("applications", id, updates);
  await logAudit(req.user, action, record.email, `${record.status}${updates.status ? ` -> ${updates.status}` : ""}`);

  /* ---- the tracking e-mail ----
     Sent once, when a membership that is on its way has a tracking number and
     no send recorded yet. body.sendTracking asks for it explicitly on a record
     that was shipped before this existed. A failure is reported, never hidden,
     and never blocks the write that already happened. */
  let emailed = null;
  const onItsWay = saved && saved.type === "membership" && saved.status === "shipped";
  const wantsMail = onItsWay && saved.shipping && saved.shipping.trackingNumber
    && (body.sendTracking === true || !saved.shipping.emailedAt);
  if (wantsMail) {
    /* The words, the network or Gmail itself can fail; none of that may turn a
       tracking number that is already saved into an error page. */
    let sent;
    try {
      sent = await sendTrackingMail(saved);
    } catch (e) {
      sent = { ok: false, error: String((e && e.message) || e || "The e-mail could not be sent"), code: "exception" };
    }
    const at2 = new Date().toISOString();
    const shippingNow = { ...(saved.shipping || {}) };
    if (sent.ok) {
      shippingNow.emailedAt = at2;
      shippingNow.emailedBy = req.user ? req.user.email : "unknown";
      delete shippingNow.emailError;
      emailed = { ok: true, at: at2, to: saved.email };
      action = "application_tracking_emailed";
    } else {
      shippingNow.emailError = String(sent.error || "The e-mail could not be sent");
      emailed = { ok: false, error: sent.error, code: sent.code || "", to: saved.email };
      action = "application_tracking_email_failed";
    }
    const after = Array.isArray(saved.history) ? saved.history.slice(-19) : [];
    after.push({
      at: at2, from: saved.status, to: saved.status, by: req.user ? req.user.email : "unknown",
      note: sent.ok ? `tracking e-mailed to ${saved.email}` : `tracking e-mail failed: ${sent.error}`
    });
    saved = await store.update("applications", id, { shipping: shippingNow, history: after, updatedAt: at2 });
    if (sent.ok) await logAudit(req.user, "application_tracking_emailed", saved.email, saved.shipping.trackingNumber);
  }

  const body200 = withClaim(saved, reissued || null);
  if (emailed) body200.emailed = emailed;
  return json(res, 200, body200);
}

/* ---------- the student side ----------
   A student never touches a status, a result, a PDF or another student's
   record. Sign-in needs a claim code issued by staff, and every attempt is
   counted outside the record so a wrong e-mail cannot lock somebody else out. */

async function claimEntry(email) {
  const found = await store.find("application_claims", row => row && row.email === email);
  if (found) return found;
  return store.create("application_claims", { id: uid("claim_"), email, attempts: 0, lockedUntil: null, lastAttemptAt: null });
}

async function signIn(req, res) {
  if (!student.configured()) {
    return json(res, 503, {
      ok: false,
      error: "Student sign-in is switched off",
      detail: "Set STUDENT_SESSION_SECRET (16+ characters) to enable it. The staff screens work without it."
    });
  }
  let body;
  try { body = await readJson(req); }
  catch (e) { return json(res, e.status || 400, { ok: false, error: e.message }); }

  const email = student.normalizeEmail(body.email);
  const code = text(body.code, 40);
  if (!isEmail(email) || !code) return json(res, 400, { ok: false, error: "email and code are required" });

  const entry = await claimEntry(email);
  if (entry.lockedUntil && Date.parse(entry.lockedUntil) > Date.now()) {
    return json(res, 429, {
      ok: false,
      error: "Too many wrong codes for this e-mail",
      detail: `Try again after ${entry.lockedUntil}. Ask the office for a new claim code if the slip is lost.`
    });
  }

  const rows = (await store.list("applications")).filter(row => row && row.email === email);
  const match = rows.find(row => student.checkClaim(row, code));
  if (!match) {
    const attempts = Number(entry.attempts || 0) + 1;
    const updates = { attempts, lastAttemptAt: new Date().toISOString() };
    if (attempts >= student.MAX_ATTEMPTS) {
      updates.attempts = 0;
      updates.lockedUntil = new Date(Date.now() + student.LOCK_MS).toISOString();
    }
    await store.update("application_claims", entry.id, updates);
    return json(res, 401, {
      ok: false,
      error: "That e-mail and code do not match a saved application",
      detail: "The code is on the slip from the office and looks like ABCD-EFGH. It is checked against the saved record only."
    });
  }

  if (entry.attempts || entry.lockedUntil) {
    await store.update("application_claims", entry.id, { attempts: 0, lockedUntil: null });
  }
  const session = student.signSession(email);
  await logAudit({ email }, "application_student_signed_in", email, `${rows.length} record(s)`);
  return json(res, 200, {
    ok: true,
    email,
    token: session.token,
    expiresAt: session.expiresAt,
    applications: rows.map(publicRecord)
  });
}

async function mine(req, res, session) {
  const rows = (await store.list("applications")).filter(row => row && row.email === session.email);
  /* The page draws its form from these three values, so the sentence the
     student ticks is always the one the server stores. */
  return json(res, 200, {
    ok: true,
    email: session.email,
    expiresAt: session.expiresAt,
    count: rows.length,
    applications: rows.map(publicRecord),
    consentText: CONSENT_TEXT,
    studentFields: STUDENT_EDITABLE,
    waitsForStudent: STUDENT_WAITS
  });
}

/* body.submission = { details: { ... }, consent: true } */
function readSubmission(body) {
  const asked = body && body.submission;
  if (!asked || typeof asked !== "object" || Array.isArray(asked)) {
    return { error: "submission is required" };
  }
  const details = asked.details && typeof asked.details === "object" ? asked.details : {};
  const unknown = Object.keys(details).filter(key => !STUDENT_EDITABLE.includes(key));
  if (unknown.length) {
    return { error: `The office keeps these fields: ${unknown.join(", ")}`, locked: true };
  }
  if (asked.consent !== true) return { error: "The consent box has to be ticked before submitting" };
  const clean = {};
  for (const key of STUDENT_EDITABLE) {
    if (details[key] === undefined) continue;
    const value = text(details[key], 300);
    if (!value) return { error: `${key} cannot be empty` };
    clean[key] = value;
  }
  if (!Object.keys(clean).length) return { error: "At least one detail is required" };
  return { details: clean };
}

/* A student filling in and submitting their own application: the details they
   own, the consent they ticked with its exact wording, and the status that tells
   the staff it is ready to review. */
async function studentSubmission(res, record, body, session) {
  const asked = readSubmission(body);
  if (asked.error) return json(res, asked.locked ? 403 : 400, { ok: false, error: asked.error });
  /* A membership form opens only when the office has released the result: a
     result confirmed by a saved Phase 2 batch. Seeing a passing running grade
     does not open it, and neither does a record the batch never covered. */
  if (record.type === "membership") {
    const source = record.resultSource && record.resultSource.source;
    if (source !== "phase2") {
      return json(res, 409, {
        ok: false,
        error: "Your exam result has not been released yet, so the membership form is still closed. A passing grade on its own does not open it; wait for the office's result letter."
      });
    }
    /* The receipt is stored before the application is filed, so a submission
       with no receipt on the record is refused here as well as on the page. */
    const files = record.files || {};
    if (!files.payment) {
      return json(res, 409, {
        ok: false,
        error: "Attach the proof of payment first: the receipt is saved to the office's Drive before the application is filed."
      });
    }
  }
  if (STUDENT_WAITS.includes(record.status)) {
    return json(res, 409, {
      ok: false,
      error: record.status === "needs_correction"
        ? "The office is reviewing a correction. Wait for it to be reopened."
        : `A ${record.status} application cannot be submitted again`
    });
  }

  const at = new Date().toISOString();
  const history = Array.isArray(record.history) ? record.history.slice(-19) : [];
  history.push({
    at,
    from: record.status,
    to: "submitted",
    note: `details submitted by the student with consent (${Object.keys(asked.details).join(", ")})`,
    by: session.email
  });

  const saved = await store.update("applications", record.id, {
    ...asked.details,
    status: "submitted",
    submittedAt: at,
    submittedBy: session.email,
    consent: { text: CONSENT_TEXT, at, by: session.email },
    updatedAt: at,
    history
  });
  await logAudit({ email: session.email }, "application_submitted", record.email, `${record.type} · student session`);
  return json(res, 200, { ok: true, application: publicRecord(saved) });
}

/* The signature, the 2x2 photo and the proof of payment are the student's own
   documents, so a signed-in student may send them. Each one goes to its own
   Drive subfolder, and only the file record comes back to the browser. */
async function studentDocuments(res, record, body, session) {
  const asked = body && body.documents;
  if (!asked || typeof asked !== "object" || Array.isArray(asked)) {
    return json(res, 400, { ok: false, error: "documents is required" });
  }
  const allowed = FILE_KIND_FOR[record.type] || [];
  const kinds = Object.keys(asked).filter(kind => typeof asked[kind] === "string" && asked[kind].trim());
  if (!kinds.length) return json(res, 400, { ok: false, error: `Send a ${allowed.join(" or ")} (base64)` });
  const wrong = kinds.filter(kind => !allowed.includes(kind));
  if (wrong.length) {
    return json(res, 403, {
      ok: false,
      error: `A ${record.type} application takes ${allowed.join(" or ")}`,
      detail: `Not a document of this application: ${wrong.join(", ")}`
    });
  }

  const at = new Date().toISOString();
  const files = { ...(record.files || {}) };
  const stored = {};
  const history = Array.isArray(record.history) ? record.history.slice(-19) : [];

  for (const kind of kinds) {
    const folderId = targetFolder(record.type, kind);
    if (!folderId) {
      return json(res, 503, {
        ok: false,
        error: "File storage is not configured for application records",
        detail: `Set ${folderVariableFor(record.type)} (or APPLICATIONS_DRIVE_FOLDER_ID) to a Drive folder. Nothing was stored.`
      });
    }
    const read = readFileBody({ file: asked[kind] });
    if (read.error) return json(res, 400, { ok: false, error: `${kind}: ${read.error}` });

    const type = String(record.type || "application").toUpperCase();
    const name = `ACTI-${type}-${kind.toUpperCase()}-${record.id}.${read.ext}`;
    let uploaded;
    try {
      uploaded = await google.driveUpload({ folderId, name, mimeType: read.mimeType, content: read.bytes });
    } catch (error) {
      return json(res, 502, { ok: false, error: `The ${kind} could not be stored`, detail: String((error && error.message) || error) });
    }
    files[kind] = {
      id: uploaded.id,
      name: uploaded.name || name,
      url: uploaded.url,
      mimeType: read.mimeType,
      size: read.bytes.length,
      uploadedAt: at,
      uploadedBy: session.email
    };
    stored[kind] = files[kind];
    history.push({ at, from: record.status, to: record.status, note: `${kind} sent by the student: ${files[kind].name}`, by: session.email });
  }

  const saved = await store.update("applications", record.id, { files, updatedAt: at, history });
  await logAudit({ email: session.email }, "application_documents", record.email, kinds.join(", "));
  return json(res, 200, { ok: true, kinds, files: stored, application: publicRecord(saved) });
}

async function studentPatch(req, res, id, session) {
  const record = await store.get("applications", id);
  /* the same answer for "not yours" and "not there": nothing to learn by id */
  if (!record || record.email !== session.email) return json(res, 404, { ok: false, error: "Application not found" });

  let body;
  try { body = await readJson(req); }
  catch (e) { return json(res, e.status || 400, { ok: false, error: e.message }); }

  const keys = Object.keys(body || {});
  const STUDENT_KEYS = ["nameCorrection", "submission", "documents"];
  const extra = keys.filter(key => !STUDENT_KEYS.includes(key));
  if (extra.length) {
    return json(res, 403, {
      ok: false,
      error: "A student can only ask for a name correction, submit their own details or send their documents",
      detail: `Not allowed from a student session: ${extra.join(", ")}`
    });
  }
  for (const pair of [["submission", "nameCorrection"], ["submission", "documents"], ["documents", "nameCorrection"]]) {
    if (keys.includes(pair[0]) && keys.includes(pair[1])) {
      return json(res, 400, { ok: false, error: "Send one thing at a time: a name correction, a submission or documents" });
    }
  }
  if (keys.includes("submission")) return studentSubmission(res, record, body, session);
  if (keys.includes("documents")) return studentDocuments(res, record, body, session);
  const asked = readCorrection(body);
  if (!asked) return json(res, 400, { ok: false, error: "nameCorrection is required" });
  if (asked.error) return json(res, 400, { ok: false, error: asked.error });
  if (["approved", "rejected"].includes(record.status)) {
    return json(res, 400, { ok: false, error: `A ${record.status} application cannot take a name correction` });
  }
  if (record.nameCorrection && record.nameCorrection.status === "pending") {
    return json(res, 409, { ok: false, error: "A correction is already waiting for a decision" });
  }
  if (sameNames(asked.correction, record)) return json(res, 400, { ok: false, error: "That is already the name on the record" });

  const at = new Date().toISOString();
  const history = Array.isArray(record.history) ? record.history.slice(-19) : [];
  history.push({ at, from: record.status, to: record.status, note: `name correction asked by the student: ${asked.correction.firstName} ${asked.correction.lastName}`, by: session.email });
  const saved = await store.update("applications", id, {
    nameCorrection: { ...asked.correction, status: "pending", at, askedBy: session.email },
    updatedAt: at,
    history
  });
  await logAudit({ email: session.email }, "application_correction_asked", record.email, "student session");
  return json(res, 200, { ok: true, application: publicRecord(saved) });
}

/* The browser sends the file it just made, base64-encoded, because a serverless
   body is JSON here. A PDF, a JPEG or a PNG of a sane size — nothing else. */
const FILE_KINDS = { "%PDF-": { mimeType: "application/pdf", ext: "pdf" }, "\xff\xd8\xff": { mimeType: "image/jpeg", ext: "jpg" }, "\x89PNG": { mimeType: "image/png", ext: "png" } };
function sniffBytes(bytes) {
  for (const [magic, spec] of Object.entries(FILE_KINDS)) {
    const probe = Buffer.from(magic, "latin1");
    if (bytes.length >= probe.length && bytes.slice(0, probe.length).equals(probe)) return spec;
  }
  return null;
}

function readFileBody(body) {
  const raw = String((body && (body.file || body.pdf)) || "");
  const encoded = raw.replace(/^data:[a-z/+.\-]+;base64,/i, "");
  if (!encoded) return { error: "file is required (base64)" };
  let bytes;
  try { bytes = Buffer.from(encoded, "base64"); }
  catch (_) { return { error: "file is not valid base64" }; }
  if (!bytes.length) return { error: "The file is empty" };
  if (bytes.length > PDF_MAX_BYTES) return { error: `The file is larger than ${Math.round(PDF_MAX_BYTES / 1024)} KB` };
  const sniffed = sniffBytes(bytes);
  if (!sniffed) return { error: "That is not a PDF, JPEG or PNG file" };
  return { bytes, ...sniffed };
}

function readPdfBody(body) {
  const read = readFileBody(body);
  if (read.error) return read;
  if (read.mimeType !== "application/pdf") return { error: "That is not a PDF file" };
  return read;
}

/* A signature or a 2x2 photo belongs to an exam application; a proof of payment
   belongs to a membership one. Each kind has its own Drive subfolder. */
const FILE_KIND_FOR = { exam: ["signature", "photo"], membership: ["payment"] };

async function uploadPdf(req, res, id) {
  const record = await store.get("applications", id);
  if (!record) return json(res, 404, { ok: false, error: "Application not found" });

  let body;
  try { body = await readJson(req); }
  catch (e) { return json(res, e.status || 400, { ok: false, error: e.message }); }

  const kind = text(body.kind, 20).toLowerCase();
  const allowed = FILE_KIND_FOR[record.type] || [];
  if (kind && !allowed.includes(kind)) {
    return json(res, 400, {
      ok: false,
      error: `A ${record.type} application takes ${allowed.join(" or ")}`,
      detail: "Signature and 2x2 photo are exam documents; proof of payment is a membership one."
    });
  }

  const folderId = (kind ? targetFolder(record.type, kind) : "") || pdfFolderFor(record.type);
  if (!folderId) {
    return json(res, 503, {
      ok: false,
      error: "File storage is not configured for application records",
      detail: `Set ${folderVariableFor(record.type)} (or APPLICATIONS_DRIVE_FOLDER_ID) to a Drive folder to keep the files of a record. Nothing was stored.`
    });
  }

  const read = kind ? readFileBody(body) : readPdfBody(body);
  if (read.error) return json(res, 400, { ok: false, error: read.error });

  const type = String(record.type || "application").toUpperCase();
  const base = `ACTI-${type}-${kind ? `${kind.toUpperCase()}-` : ""}${record.id}`;
  const name = text(body.filename, 120) || `${base}.${read.ext}`;
  let uploaded;
  try {
    uploaded = await google.driveUpload({
      folderId,
      name,
      mimeType: read.mimeType,
      content: read.bytes
    });
  } catch (error) {
    return json(res, 502, { ok: false, error: "The file could not be stored", detail: String((error && error.message) || error) });
  }

  const at = new Date().toISOString();
  const by = req.user ? req.user.email : "unknown";
  const stored = { id: uploaded.id, name: uploaded.name || name, url: uploaded.url, mimeType: read.mimeType, size: read.bytes.length, uploadedAt: at, uploadedBy: by };
  const history = Array.isArray(record.history) ? record.history.slice(-19) : [];

  if (kind) {
    const files = { ...(record.files || {}), [kind]: stored };
    history.push({ at, from: record.status, to: record.status, note: `${kind} stored: ${stored.name} (${stored.size} bytes)`, by });
    const saved = await store.update("applications", id, { files, updatedAt: at, history });
    await logAudit(req.user, `application_${kind}`, record.email, stored.name);
    return json(res, 200, { ok: true, kind, file: stored, application: publicRecord(saved) });
  }

  const previous = Array.isArray(record.pdfHistory) ? record.pdfHistory.slice(0, 4) : [];
  const pdf = { id: stored.id, name: stored.name, url: stored.url, size: stored.size, uploadedAt: at, uploadedBy: by };
  const updates = {
    pdf,
    pdfHistory: record.pdf ? [record.pdf, ...previous].slice(0, 5) : previous,
    updatedAt: at
  };
  history.push({ at, from: record.status, to: record.status, note: `PDF stored: ${pdf.name} (${pdf.size} bytes)`, by });
  updates.history = history;

  const saved = await store.update("applications", id, updates);
  await logAudit(req.user, "application_pdf", record.email, pdf.name);
  return json(res, 200, { ok: true, pdf: saved.pdf, application: publicRecord(saved) });
}

async function showPdf(req, res, id) {
  const record = await store.get("applications", id);
  if (!record) return json(res, 404, { ok: false, error: "Application not found" });
  if (!record.pdf) {
    return json(res, 404, {
      ok: false,
      error: "No PDF is stored for this record",
      detail: pdfFolderFor(record.type)
        ? "Store one from the Exam/Membership screen."
        : `File storage is not configured (${folderVariableFor(record.type)} or APPLICATIONS_DRIVE_FOLDER_ID).`
    });
  }
  return json(res, 200, { ok: true, pdf: record.pdf, history: record.pdfHistory || [], claims: 0 });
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

  /* What the student page may offer: Google sign-in needs the OAuth client, the
     session secret and the state secret; the claim code needs the session secret
     alone. Nothing here is a secret — it is only which button to draw. */
  if (url.pathname === "/api/applications/tracking-template" && (method === "GET" || method === "PUT")) {
    return await trackingTemplateRoute(req, res, method);
  }

  if (method === "GET" && url.pathname === "/api/applications/session") {
    const google = Boolean(
      String(process.env.GOOGLE_OAUTH_CLIENT_ID || "").trim() &&
      String(process.env.GOOGLE_OAUTH_CLIENT_SECRET || "").trim() &&
      String(process.env.CRON_SECRET || process.env.CONCERNS_CRON_SECRET || "").trim()
    );
    return json(res, 200, {
      ok: true,
      googleSignIn: google && student.configured(),
      claimCode: student.configured(),
      /* The seals, so a page can draw one before it has a saved record. */
      awarding: awarding.list()
    });
  }
  const idMatch = url.pathname.match(/^\/api\/applications\/([^/]+)$/);
  const pdfMatch = url.pathname.match(/^\/api\/applications\/([^/]+)\/pdf$/);

  try {
    /* The student side is reached without an admin session: sign-in needs the
       claim code, and everything after it needs the token it hands back. */
    if (method === "POST" && url.pathname === "/api/applications/session") {
      return await signIn(req, res);
    }
    const session = student.readSession(req);
    if (method === "GET" && url.pathname === "/api/applications/me") {
      if (!session) return json(res, 401, { ok: false, error: "Sign in with your e-mail and claim code first" });
      return await mine(req, res, session);
    }
    if (session && method === "PATCH" && idMatch) {
      return await studentPatch(req, res, idMatch[1], session);
    }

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

    /* A single record (and its PDF) is checked against the module of that
       record once it is loaded, so an admin with only one of the two modules is
       never refused by the type of the list they did not ask for. */
    const check = await requireAdmin(req, idMatch || pdfMatch ? null : (wanted || "examapplications"));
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

    if (pdfMatch) {
      const record = await store.get("applications", pdfMatch[1]);
      if (!record) return json(res, 404, { ok: false, error: "Application not found" });
      const moduleKey = TYPES[record.type] ? TYPES[record.type].module : "examapplications";
      const check = await requireAdmin(req, moduleKey);
      if (!check.ok) return json(res, check.status, { ok: false, error: check.error });
      req.user = check.user;
      if (method === "POST") return await uploadPdf(req, res, pdfMatch[1]);
      if (method === "GET") return await showPdf(req, res, pdfMatch[1]);
      return json(res, 405, { ok: false, error: "Method not allowed" });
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
module.exports.nextStatuses = nextStatuses;
module.exports.COURIERS = COURIERS;
module.exports.enabled = enabled;
module.exports.publicRecord = publicRecord;
module.exports.student = student;
module.exports.CONSENT_TEXT = CONSENT_TEXT;
module.exports.STUDENT_EDITABLE = STUDENT_EDITABLE;
module.exports.SUBFOLDERS = SUBFOLDERS;
module.exports.targetFolder = targetFolder;
module.exports.PDF_FOLDERS = PDF_FOLDERS;
module.exports.anyPdfFolder = anyPdfFolder;
