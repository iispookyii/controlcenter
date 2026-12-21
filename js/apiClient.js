/* ==========================================================================
   CONTROL CENTER — API Client
   Tries the Vercel serverless API; falls back to localStorage when offline
   ========================================================================== */

const API_BASE = ""; // same origin (Vercel routes /api/* to serverless functions)

const COLLECTIONS = ["vouchers","cashflow","payroll","blogs","leaves","overtime","tasks","audit","removedStaff"];

async function apiFetch(path, opts = {}) {
  const headers = { "Content-Type": "application/json", ...(opts.headers || {}) };
  try {
    const res = await fetch(API_BASE + path, { ...opts, headers, credentials: "include" });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      const detail = err.detail ? " — " + err.detail : "";
      const failure = new Error((err.error || "Request failed") + detail);
      failure.status = res.status;
      throw failure;
    }
    return await res.json();
  } catch (e) {
    if (e.name === "TypeError" && e.message.includes("fetch")) {
      throw new Error("OFFLINE"); // network unreachable -> fallback
    }
    throw e;
  }
}

/* Blogger V2 is allowed to answer with 4xx/5xx and a readable body; that body
   is the message the page shows. */
async function bloggerV2Fetch(path, opts = {}) {
  const res = await fetch(API_BASE + path, {
    ...opts,
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    credentials: "include"
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ...body, ok: false, status: res.status, error: body.error || "Request failed (" + res.status + ")" };
  }
  return body;
}

// LocalStorage fallback mirrors
const LS_PREFIX = "cc_";
function lsKey(k) { return LS_PREFIX + k; }
function lsLoad(k, def) {
  try { const r = localStorage.getItem(lsKey(k)); return r === null ? def : JSON.parse(r); }
  catch (e) { return def; }
}
function lsSave(k, v) { try { localStorage.setItem(lsKey(k), JSON.stringify(v)); } catch (e) {} }

let _cache = null;

function lsState() {
  if (!_cache) {
    _cache = lsLoad("state", {
      users: [
        { id:"u0", email:"actinst.admin@gmail.com", name:"ACTI Admin", role:"admin", status:"active", createdAt: new Date().toISOString() },
        { id:"u1", email:"dcchamie25@gmail.com", name:"Chamie D.", role:"admin", status:"active", createdAt: new Date().toISOString() }
      ],
      admins: [
        { id:"a0", email:"actinst.admin@gmail.com", name:"ACTI Admin", role:"admin", status:"active", createdAt: new Date().toISOString() },
        { id:"a1", email:"dcchamie25@gmail.com", name:"Chamie D.", role:"admin", status:"active", createdAt: new Date().toISOString() }
      ],
      sessions: [], vouchers: [], cashflow: [], payroll: [], blogs: [],
      leaves: [], overtime: [], tasks: [], audit: [], notifications: [], employees: [], soaUploads: [], balanceAdjustments: [], removedStaff: []
    });
  }
  return _cache;
}
function lsPersist() { lsSave("state", _cache); }

export class ApiClient {
  constructor() { this.useApi = true; }

  async _call(method, path, body) {
    try {
      const res = await apiFetch(path, { method, body: body ? JSON.stringify(body) : undefined });
      this.useApi = true;
      return res;
    } catch (e) {
      if (!e || e.message !== "OFFLINE") throw e;
      this.useApi = false;
      return null; // local fallback is only for a genuine network outage, never an authorization failure
    }
  }

  /* ---------- Auth ---------- */
  async login() {
    throw new Error("Use the verified Google OAuth sign-in flow.");
  }

  async session() {
    const res = await this._call("GET", "/api/auth/session");
    if (res && res.ok) { this.useApi = true; return res; }
    const host = String(window.location && window.location.hostname || "").toLowerCase();
    if (host && host !== "localhost" && host !== "127.0.0.1") throw new Error("Not signed in");
    // Local-only fallback for development; deployed pages fail closed.
    const state = lsState();
    const sid = (document.cookie.match(/(?:^|; )cc_sid=([^;]+)/) || [])[1];
    const sess = sid ? state.sessions.find(s => s.id === sid) : null;
    if (!sess) throw new Error("Not signed in");
    const user = state.users.find(u => u.id === sess.userId);
    if (!user || user.status === "blocked") throw new Error("Account blocked");
    return { ok: true, user };
  }

  async logout() {
    await this._call("POST", "/api/auth/logout");
    const state = lsState();
    state.sessions = [];
    lsPersist();
    return { ok: true };
  }

  /* ---------- Collections ---------- */
  async list(collection) {
    const res = await this._call("GET", `/api/data/${collection}`);
    if (res && res.ok) { this.useApi = true; return res.items; }
    return lsState()[collection];
  }

  async create(collection, item) {
    const res = await this._call("POST", `/api/data/${collection}`, item);
    if (res && res.ok) { this.useApi = true; return res.item; }
    const state = lsState();
    item.id = item.id || collection.slice(0,1) + Date.now();
    item.createdAt = item.createdAt || new Date().toISOString();
    state[collection].unshift(item);
    state.audit.push({ id: "aud_" + Date.now(), email: (item.createdBy||"user"), action: collection+"_created", target: item.id, meta: "created "+collection, at: new Date().toISOString() });
    lsPersist();
    return item;
  }

  async update(collection, id, updates) {
    const res = await this._call("PUT", `/api/data/${collection}/${id}`, updates);
    if (res && res.ok) { this.useApi = true; return res.item; }
    const state = lsState();
    const idx = state[collection].findIndex(i => i.id === id);
    if (idx === -1) throw new Error("Not found");
    state[collection][idx] = { ...state[collection][idx], ...updates, id };
    lsPersist();
    return state[collection][idx];
  }

  async remove(collection, id) {
    const res = await this._call("DELETE", `/api/data/${collection}/${id}`);
    if (res && res.ok) { this.useApi = true; return res.removed; }
    const state = lsState();
    const idx = state[collection].findIndex(i => i.id === id);
    if (idx === -1) throw new Error("Not found");
    const removed = state[collection].splice(idx, 1)[0];
    lsPersist();
    return removed;
  }

  /* ---------- Strict calls (throw when the server cannot be reached) ----------
     Used for loading and cloud sync, where "server said nothing" and "server is
     unreachable" must be told apart. */
  async listStrict(collection) {
    const res = await apiFetch(`/api/data/${collection}`);
    return res.items || [];
  }

  async listAdminsStrict() {
    const res = await apiFetch("/api/admins");
    return res.admins || [];
  }

  /* Everything the app needs when a page opens, in one request:
     { ok, signedIn, user, admins, collections } (18 calls -> 1). */
  async bootstrap() {
    return apiFetch("/api/bootstrap");
  }

  /* Push changed collections to the server database (Supabase when configured) */
  async sync(collections) {
    return apiFetch("/api/sync", { method: "POST", body: JSON.stringify({ collections }) });
  }

  async syncStatus() {
    return apiFetch("/api/sync");
  }

  /* Student Concerns dashboard, read from the Google Sheet by the server */
  async concerns(refresh) {
    return apiFetch("/api/concerns" + (refresh ? "?refresh=1" : ""));
  }

  /* Student Concerns: staff actions (on-process, needs more proof, resolve, resend) */
  async concernsAction(payload) {
    return apiFetch("/api/concerns", { method: "POST", body: JSON.stringify(payload) });
  }

  /* Student Invoices & Refunds: the four tabs of the Google Sheet, read by the server */
  async billing(refresh) {
    return apiFetch("/api/billing" + (refresh ? "?refresh=1" : ""));
  }

  /* Student Invoices & Refunds: staff actions (status, encode in the tracking tables) */
  async billingAction(payload) {
    return apiFetch("/api/billing", { method: "POST", body: JSON.stringify(payload) });
  }

  /* Blogger Automation: the ACTI workbook, read by the server */
  async blogger(refresh) {
    return apiFetch("/api/blogger" + (refresh ? "?refresh=1" : ""));
  }

  /* Blogger Automation: the pages listed in the FOR BLOGGER tab */
  async bloggerPages(query) {
    return apiFetch("/api/blogger?view=pages&q=" + encodeURIComponent(query || ""));
  }

  /* Blogger Automation: the kept copies of the pages (backup and restore) */
  async bloggerBackups() {
    return apiFetch("/api/blogger?view=backups");
  }

  /* Blogger Automation: the FOR POSTER (THIS WEEK) tab (the list of a new batch) */
  async bloggerIntake() {
    return apiFetch("/api/blogger?view=intake");
  }

  /* Blogger Automation: the exam-result e-mail template, the programs and the institutes */
  async bloggerEmails() {
    return apiFetch("/api/blogger?view=emails");
  }

  /* Blogger Automation: update pages, passwords, dates, pictures */
  async bloggerAction(payload) {
    return apiFetch("/api/blogger", { method: "POST", body: JSON.stringify(payload) });
  }

  /* ---------- Exam & Membership application records ----------
     The route answers 501 while EXAM_MEMBERSHIP_API is unset; the screens show
     that as "switched off" and keep working on demo data. */
  /* limit is the page size the server allows (200 by default, 500 at most) */
  async applications(type, limit) {
    const size = Number(limit) > 0 ? "&limit=" + encodeURIComponent(String(Math.floor(Number(limit)))) : "";
    return apiFetch("/api/applications?type=" + encodeURIComponent(type) + size);
  }

  /* which sign-in the student page may offer, and whether bulk saving would
     leave students without a way in */
  async applicationSignIn() {
    return apiFetch("/api/applications/session");
  }

  async application(id) {
    return apiFetch("/api/applications/" + encodeURIComponent(id));
  }

  async createApplication(payload) {
    return apiFetch("/api/applications", { method: "POST", body: JSON.stringify(payload) });
  }

  async askApplicationCorrection(id, values) {
    return apiFetch("/api/applications/" + encodeURIComponent(id), {
      method: "PATCH",
      body: JSON.stringify({ nameCorrection: values })
    });
  }

  /* the membership record takes the profile the student already gave for the
     exam, field by field: an empty field is filled, a filled one is left alone */
  async reuseApplicationProfile(id) {
    return apiFetch("/api/applications/" + encodeURIComponent(id), {
      method: "PATCH",
      body: JSON.stringify({ reuseProfile: true })
    });
  }

  async decideApplicationCorrection(id, decision, note) {
    return apiFetch("/api/applications/" + encodeURIComponent(id), {
      method: "PATCH",
      body: JSON.stringify({ decideCorrection: decision, note: note || "" })
    });
  }

  /* ---------- the student side ----------
     A student types the e-mail and the claim code from the office and gets a
     token that only reaches their own records. Nothing is remembered on the
     server beyond the token's end. */
  async studentSignIn(email, code) {
    return apiFetch("/api/applications/session", {
      method: "POST",
      body: JSON.stringify({ email, code })
    });
  }

  async studentApplications(token) {
    return apiFetch("/api/applications/me", { headers: { Authorization: `Bearer ${token}` } });
  }

  async studentAskCorrection(token, id, nameCorrection) {
    return apiFetch("/api/applications/" + encodeURIComponent(id), {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ nameCorrection })
    });
  }

  async applicationPdf(id) {
    return apiFetch("/api/applications/" + encodeURIComponent(id) + "/pdf");
  }

  async uploadApplicationPdf(id, pdf, filename) {
    return apiFetch("/api/applications/" + encodeURIComponent(id) + "/pdf", {
      method: "POST",
      body: JSON.stringify({ pdf, filename })
    });
  }

  /* The office's own words for the tracking notice */
  /* Blogger Auto V2: the Apps Script owns the spreadsheet, the page only asks.
     The answers are passed through as the script sent them. */
  /* Blogger V2 answers with a code on purpose ("no script wired",
     "the script refused"). Read the body whatever the status, so the page can
     show the reason instead of a generic failure. */
  async bloggerV2Status() {
    return bloggerV2Fetch("/api/blogger-v2");
  }

  async bloggerV2Run(action, payload, dryRun) {
    return bloggerV2Fetch("/api/blogger-v2", {
      method: "POST",
      body: JSON.stringify({ action, payload: payload || {}, dryRun: dryRun === true })
    });
  }

  async trackingTemplate() {
    return apiFetch("/api/applications/tracking-template");
  }

  async saveTrackingTemplate(subject, body) {
    return apiFetch("/api/applications/tracking-template", {
      method: "PUT",
      body: JSON.stringify({ subject, body })
    });
  }

  async setApplicationStatus(id, status, options = {}) {
    return apiFetch("/api/applications/" + encodeURIComponent(id), {
      method: "PATCH",
      body: JSON.stringify({ status, ...options })
    });
  }

  /* Student Concerns: the text of the automatic e-mails */
  async concernsTemplates() {
    return apiFetch("/api/concerns/templates");
  }

  async saveConcernsTemplate(id, template) {
    return apiFetch("/api/concerns/templates", { method: "PUT", body: JSON.stringify({ id, template }) });
  }

  async resetConcernsTemplate(id) {
    return apiFetch("/api/concerns/templates?id=" + encodeURIComponent(id), { method: "DELETE" });
  }

  async previewConcernsTemplate(id, template) {
    return apiFetch("/api/concerns/templates/preview", { method: "POST", body: JSON.stringify({ id, template }) });
  }

  /* ---------- Admins ----------
     Only a network failure falls back to this device. An answer from the
     server ("Admin already exists", "Email already in use") is passed on:
     falling back would add the admin a second time, on this device only. */
  async _callAdmin(method, path, body) {
    try {
      const res = await apiFetch(path, { method, body: body ? JSON.stringify(body) : undefined });
      this.useApi = true;
      return res;
    } catch (e) {
      if (e.message !== "OFFLINE") throw e;
      this.useApi = false;
      return null;
    }
  }

  async listAdmins() {
    const res = await this._call("GET", "/api/admins");
    if (res && res.ok) { this.useApi = true; return res.admins; }
    return lsState().admins;
  }

  async addAdmin(email, name) {
    const res = await this._callAdmin("POST", "/api/admins", { email, name });
    if (res && res.ok) return res.admin;
    const state = lsState();
    const gmail = String(email||"").trim().toLowerCase();
    if (state.admins.find(a => a.email.toLowerCase() === gmail)) throw new Error("Admin already exists");
    const admin = { id: "a"+Date.now(), email: gmail, name: name||gmail.split("@")[0], role: "admin", status: "active", createdAt: new Date().toISOString() };
    state.admins.push(admin);
    if (!state.users.find(u => u.email.toLowerCase() === gmail)) state.users.push({ id: "u"+Date.now(), email: gmail, name: admin.name, role: "admin", status: "active", createdAt: admin.createdAt });
    lsPersist();
    return admin;
  }

  async editAdmin(id, updates) {
    const res = await this._callAdmin("PUT", `/api/admins/${id}`, updates);
    if (res && res.ok) return res.admin;
    const state = lsState();
    const admin = state.admins.find(a => a.id === id);
    if (!admin) throw new Error("Admin not found");
    if (updates.email) admin.email = updates.email.trim().toLowerCase();
    if (updates.name) admin.name = updates.name;
    if (Array.isArray(updates.permissions)) admin.permissions = updates.permissions;
    lsPersist();
    return admin;
  }

  async deleteAdmin(id) {
    const res = await this._callAdmin("DELETE", `/api/admins/${id}`);
    if (res && res.ok) return true;
    const state = lsState();
    // every record of the same e-mail: a duplicate left behind would come back
    const admin = state.admins.find(a => a.id === id);
    const email = admin ? String(admin.email || "").toLowerCase() : "";
    state.admins = state.admins.filter(a => a.id !== id && (!email || String(a.email || "").toLowerCase() !== email));
    if (email) state.users = (state.users || []).filter(u => String(u.email || "").toLowerCase() !== email);
    lsPersist();
    return true;
  }

  async blockAdmin(id, blocked) {
    const res = await this._callAdmin("PATCH", `/api/admins/${id}/block`, { blocked });
    if (res && res.ok) return res.admin;
    const state = lsState();
    const admin = state.admins.find(a => a.id === id);
    if (!admin) throw new Error("Admin not found");
    admin.status = blocked ? "blocked" : "active";
    const u = state.users.find(u => u.email.toLowerCase() === admin.email.toLowerCase());
    if (u) u.status = admin.status;
    lsPersist();
    return admin;
  }
}

export const api = new ApiClient();
