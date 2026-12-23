/* ==========================================================================
   CONTROL CENTER — Office Management System
   Teal glassmorphic theme, lamp login, backend API with localStorage fallback
   Super Admins: actinst.admin@gmail.com, dcchamie25@gmail.com
   ========================================================================== */

import { api } from "./apiClient.js";

const SUPER_ADMINS = ["actinst.admin@gmail.com", "dcchamie25@gmail.com"];
const ADMIN_EMAIL = "actinst.admin@gmail.com";
const STORAGE_PREFIX = "cc_";

/* ---------------- Student Concerns (in-system dashboard, data from the Google Sheet) ----------------
   The dashboard lives in this system and reads the Google Sheet through /api/concerns.
   With the Google service account connected, the system also creates the tickets, updates
   the sheet and e-mails the students. The form and proofs folder still open in a new tab. */
const STUDENT_CONCERNS = {
  formUrl: "https://docs.google.com/forms/d/1W_gKHyRmAcZQ54inas9FFoKKANw-1bxQ_QzfqWPWfi4/edit?usp=drive_web&ouid=114329096568660795376",
  driveUrl: "https://drive.google.com/drive/folders/1HMXd725essjQhkb0EIH1sgpcQkrddnnx3mF5ym2D7yUMOH15RbwZA186gVjCFZdmRbTyDDE6?usp=sharing"
};

/* Small "opens in a new tab" arrow used by external links */
const EXTERNAL_LINK_SVG = '<svg class="ext-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><polyline points="15 3 21 3 21 9" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><line x1="10" y1="14" x2="21" y2="3" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/* Line icons in the same stroke style as the rest of the sidebar */
const ICONS = {
  concerns: '<svg viewBox="0 0 24 24"><path d="M21 11.5a8.38 8.38 0 01-.9 3.8 8.5 8.5 0 01-7.6 4.7 8.38 8.38 0 01-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 01-.9-3.8 8.5 8.5 0 014.7-7.6 8.38 8.38 0 013.8-.9h.5a8.48 8.48 0 018 8v.5z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  form: '<svg viewBox="0 0 24 24"><path d="M9 11l3 3L22 4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  sheet: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><line x1="3" y1="9" x2="21" y2="9" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><line x1="3" y1="15" x2="21" y2="15" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><line x1="9" y1="3" x2="9" y2="21" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  folder: '<svg viewBox="0 0 24 24"><path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

/* ---------------- Storage helpers (localStorage fallback) ---------------- */
function $id(key) { return STORAGE_PREFIX + key; }
function lsLoad(key, def) {
  try { const raw = localStorage.getItem($id(key)); return raw === null ? def : JSON.parse(raw); }
  catch (e) { return def; }
}
function lsSave(key, value) { try { localStorage.setItem($id(key), JSON.stringify(value)); } catch (e) {} }

/* ---------------- State (synced with API / localStorage) ---------------- */
let state = {
  users: [],
  admins: [],
  sessions: [],
  audit: [],
  employees: [],
  vouchers: [],
  cashflow: [],
  payroll: [],
  blogs: [],
  leaves: [],
  overtime: [],
  tasks: [],
  notifications: [],
  soaUploads: [],
  balanceAdjustments: []
};

let currentUser = null;
let currentModule = 'dashboard';
let previousModule = null;

// Tab States for Multi-Tab Modules
let leaveActiveTab = 'file'; // 'file' | 'approval' | 'staff' | 'my'
let taskActiveFilter = 'boxes'; // 'boxes' | 'my' | 'all'

/* The sign-in saved in this browser is only a copy: the server decides whether
   the session is still valid. When /api/bootstrap answers "no session", forget
   the copy, so the login page is shown instead of bouncing straight back to
   the dashboard. */
let serverSignedOut = false;

function forgetSavedSignIn() {
  try { sessionStorage.removeItem("cc_user"); } catch (_) {}
  try { localStorage.removeItem("cc_user"); } catch (_) {}
  currentUser = null;
}

function goSignIn() {
  const requested = window.location.pathname + window.location.hash;
  const next = /^\/dashboard\.html(?:#\/[a-z0-9_-]+)?$/i.test(requested) ? requested : "/dashboard.html";
  forgetSavedSignIn();
  window.location.href = "index.html?next=" + encodeURIComponent(next);
}

async function init() {
  let loaded = false;
  const local = lsLoad("state") || {};
  const NAMES = ["users","sessions","audit","employees","vouchers","cashflow","payroll","blogs","leaves","overtime","tasks","notifications","soaUploads","balanceAdjustments","removedStaff"];
  const server = {};
  let serverAdmins = null;

  // null = the server could not be reached (offline / not signed in)
  // One request (/api/bootstrap) brings the user, the admins and every collection.
  // A server without that endpoint falls back to the separate calls below.
  let boot = null;
  try { boot = await api.bootstrap(); } catch (_) { boot = null; }
  const localHost = ["localhost", "127.0.0.1"].includes(String(window.location.hostname || "").toLowerCase());
  serverSignedOut = !!(boot && boot.ok && boot.signedIn === false) || (!boot && !localHost);
  const staffScoped = !!(boot && boot.ok && boot.user && boot.user.role === "staff");
  if (serverSignedOut) forgetSavedSignIn();
  if (boot && boot.ok) {
    NAMES.forEach(name => {
      const items = boot.collections ? boot.collections[name] : null;
      server[name] = Array.isArray(items) ? items : null;
    });
    serverAdmins = Array.isArray(boot.admins) ? boot.admins : null;
  } else {
    const loadOne = (name) => api.listStrict(name).then(items => { server[name] = items; }, () => { server[name] = null; });
    await Promise.all([
      ...NAMES.map(loadOne),
      api.listAdminsStrict().then(items => { serverAdmins = items; }, () => { serverAdmins = null; })
    ]);
  }
  loaded = NAMES.every(n => Array.isArray(server[n]));

  // Server records win. When the server has nothing yet for a collection (or is
  // unreachable) keep what this device already has, so nothing is lost.
  const pick = (name) => {
    const fromServer = server[name];
    const fromDevice = Array.isArray(local[name]) ? local[name] : [];
    if (boot && boot.ok && Array.isArray(fromServer)) return fromServer;
    if (staffScoped) return Array.isArray(fromServer) ? fromServer : [];
    if (Array.isArray(fromServer) && fromServer.length) return fromServer;
    if (fromDevice.length) return fromDevice;
    return Array.isArray(fromServer) ? fromServer : [];
  };

  state = {
    users: pick("users"),
    admins: Array.isArray(serverAdmins) ? serverAdmins : (Array.isArray(local.admins) ? local.admins : []),
    sessions: Array.isArray(local.sessions) ? local.sessions : [],
    audit: pick("audit"),
    employees: pick("employees"),
    vouchers: pick("vouchers"),
    cashflow: pick("cashflow"),
    payroll: pick("payroll"),
    blogs: pick("blogs"),
    leaves: pick("leaves"),
    overtime: pick("overtime"),
    tasks: pick("tasks"),
    notifications: pick("notifications"),
    soaUploads: pick("soaUploads"),
    balanceAdjustments: pick("balanceAdjustments"),
    removedStaff: pick("removedStaff")
  };

  // Baseline for cloud sync = what the server currently holds
  SYNCED_COLLECTIONS.forEach(k => {
    syncedSnapshot[k] = Array.isArray(server[k]) ? JSON.stringify(server[k]) : null;
  });

  seedIfEmpty();
  if (boot && boot.ok) {
    NAMES.forEach(name => {
      if (Array.isArray(server[name]) && Array.isArray(state[name])) state[name] = server[name];
    });
    if (Array.isArray(serverAdmins)) state.admins = serverAdmins;
  }
  persist();

  // Restore current user session
  const storedUserId = sessionStorage.getItem("cc_user") || localStorage.getItem("cc_user");
  if (storedUserId) {
    currentUser = state.users.find(u => u.id === storedUserId || u.email.toLowerCase() === storedUserId.toLowerCase());
  }
  if (!currentUser) {
    if (boot && boot.ok) {
      if (boot.user) currentUser = boot.user; // already fetched together with the data
    } else {
      try {
        const sess = await api.session();
        if (sess && sess.user) currentUser = sess.user;
      } catch (_) {}
    }
  }

  return loaded;
}

/* Leave policy: 5 days per year is the cap, and the remaining balance of
   every staff member starts at 0 (it is given with the Balance button). */
const LEAVE_DAYS_PER_YEAR = 5;
function leaveBalanceOf(emp) {
  const n = Number(emp && emp.leaveBalance);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function seedIfEmpty() {
  if (!state.users || state.users.length === 0) {
    state.users = [
      { id: "u0", email: "actinst.admin@gmail.com", name: "ACTI Admin", role: "admin", createdAt: nowIso() },
      { id: "u1", email: "dcchamie25@gmail.com", name: "Chamie D.", role: "admin", createdAt: nowIso() }
    ];
  }
  SUPER_ADMINS.forEach((admEmail, idx) => {
    if (!state.users.find(u => u.email.toLowerCase() === admEmail.toLowerCase())) {
      state.users.push({
        id: idx === 0 ? "u0" : "u1",
        email: admEmail,
        name: idx === 0 ? "ACTI Admin" : "Chamie D.",
        role: "admin",
        createdAt: nowIso()
      });
    }
  });

  if (!state.admins || state.admins.length === 0) {
    state.admins = [
      { id: "a0", email: "actinst.admin@gmail.com", name: "ACTI Admin", role: "admin", status: "active", permissions: ["*"], createdAt: nowIso() },
      { id: "a1", email: "dcchamie25@gmail.com", name: "Chamie D.", role: "admin", status: "active", permissions: ["*"], createdAt: nowIso() }
    ];
  }

  // The two built-in admin accounts plus the staff list (STAFF_LIST, further down)
  if (!state.employees || state.employees.length === 0) {
    state.employees = [
      builtInAdminEmployee("e0", "actinst.admin@gmail.com", "ACTI Admin"),
      builtInAdminEmployee("e6", "dcchamie25@gmail.com", "Chamie D."),
      ...STAFF_LIST.map(staffEmployee)
    ];
  } else {
    // Every employee follows the 5-day policy; a missing balance is 0
    state.employees.forEach(emp => {
      emp.annualEntitlement = LEAVE_DAYS_PER_YEAR;
      emp.leaveBalance = Math.min(LEAVE_DAYS_PER_YEAR, leaveBalanceOf(emp));
      if (emp.type === "super_admin") emp.builtInAdmin = true;
    });
    SUPER_ADMINS.forEach((admEmail, idx) => {
      if (!state.employees.find(e => isBuiltInAdmin(e) && emailOf(e) === admEmail.toLowerCase())) {
        state.employees.push(builtInAdminEmployee(idx === 0 ? "e0" : "e6", admEmail, idx === 0 ? "ACTI Admin" : "Chamie D."));
      }
    });
  }
  // The staff list is the roster: the demo rows of the old Staff Enrollment go,
  // and whoever on the list is missing is enrolled.
  enrollStaffList();

  if (!state.vouchers || state.vouchers.length === 0) {
    state.vouchers = [
      { id: "v1", ref: "V-2026-0001", date: "2026-11-18", payee: "ABC Supplies", particular: "Office supplies & training materials", amount: 4500, type: "expense", status: "posted", createdBy: ADMIN_EMAIL, createdAt: nowIso() },
      { id: "v2", ref: "V-2026-0002", date: "2026-11-19", payee: "Client Enrollment", particular: "Accounting training seminar fee", amount: 50000, type: "income", status: "posted", createdBy: ADMIN_EMAIL, createdAt: nowIso() },
    ];
  }
  if (!state.cashflow || state.cashflow.length === 0) {
    state.cashflow = [
      { id: "c1", date: "2026-11-01", type: "in", category: "Training Fees", amount: 120000, ref: "INV-001", note: "November enrollment fees" },
      { id: "c2", date: "2026-11-05", type: "out", category: "Office Rent", amount: 35000, ref: "", note: "ACTI office rent" },
      { id: "c3", date: "2026-11-10", type: "out", category: "Payroll", amount: 113000, ref: "", note: "Bi-weekly staff payroll" },
      { id: "c4", date: "2026-11-15", type: "in", category: "Consulting", amount: 87500, ref: "INV-002", note: "Corporate accounting module" },
    ];
  }
  if (!state.payroll || state.payroll.length === 0) {
    state.payroll = [
      { id: "p1", period: "Nov 1-15 2026", employeeId: "e11", gross: 38000, deductions: 3800, net: 34200, status: "paid", paidAt: "2026-11-15" },
      { id: "p2", period: "Nov 1-15 2026", employeeId: "e13", gross: 28000, deductions: 2800, net: 25200, status: "paid", paidAt: "2026-11-15" },
    ];
  }
  if (!state.leaves || state.leaves.length === 0) {
    state.leaves = [
      {
        id: "l1",
        employeeName: "Edlene Lobendino",
        employeeEmail: "actieds06@gmail.com",
        designation: "Admin Staff",
        contactNumber: "9693195520",
        type: "Academic Leave",
        from: "2026-11-11",
        to: "2026-11-11",
        datesFormatted: "November 11, 2026",
        days: 1,
        reason: "Final Examination in Legal and Judicial Ethics",
        status: "approved",
        disapprovalReason: "",
        recommendedBy: "ANGELINA A. AQUINO",
        approvedBy: "PATRICIA FAE C. RAMEL, CPA",
        createdAt: "2026-11-10T08:00:00.000Z"
      }
    ];
  }
  if (!state.tasks || state.tasks.length === 0) {
    state.tasks = [
      { id: "t1", employeeId: "e11", title: "Review & approve daily payment vouchers", status: "done", due: "2026-11-21", progress: 100, createdAt: nowIso() },
      { id: "t2", employeeId: "e11", title: "Audit student POP uploads and refund queue", status: "in progress", due: "2026-11-22", progress: 50, createdAt: nowIso() },
      { id: "t3", employeeId: "e13", title: "Prepare auto vouchers for office supplies", status: "done", due: "2026-11-21", progress: 100, createdAt: nowIso() },
      { id: "t4", employeeId: "e12", title: "Log new student inquiries and invoice requests", status: "in progress", due: "2026-11-22", progress: 50, createdAt: nowIso() },
      { id: "t5", employeeId: "e14", title: "Publish weekly accounting blog update & QR code", status: "done", due: "2026-11-21", progress: 100, createdAt: nowIso() },
      { id: "t6", employeeId: "e15", title: "Conduct daily cash count and balance petty cash", status: "done", due: "2026-11-21", progress: 100, createdAt: nowIso() },
      { id: "t7", employeeId: "e16", title: "Upload monthly Statement of Account (SOA) PDF", status: "pending", due: "2026-11-23", progress: 0, createdAt: nowIso() }
    ];
  }
  if (!state.balanceAdjustments) state.balanceAdjustments = [];
  if (!state.removedStaff) state.removedStaff = [];
  if (!state.audit || state.audit.length === 0) {
    state.audit = [
      { id: "a1", userId: "u1", email: ADMIN_EMAIL, action: "system_init", target: "Control Center", meta: "System initialized and ready", at: nowIso() },
    ];
  }
}

/* ---------------- Cloud sync (Supabase through POST /api/sync) ----------------
   Every change is saved to localStorage immediately, then pushed to the server
   database in the background. Users, admins, sessions and SOA PDFs stay under
   the server's / browser's own control and are never bulk-replaced. */
const SYNCED_COLLECTIONS = ["vouchers","cashflow","payroll","blogs","leaves","overtime","tasks","audit","employees","notifications","balanceAdjustments","removedStaff"];
const SYNC_DELAY_MS = 1000;            // wait for typing / clicks to settle
const SYNC_BLOB_LIMIT = 200 * 1024;    // larger data: URLs stay on this device only
const SYNC_MAX_BYTES = 4 * 1024 * 1024;
const syncedSnapshot = {};
let syncEnabled = false;
let syncTimer = null;
let syncBusy = false;
let syncAgain = false;
let syncFailures = 0;
let syncStorage = null;

function stripLargeBlobs(value, depth) {
  if (typeof value === "string") return value.length > SYNC_BLOB_LIMIT && value.startsWith("data:") ? "" : value;
  if (!value || typeof value !== "object" || depth > 5) return value;
  if (Array.isArray(value)) return value.map(v => stripLargeBlobs(v, depth + 1));
  const out = {};
  Object.keys(value).forEach(k => { out[k] = stripLargeBlobs(value[k], depth + 1); });
  return out;
}

function collectDirtyCollections(commit = true) {
  const dirty = {};
  let total = 0;
  const moduleForCollection = {
    vouchers: "voucher", cashflow: "cashflow", payroll: "payroll", blogs: "blogger", leaves: "leave",
    overtime: "overtime", tasks: "tasks", audit: "audit", employees: "leave", notifications: "dashboard",
    balanceAdjustments: "leave", removedStaff: "leave"
  };
  SYNCED_COLLECTIONS.forEach(k => {
    const moduleKey = moduleForCollection[k];
    if (currentUser && moduleKey && !hasModuleAccess(moduleKey)) return;
    const payload = stripLargeBlobs(state[k] || [], 0);
    const json = JSON.stringify(payload);
    if (syncedSnapshot[k] === json) return;
    if (total + json.length > SYNC_MAX_BYTES) {
      console.warn("Cloud sync: " + k + " is too large to upload and stays on this device.");
      return;
    }
    dirty[k] = payload;
    if (commit) syncedSnapshot[k] = json;
    total += json.length;
  });
  return dirty;
}

function setSyncStatus(text, kind) {
  const el = $q("#syncStatus");
  if (!el) return;
  el.textContent = text;
  el.className = "sync-status" + (kind ? " " + kind : "");
  el.title = "Data is saved on this device and synced to the database when online.";
}

function scheduleSync() {
  if (!syncEnabled) return;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(runSync, SYNC_DELAY_MS);
}

async function runSync() {
  if (!syncEnabled) return;
  if (syncBusy) { syncAgain = true; return; }
  const dirty = collectDirtyCollections();
  const keys = Object.keys(dirty);
  if (!keys.length) return;

  syncBusy = true;
  setSyncStatus("Syncing…", "busy");
  try {
    const res = await api.sync(dirty);
    syncFailures = 0;
    if (res && res.results) {
      Object.keys(res.results).forEach(k => {
        if (res.results[k] && res.results[k].ok === false) {
          syncedSnapshot[k] = null; // try again on the next change
          console.warn("Cloud sync skipped " + k + ": " + res.results[k].error);
        }
      });
    }
    if (syncStorage === "json") setSyncStatus("Saved on server — no database", "warn");
    else setSyncStatus(syncStorage === "supabase" ? "Saved to Supabase ✓" : "Saved ✓", "ok");
  } catch (e) {
    keys.forEach(k => { syncedSnapshot[k] = null; });
    syncFailures++;
    const msg = String(e && e.message || e);
    if (msg.includes("Not signed in")) {
      syncEnabled = false;
      setSyncStatus("Cloud sync paused — sign in to resume", "warn");
      goSignIn(); // nothing can be saved until the session is back
    } else if (/Supabase/i.test(msg)) {
      setSyncStatus("Supabase error — check setup", "warn");
      console.warn("Cloud sync failed:", msg);
    } else {
      setSyncStatus("Offline — saved on this device", "warn");
      if (syncFailures <= 5) syncTimer = setTimeout(runSync, 4000);
      else console.warn("Cloud sync failed:", msg);
    }
  } finally {
    syncBusy = false;
    if (syncAgain) { syncAgain = false; scheduleSync(); }
  }
}

/* Last chance to push pending changes when the tab is closed or hidden */
function flushSync() {
  if (!syncEnabled || syncBusy) return;
  const dirty = collectDirtyCollections(false);
  const keys = Object.keys(dirty);
  if (!keys.length) return;
  try {
    const body = new Blob([JSON.stringify({ collections: dirty })], { type: "application/json" });
    if (navigator.sendBeacon && navigator.sendBeacon("/api/sync", body)) {
      keys.forEach(k => { syncedSnapshot[k] = JSON.stringify(dirty[k]); });
    }
  } catch (_) { /* the regular sync will retry */ }
}

async function refreshSyncStatus() {
  try {
    const res = await api.syncStatus();
    syncStorage = res.storage;
    if (res.storage === "supabase") setSyncStatus("Supabase connected", "ok");
    else setSyncStatus("No database — connect Supabase", "warn");
  } catch (e) {
    if (/Supabase/i.test(String(e && e.message || ""))) {
      syncStorage = "supabase";
      setSyncStatus("Supabase error — check setup", "warn");
      console.warn("Supabase status:", e.message);
    } else {
      setSyncStatus("Offline — saved on this device", "warn");
    }
  }
}

function persist() {
  lsSave("state", state);
  scheduleSync();
}

function nowIso() { return new Date().toISOString(); }

function audit(action, target, meta) {
  state.audit.unshift({
    id: "aud_" + Date.now(),
    userId: currentUser ? currentUser.id : "sys",
    email: currentUser ? currentUser.email : "system",
    action, target, meta: meta || "", at: nowIso()
  });
  if (state.audit.length > 500) state.audit = state.audit.slice(0, 500);
  persist();
}

function notif(userId, text, link) {
  state.notifications.unshift({
    id: "n_" + Date.now(), userId, text, read: false, at: nowIso(), link: link || ""
  });
  if (state.notifications.length > 200) state.notifications = state.notifications.slice(0, 200);
  persist();
  renderNotifBadge();
}

function renderNotifBadge() {
  const el = $q("#notifBadge");
  const unread = state.notifications.filter(n => !n.read).length;
  if (!el) return;
  if (unread > 0) { el.textContent = unread; el.style.display = "block"; }
  else el.style.display = "none";
}

/* ---------------- Auth & Permissions ---------------- */
async function logout() {
  if (currentUser) audit("logout", currentUser.email, "Signed out");
  try { await api.logout(); } catch (_) {}
  currentUser = null;
  lsSave("state", state);
  sessionStorage.removeItem("cc_user");
  localStorage.removeItem("cc_user");
  window.location.href = "index.html";
}

function isAdmin() {
  return currentUser && (currentUser.role === "admin" || SUPER_ADMINS.includes(currentUser.email.toLowerCase()));
}
function isSuperAdmin() {
  return currentUser && SUPER_ADMINS.includes(currentUser.email.toLowerCase());
}
function isSupervisor() {
  if (!currentUser) return false;
  if (isSuperAdmin()) return true;
  const emp = employeeByEmail(currentUser.email);
  return emp && (emp.type === "supervisor" || (emp.designation && emp.designation.toLowerCase().includes("supervisor")));
}
function isManager() {
  if (!currentUser) return false;
  if (isSuperAdmin()) return true;
  const emp = employeeByEmail(currentUser.email);
  return emp && (emp.type === "manager" || (emp.designation && emp.designation.toLowerCase().includes("manager")));
}

function hasModuleAccess(key) {
  if (isSuperAdmin()) return true;
  if (!currentUser) return false;
  // The Dashboard is available to every signed-in user
  if (key === "dashboard") return true;
  // Staff Enrollment is now the staff list inside File Leave
  if (key === "staff") key = "leave";
  const adminRec = (state.admins || []).find(a => a.email.toLowerCase() === currentUser.email.toLowerCase());
  if (adminRec) {
    if (!adminRec.permissions || adminRec.permissions.includes("*") || adminRec.permissions.length === 0) return true;
    // An admin who could open Staff Enrollment before keeps the merged page
    if (key === "leave") return adminRec.permissions.includes("leave") || adminRec.permissions.includes("staff");
    // Blogger Auto V2 shares access with Blogger Automation (o sariling `bloggerv2` permission tick):
    if (key === "bloggerv2") return adminRec.permissions.includes("bloggerv2") || adminRec.permissions.includes("blogger");
    return adminRec.permissions.includes(key);
  }
  return ["dashboard", "leave", "overtime", "tasks", "invoice"].includes(key);
}

function currentUserName() { return currentUser ? currentUser.name : "User"; }
function currentUserInitials() {
  if (!currentUser) return "A";
  return currentUser.name.split(" ").map(w => w[0]).join("").toUpperCase().slice(0, 2) || "U";
}

/* ---------------- Shell ---------------- */
function shellLogin() {
  const loginShell = $q("#loginShell");
  const appShell = $q("#appShell");
  if (loginShell) loginShell.style.display = "flex";
  if (appShell) appShell.style.display = "none";
}

function shellDashboard() {
  const loginShell = $q("#loginShell");
  if (loginShell) loginShell.style.display = "none";
  const app = $q("#appShell");
  if (!app) return;
  app.style.display = "flex";
  app.classList.add("visible");
  renderSidebar();
  renderTopbarUser();
  const initialKey = hashToModule(window.location.hash || "#/dashboard");
  currentModule = initialKey;
  renderModule(initialKey);
  renderNotifBadge();
}

function $q(sel, root = document) { return root.querySelector(sel); }
function $all(sel, root = document) { return Array.from(root.querySelectorAll(sel)); }

function escapeHtml(t) {
  const d = document.createElement("div"); d.textContent = t == null ? "" : String(t); return d.innerHTML;
}

function fmtDate(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}
function fmtMoney(n) { return "₱" + Number(n || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

/* ---------------- Navigation ---------------- */
const MODULES = [
  { key: "dashboard", label: "Dashboard", hash: "#/dashboard", svg: '<svg viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>' },
  { key: "voucher", label: "Auto Voucher", hash: "#/autovoucher", svg: '<svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><polyline points="14 2 14 8 20 8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>' },
  { key: "cashflow", label: "Cash Flow + SOA", hash: "#/cashflow", svg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M12 6v12M17 10h-7a2.5 2.5 0 000 5h5a2.5 2.5 0 010 5H7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>' },
  { key: "payroll", label: "Auto Payroll", hash: "#/autopayroll", svg: '<svg viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="2.2"/><line x1="2" y1="10" x2="22" y2="10" stroke="currentColor" stroke-width="2.2"/><circle cx="7" cy="15" r="1" fill="currentColor"/></svg>' },
  { key: "blogger", hiddenFromNav: true, label: "Blogger Automation", hash: "#/blogger", svg: '<svg viewBox="0 0 24 24"><path d="M12 20h9M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4L16.5 3.5z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>' },
  { key: "bloggerv2", label: "Blogger Auto V2", hash: "#/blogger-v2", svg: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M7 8h10M7 12h5M7 16h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' },
  { key: "examapplications", prototype: true, label: "Exam Applications", hash: "#/examapplications", svg: '<svg viewBox="0 0 24 24"><path d="M8 3h8l4 4v14H4V3h4zM8 12h8M8 16h8M8 8h3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' },
  { key: "membershipapplications", prototype: true, label: "Membership Applications", hash: "#/membershipapplications", svg: '<svg viewBox="0 0 24 24"><path d="M12 2l8 4v6c0 5-3.4 8.5-8 10-4.6-1.5-8-5-8-10V6l8-4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M8 12l2.5 2.5L16 9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' },
  { key: "makecanvaposter", prototype: true, label: "Make Canva Poster · Future", hash: "#/makecanvaposter", svg: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="8.5" cy="8.5" r="1.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M21 15l-5-5L5 21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' },
  { key: "leave", label: "File Leave", hash: "#/onlineleavefiling", svg: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="2.2"/><line x1="16" y1="2" x2="16" y2="6" stroke="currentColor" stroke-width="2.2"/><line x1="8" y1="2" x2="8" y2="6" stroke="currentColor" stroke-width="2.2"/><line x1="3" y1="10" x2="21" y2="10" stroke="currentColor" stroke-width="2.2"/></svg>' },
  { key: "overtime", label: "Overtime", hash: "#/overtime", svg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2.2"/><polyline points="12 6 12 12 16 14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>' },
  { key: "invoice", label: "Student Invoices & Refunds", hash: "#/invoice", svg: '<svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><line x1="16" y1="13" x2="8" y2="13" stroke="currentColor" stroke-width="2.2"/><line x1="16" y1="17" x2="8" y2="17" stroke="currentColor" stroke-width="2.2"/><polyline points="10 9 9 9 8 9" stroke="currentColor" stroke-width="2.2"/></svg>' },
  { key: "studentconcerns", label: "Student Concerns", hash: "#/studentconcerns", svg: ICONS.concerns },
  { key: "tasks", label: "Staff Daily Tasks", hash: "#/tasks", svg: '<svg viewBox="0 0 24 24"><path d="M9 11l3 3L22 4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" fill="none" stroke="currentColor" stroke-width="2.2"/></svg>' },
  { key: "controls", label: "Controls Checklist", hash: "#/controls", svg: '<svg viewBox="0 0 24 24"><polyline points="9 11 12 14 22 4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" fill="none" stroke="currentColor" stroke-width="2.2"/></svg>' },
  { key: "audit", label: "Audit Logs", hash: "#/audit", svg: '<svg viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>' },
  { key: "admin", label: "Admins & Permissions", hash: "#/admin", svg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M6 20v-2a6 6 0 0112 0v2" fill="none" stroke="currentColor" stroke-width="2.2"/><line x1="19" y1="11" x2="23" y2="11" stroke="currentColor" stroke-width="2.2"/></svg>' }
];

function renderSidebar() {
  const list = $q("#navList");
  if (!list) return;

  list.innerHTML = "";
  // Blogger Auto V2 has replaced V1 (`hiddenFromNav` skips V1 in the sidebar only; MODULES & permissions stay intact).
  MODULES.filter(m => !m.hiddenFromNav).forEach(m => {
    if (!hasModuleAccess(m.key)) return;
    const li = document.createElement("li");
    li.className = "nav-item";
    const link = document.createElement("a");
    link.className = "nav-link" + (currentModule === m.key ? " active" : "");
    link.setAttribute("data-module", m.key);
    link.href = m.hash;
    link.innerHTML = m.svg + "<span>" + m.label + "</span>";
    link.addEventListener("click", (e) => {
      e.preventDefault();
      appNavigate(m.key);
    });
    li.appendChild(link);
    list.appendChild(li);
  });
}

function renderTopbarUser() {
  const container = $q(".topbar-actions");
  if (!container) return;
  let userBox = $q("#topbarUserChip");
  if (!userBox) {
    userBox = document.createElement("div");
    userBox.id = "topbarUserChip";
    userBox.className = "topbar-user-chip";
    container.appendChild(userBox);
  }
  userBox.innerHTML = `
    <div class="user-avatar-mini" title="${currentUser ? currentUser.email : ''}">${currentUserInitials()}</div>
    <div class="user-meta-mini">
      <div class="user-name-mini">${escapeHtml(currentUserName())}</div>
      <div class="user-role-mini">${isSuperAdmin() ? 'Super Admin' : (isAdmin() ? 'Admin' : 'Staff')}</div>
    </div>
    <button class="btn-topbar-logout" id="btnLogout" title="Sign Out">
      <svg viewBox="0 0 24 24" width="14" height="14"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><polyline points="16 17 21 12 16 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><line x1="21" y1="12" x2="14" y2="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      <span>Logout</span>
    </button>
  `;
  const btn = $q("#btnLogout");
  if (btn) btn.onclick = logout;
}

function setActiveNav(key) {
  $all(".nav-link").forEach(a => {
    a.classList.toggle("active", a.getAttribute("data-module") === key);
  });
}

/* Exam / Membership prototype: draw the screen, then let the module read the
   saved records and draw the panel that says which copy is on screen. While the
   route is switched off (501) or the page has no session, the demo rows are what
   is shown and the panel says so. */
function renderApplicationsModule(area, content) {
  const prototype = window.ACTIApplications;
  if (typeof prototype.mountWithRecords === "function") {
    Promise.resolve(prototype.mountWithRecords(area, content, api))
      .catch(() => { /* the panel already reports what could not be read */ });
    return;
  }
  if (area === "membership") prototype.renderMembership(content);
  else prototype.renderExam(content);
}

function renderModule(key) {
  // Staff Enrollment is now the staff list inside File Leave
  if (key === "staff") { leaveActiveTab = "staff"; key = "leave"; }
  if (!hasModuleAccess(key)) {
    const content = $q("#appContent");
    if (content) {
      content.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">🔒</div>
          <h3>Access Restricted</h3>
          <p>You do not have permission to view the ${escapeHtml(key)} module. Contact a Super Admin for access.</p>
          <button class="btn-sm teal" style="margin-top:14px;" onclick="appNavigate('dashboard')">Return to Dashboard</button>
        </div>`;
    }
    return;
  }

  setActiveNav(key);
  const titleMap = {
    dashboard: "Dashboard",
    voucher: "Auto Voucher",
    cashflow: "Cash Flow + SOA",
    payroll: "Auto Payroll",
    blogger: "Blogger Automation",
    bloggerv2: "Blogger Auto V2",
    examapplications: "Exam Applications · Prototype",
    membershipapplications: "Membership Applications · Prototype",
    makecanvaposter: "Make Canva Poster · Future Project",
    leave: "File Leave",
    overtime: "Overtime / Offset",
    invoice: "Student Invoices & Refunds",
    studentconcerns: "Student Concerns",
    tasks: "Staff Daily Tasks",
    controls: "Controls Checklist",
    audit: "Audit Logs",
    admin: "Admins & Permissions"
  };
  const titleEl = $q("#pageTitle");
  if (titleEl) titleEl.textContent = titleMap[key] || (key.charAt(0).toUpperCase() + key.slice(1));
  const content = $q("#appContent");
  if (!content) return;
  // A module that keeps working in the background (Blogger Automation) stops
  // painting as soon as another module takes its place.
  if (window.ACTIBlogger) window.ACTIBlogger.unmount();
  if (window.ACTIBloggerV2) window.ACTIBloggerV2.unmount();
  content.innerHTML = "";
  if (key === "dashboard") renderDashboard(content);
  else if (key === "voucher") renderVoucher(content);
  else if (key === "cashflow") renderCashFlow(content);
  else if (key === "payroll") renderPayroll(content);
  else if (key === "blogger") renderBlogger(content);
  else if (key === "bloggerv2") renderBloggerV2(content);
  else if (key === "examapplications" && window.ACTIApplications) renderApplicationsModule("exam", content);
  else if (key === "membershipapplications" && window.ACTIApplications) renderApplicationsModule("membership", content);
  else if (key === "makecanvaposter" && window.ACTIApplications) window.ACTIApplications.renderCanva(content);
  else if (key === "leave") renderLeave(content);
  else if (key === "overtime") renderOvertime(content);
  else if (key === "invoice") renderInvoice(content);
  else if (key === "studentconcerns") renderConcerns(content);
  else if (key === "tasks") renderTasks(content);
  else if (key === "controls") renderControls(content);
  else if (key === "audit") renderAudit(content);
  else if (key === "admin") renderAdmin(content);
}

function openSidebar() { const s = $q("#appSidebar"); if (s) s.classList.add("open"); }
function closeSidebar() { const s = $q("#appSidebar"); if (s) s.classList.remove("open"); }

/* ==========================================================================
   MODULE: DASHBOARD
   ========================================================================== */
function renderDashboard(el) {
  const totalIncome = state.vouchers.filter(v => v.type === "income").reduce((a, v) => a + Number(v.amount || 0), 0);
  const totalExpense = state.vouchers.filter(v => v.type === "expense").reduce((a, v) => a + Number(v.amount || 0), 0);
  const pendingLeave = state.leaves.filter(l => l.status === "pending").length;
  const pendingOT = state.overtime.filter(o => o.status === "pending").length;

  el.innerHTML = `
    <div class="module-header">
      <div>
        <h2>Dashboard</h2>
        <div class="sub">Welcome back, ${escapeHtml(currentUserName())}. ACTI Office Management System Overview.</div>
      </div>
      <button class="btn-primary" onclick="appNavigate('voucher')">+ New Voucher</button>
    </div>

    <div class="kpi-row">
      <div class="kpi">
        <div class="kpi-label">Net Cash Flow</div>
        <div class="kpi-value">${fmtMoney(totalIncome - totalExpense)}</div>
        <div class="kpi-delta ${totalIncome >= totalExpense ? 'pos' : 'neg'}">${totalIncome >= totalExpense ? '+' : '-'}${fmtMoney(Math.abs(totalIncome - totalExpense))} balance</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Total Income</div>
        <div class="kpi-value">${fmtMoney(totalIncome)}</div>
        <div class="kpi-delta neu">${state.vouchers.filter(v => v.type === 'income').length} vouchers</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Total Expenses</div>
        <div class="kpi-value">${fmtMoney(totalExpense)}</div>
        <div class="kpi-delta neu">${state.vouchers.filter(v => v.type === 'expense').length} vouchers</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Pending Leave</div>
        <div class="kpi-value">${pendingLeave}</div>
        <div class="kpi-delta neu">awaiting approval</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Pending OT</div>
        <div class="kpi-value">${pendingOT}</div>
        <div class="kpi-delta neu">claims</div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px;">
      <div class="card">
        <div class="card-header"><h3>Quick Actions</h3></div>
        <div class="card-body" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:8px;">
          <button class="btn-sm teal" onclick="appNavigate('voucher')">Auto Voucher</button>
          <button class="btn-sm" onclick="appNavigate('payroll')">Run Payroll</button>
          <button class="btn-sm" onclick="appNavigate('leave')">File Leave</button>
          <button class="btn-sm" onclick="appNavigate('overtime')">OT Request</button>
          <button class="btn-sm" onclick="appNavigate('invoice')">Student Invoices</button>
          ${hasModuleAccess("bloggerv2") ? `<button class="btn-sm" onclick="appNavigate('bloggerv2')">Blogger Auto V2</button>` : ""}
          ${hasModuleAccess("studentconcerns") ? `<button class="btn-sm" onclick="appNavigate('studentconcerns')">Student Concerns</button>` : ""}
        </div>
      </div>
      ${hasModuleAccess("studentconcerns") ? `
      <div class="card">
        <div class="card-header">
          <h3>Student Concerns</h3>
          <span class="badge badge-info">Links open in a new tab</span>
        </div>
        <div class="card-body">
          <div class="resource-links">
            <a class="resource-link" href="${STUDENT_CONCERNS.formUrl}" target="_blank" rel="noopener noreferrer">
              <span class="resource-link-icon">${ICONS.form}</span>
              <span class="resource-link-text"><strong>Student Submission Form</strong><small>Share with students to file a concern</small></span>
              ${EXTERNAL_LINK_SVG}
            </a>
            <a class="resource-link" href="${STUDENT_CONCERNS.driveUrl}" target="_blank" rel="noopener noreferrer">
              <span class="resource-link-icon">${ICONS.folder}</span>
              <span class="resource-link-text"><strong>Uploaded Proofs</strong><small>Drive folder for student attachments</small></span>
              ${EXTERNAL_LINK_SVG}
            </a>
          </div>
          <p class="hint" style="margin-top:10px;">Open the Student Concerns menu for the live dashboard: open tickets and the weekly, monthly, and yearly KPI. Tickets are updated in the Google Sheet.</p>
        </div>
      </div>` : ""}
      <div class="card">
        <div class="card-header"><h3>Recent Activity</h3></div>
        <div class="card-body">
          <table>
            <thead><tr><th>Time</th><th>Action</th><th>By</th><th>Target</th></tr></thead>
            <tbody id="recentActivity"></tbody>
          </table>
        </div>
      </div>
    </div>
    <div class="card" style="margin-top:16px;">
      <div class="card-header"><h3>Staff Daily Tasks Overview</h3><div class="card-actions"><button class="btn-sm" onclick="appNavigate('tasks')">View Task Boxes</button></div></div>
      <div class="card-body">
        <table>
          <thead><tr><th>Task</th><th>Staff</th><th>Status</th><th>Due</th><th>Progress</th></tr></thead>
          <tbody id="recentTasks"></tbody>
        </table>
      </div>
    </div>
  `;

  const actBody = $q("#recentActivity");
  const recent = state.audit.slice(0, 5);
  actBody.innerHTML = recent.map(a => `
    <tr><td>${fmtDate(a.at)}</td><td>${escapeHtml(a.action)}</td><td>${escapeHtml(a.email)}</td><td>${escapeHtml(a.target)}</td></tr>
  `).join("") || `<tr><td colspan="4" style="text-align:center;color:var(--ink-dim);padding:14px;">No recent activity</td></tr>`;

  const taskBody = $q("#recentTasks");
  const tasks = state.tasks.slice(0, 5).map(t => {
    const emp = state.employees.find(e => e.id === t.employeeId);
    return { ...t, empName: emp ? emp.name : "Staff" };
  });
  taskBody.innerHTML = tasks.map(t => `
    <tr>
      <td>${escapeHtml(t.title)}</td>
      <td>${escapeHtml(t.empName)}</td>
      <td><span class="badge ${t.status === 'done' ? 'badge-success' : t.status === 'in progress' ? 'badge-warning' : 'badge-info'}">${escapeHtml(t.status)}</span></td>
      <td>${fmtDate(t.due)}</td>
      <td>${t.progress}%</td>
    </tr>
  `).join("") || `<tr><td colspan="5" style="text-align:center;color:var(--ink-dim);padding:14px;">No tasks</td></tr>`;
}

/* ==========================================================================
   MODULE: AUTO VOUCHER (with auto-save)
   ========================================================================== */
let voucherDraft = null;
/* Auto Voucher tabs: voucher details + payment schedule reminders */
let voucherTab = "details"; // "details" | "sched"
let paymentSched = null;

function schedData() {
  if (!paymentSched) paymentSched = lsLoad("payment_sched", []) || [];
  return paymentSched;
}
function schedPersist() { lsSave("payment_sched", paymentSched); }

function renderVoucher(el) {
  const today = new Date().toISOString().split("T")[0];

  /* prefer the in-memory draft (it is kept in sync via lsSave on every change);
     fall back to storage, then to a fresh one — never discard unsaved state */
  if (!voucherDraft) {
    const draft = lsLoad("voucher_draft");
    voucherDraft = draft || { ref: nextDvRef(today), date: today, account: "", payee: "", particular: "", amount: "", checkNo: "", remarks: "", mode: "BPI", type: "expense", status: "draft" };
  }
  voucherDraft.adds = voucherDraft.adds || [];
  voucherDraft.lesses = voucherDraft.lesses || [];

  const sched = schedData();
  const pend = sched.filter(s => s.status === "pending").length;
  const over = sched.filter(s => s.status === "pending" && s.date < today).length;

  el.innerHTML = `
    <div class="module-header">
      <div>
        <h2>Auto Voucher</h2>
        <div class="sub">Create payment/receipt vouchers. Details auto-save as you type.</div>
      </div>
      <div class="card-actions">
        <span class="badge ${voucherDraft.status === 'posted' ? 'badge-success' : 'badge-warning'}">Draft auto-saving</span>
        <button class="btn-sm" onclick="appNavigateBack()">Back</button>
      </div>
    </div>

    <div class="module-tabs">
      <button class="tab-btn ${voucherTab === 'details' ? 'active' : ''}" onclick="appSwitchVoucherTab('details')">
        <span>🧾 Voucher Details</span>
      </button>
      <button class="tab-btn ${voucherTab === 'sched' ? 'active' : ''}" onclick="appSwitchVoucherTab('sched')">
        <span>📅 Payment Schedule</span>
        ${over > 0 ? `<span class="badge" style="padding:2px 6px;font-size:0.68rem;background:var(--error);color:#fff;">${over} overdue</span>`
          : pend > 0 ? `<span class="badge badge-warning" style="padding:2px 6px;font-size:0.68rem;">${pend} pending</span>` : ''}
      </button>
      <button class="tab-btn ${voucherTab === 'template' ? 'active' : ''}" onclick="appSwitchVoucherTab('template')">
        <span>✏️ Edit Template</span>
      </button>
    </div>

    <div id="voucherTabContent"></div>
  `;

  renderVoucherTabBody();
}

function renderVoucherTabBody() {
  const c = $q("#voucherTabContent");
  if (!c) return;
  if (voucherTab === "sched") renderPaymentSched(c);
  else if (voucherTab === "template") renderVoucherTemplate(c);
  else renderVoucherDetails(c);
}

function renderVoucherTemplate(el) {
  const t = voucherTemplate();
  el.innerHTML = `
    <div class="card">
      <div class="card-header"><h3>Edit Template — Signatories</h3><div class="card-actions"><span class="hint">these print on every voucher</span></div></div>
      <div class="card-body">
        <div class="vf-sheet" style="max-width:780px;">
          <div class="vf-head">
            <img src="assets/acti-logo.png" class="vf-logo" alt="ACTI">
            <div class="vf-title">PRINT TEMPLATE <span class="vf-sub">— who signs the vouchers</span></div>
          </div>
          <div class="vf-row">
            <div class="vf-cell"><span class="vf-lbl">Left — Certified (printed name)</span><input type="text" id="vtLeftName" class="vf-in" value="${escapeAttr(t.leftName)}" placeholder="e.g. DANICA R. TULIAO"></div>
            <div class="vf-cell"><span class="vf-lbl">Left — Position</span><input type="text" id="vtLeftPos" class="vf-in" value="${escapeAttr(t.leftPos)}" placeholder="e.g. TREASURER"></div>
          </div>
          <div class="vf-row">
            <div class="vf-cell"><span class="vf-lbl">Right — Approved for Payment (printed name)</span><input type="text" id="vtRightName" class="vf-in" value="${escapeAttr(t.rightName)}" placeholder="e.g. REYGIE P. LOPEZ"></div>
            <div class="vf-cell"><span class="vf-lbl">Right — Position</span><input type="text" id="vtRightPos" class="vf-in" value="${escapeAttr(t.rightPos)}" placeholder="e.g. PRESIDENT"></div>
          </div>
          <div class="vf-row" style="border-bottom:none;">
            <div class="vf-cell"><span class="vf-lbl">Manager — certification block (printed name)</span><input type="text" id="vtMgrName" class="vf-in" value="${escapeAttr(t.mgrName)}" placeholder="e.g. PATRICIA FAE C. RAMEL"></div>
            <div class="vf-cell"><span class="vf-lbl">Manager — Position</span><input type="text" id="vtMgrPos" class="vf-in" value="${escapeAttr(t.mgrPos)}" placeholder="e.g. MANAGER"></div>
          </div>
        </div>
        <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn-sm teal" onclick="appSaveVoucherTemplate()">Save Template</button>
          <button type="button" class="btn-sm" onclick="appResetVoucherTemplate()">Reset to defaults</button>
          <button type="button" class="btn-sm" onclick="appSwitchVoucherTab('details')">← Back to Voucher</button>
        </div>
        <div id="voucherMsg" class="hint" style="margin-top:8px;"></div>
        <div class="hint" style="margin-top:10px;"><b>Left</b> = Certified (Treasurer side) · <b>Right</b> = Approved for Payment (President side) · <b>Manager</b> = the certification checkbox block. Saved on this device; every printed voucher (Details, Register, Schedule) uses these.</div>
      </div>
    </div>`;
}

function appSwitchVoucherTab(tab) {
  voucherTab = tab;
  renderVoucher($q("#appContent"));
}

function renderVoucherDetails(el) {
  el.innerHTML = `
    <div class="card">
      <div class="card-header"><h3>Voucher Details</h3><div class="card-actions"><span class="hint">fill it up like the printed form ✓</span></div></div>
      <div class="card-body">
        <div class="vf-sheet">
          <div class="vf-head">
            <img src="assets/acti-logo.png" class="vf-logo" alt="ACTI">
            <div class="vf-title">DISBURSEMENT VOUCHER <span class="vf-sub">— same layout as the print</span></div>
          </div>
          <div class="vf-row">
            <div class="vf-cell" style="flex:1.3;"><span class="vf-lbl">DV No. (auto — editable)</span><input type="text" id="vRef" class="vf-in" value="${escapeAttr(voucherDraft.ref)}" placeholder="e.g. 26DV-12-00001"></div>
            <div class="vf-cell"><span class="vf-lbl">Type</span><select id="vType" class="vf-in">${['expense','income'].map(t => `<option ${voucherDraft.type===t?'selected':''}>${t}</option>`).join("")}</select></div>
            <div class="vf-cell"><span class="vf-lbl">Date</span><input type="date" id="vDate" class="vf-in" value="${escapeAttr(voucherDraft.date)}"></div>
          </div>
          <div class="vf-row">
            <div class="vf-cell"><span class="vf-lbl">Company / Name (Payee)</span><input type="text" id="vPayee" class="vf-in" value="${escapeAttr(voucherDraft.payee)}" placeholder="Who received or paid"></div>
          </div>
          <div class="vf-row">
            <div class="vf-cell"><span class="vf-lbl">Particulars</span><textarea id="vParticular" class="vf-in" rows="2" placeholder="Purpose / details">${escapeHtml(voucherDraft.particular)}</textarea></div>
          </div>
          <div class="vf-row">
            <div class="vf-cell"><span class="vf-lbl">Mode of Payment</span><select id="vMode" class="vf-in"><option value="BPI" ${(voucherDraft.mode || "BPI") === "BPI" ? "selected" : ""}>BPI</option><option value="CASH" ${voucherDraft.mode === "CASH" ? "selected" : ""}>CASH</option></select></div>
            <div class="vf-cell"><span class="vf-lbl">Check No. (optional — never required)</span><input type="text" id="vCheckNo" class="vf-in" value="${escapeAttr(voucherDraft.checkNo || "")}" placeholder="e.g. 329350"></div>
          </div>
          <div class="vf-amount">
            <span class="vf-lbl">Amount</span>
            <div class="vf-amt-main">₱ <input type="number" id="vAmount" class="vf-in amt" step="0.01" min="0" value="${escapeAttr(voucherDraft.amount)}" placeholder="0.00"></div>
            <div class="vf-lines">
              <div class="vf-lines-head"><span>Add Amount — extra amounts added to the base amount <span class="hint">(printed inside the AMOUNT box)</span></span><button type="button" class="btn-sm" onclick="appVoucherLineAdd('add')">＋ Add amount line</button></div>
              ${(voucherDraft.adds || []).map((a, i) => `
                <div style="display:flex;gap:6px;align-items:center;margin-top:4px;flex-wrap:wrap;">
                  <input type="text" value="${escapeAttr(a.label || "")}" placeholder="e.g. 13th month pro-rate" oninput="appVoucherLineEdit('add',${i},'label',this.value)" style="flex:2;min-width:150px;">
                  <input type="number" value="${escapeAttr(a.amount || "")}" step="0.01" placeholder="0.00" oninput="appVoucherLineEdit('add',${i},'amount',this.value)" style="flex:1;min-width:100px;">
                  <button type="button" class="btn-sm" onclick="appVoucherLineEdit('add',${i},'del')" style="color:var(--error);">✕</button>
                </div>`).join("")}
              <div class="vf-lines-head" style="margin-top:8px;"><span>Less Amount — deducted from the amount due (advances, loans, deductions); pick the account for the Accounting Entry</span><button type="button" class="btn-sm" onclick="appVoucherLineAdd('less')">＋ Less amount line</button></div>
              ${(voucherDraft.lesses || []).map((l, i) => `
                <div style="display:flex;gap:6px;align-items:center;margin-top:4px;flex-wrap:wrap;">
                  <input type="text" value="${escapeAttr(l.label || "")}" placeholder="e.g. CA 11-10" oninput="appVoucherLineEdit('less',${i},'label',this.value)" style="flex:2;min-width:130px;">
                  <input type="number" value="${escapeAttr(l.amount || "")}" step="0.01" placeholder="0.00" oninput="appVoucherLineEdit('less',${i},'amount',this.value)" style="flex:1;min-width:95px;">
                  <select onchange="appVoucherLineEdit('less',${i},'account',this.value)" style="flex:2;min-width:190px;">
                    <option value="" ${!l.account ? "selected" : ""}>— account —</option>
                    <optgroup label="Advances">${DV_COA_ADV.map(a => `<option value="${a[0]}" ${l.account === a[0] ? "selected" : ""}>${escapeHtml(a[0])} — ${escapeHtml(a[1])}</option>`).join("")}</optgroup>
                    <optgroup label="Expenses">${DV_COA_EXPENSE.map(a => `<option value="${a[0]}" ${l.account === a[0] ? "selected" : ""}>${escapeHtml(a[0])} — ${escapeHtml(a[1])}</option>`).join("")}</optgroup>
                    <optgroup label="Income">${DV_COA_INCOME.map(a => `<option value="${a[0]}" ${l.account === a[0] ? "selected" : ""}>${escapeHtml(a[0])} — ${escapeHtml(a[1])}</option>`).join("")}</optgroup>
                  </select>
                  <button type="button" class="btn-sm" onclick="appVoucherLineEdit('less',${i},'del')" style="color:var(--error);">✕</button>
                </div>`).join("")}
            </div>
            <div id="vNet" class="vf-amt-due">Amount Due: ${fmtMoney(voucherNet())}</div>
          </div>
          <div class="vf-row">
            <div class="vf-cell"><span class="vf-lbl">Account (COA) — drives the Accounting Entry</span>
              <select id="vAccount" class="vf-in">
                <option value="">— none (blank form) —</option>
                <optgroup label="Expenses">
                  ${DV_COA_EXPENSE.map(a => `<option value="${a[0]}" ${voucherDraft.account===a[0]?'selected':''}>${escapeHtml(a[0])} — ${escapeHtml(a[1])}</option>`).join("")}
                </optgroup>
                <optgroup label="Income">
                  ${DV_COA_INCOME.map(a => `<option value="${a[0]}" ${voucherDraft.account===a[0]?'selected':''}>${escapeHtml(a[0])} — ${escapeHtml(a[1])}</option>`).join("")}
                </optgroup>
              </select>
            </div>
          </div>
          <div class="vf-je">
            <span class="vf-lbl">Accounting Entry (auto — exactly what prints)</span>
            <div id="jePreview">${voucherJePreviewHtml()}</div>
          </div>
          <div class="vf-row" style="border-bottom:none;">
            <div class="vf-cell"><span class="vf-lbl">Remarks (printed at bottom)</span><input type="text" id="vRemarks" class="vf-in" value="${escapeAttr(voucherDraft.remarks || "")}" placeholder="Optional note on the print"></div>
          </div>
        </div>
        <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn-sm teal" onclick="appSaveVoucherDraft()">Save Draft</button>
          ${voucherDraft._editId
            ? `<button type="button" class="btn-sm teal" onclick="appUpdateVoucher()">Update Voucher</button>`
            : `<button type="button" class="btn-sm" onclick="appPostVoucher()" ${voucherDraft.status==='posted'?'disabled':''}>Post Voucher</button>`}
          <button type="button" class="btn-sm teal" onclick="appPrintDraftVoucher()">Print Voucher</button>
          <button type="button" class="btn-sm" onclick="appClearVoucher()">New</button>
        </div>
        <div id="voucherMsg" class="hint" style="margin-top:8px;"></div>
      </div>
    </div>

    <div class="card" style="margin-top:16px;">
      <div class="card-header"><h3>Voucher Register</h3><div class="card-actions"><button class="btn-sm teal" onclick="appExportVoucherList()">⬇ Download List</button><button class="btn-sm" onclick="appNavigate('voucher')">Refresh</button></div></div>
      <div class="card-body">
        <table>
          <thead><tr><th>Ref</th><th>Check No.</th><th>Date</th><th>Type</th><th>Payee / Payer</th><th>Particulars</th><th>Amount</th><th>Status</th><th>Posted By</th><th>Actions</th></tr></thead>
          <tbody id="voucherList"></tbody>
        </table>
      </div>
    </div>
  `;

  const fields = ["vRef","vDate","vType","vAccount","vPayee","vParticular","vAmount","vCheckNo","vRemarks","vMode"];
  fields.forEach(f => {
    const inp = $q("#"+f);
    if (inp) inp.addEventListener("input", () => appAutoSaveVoucher());
  });

  renderVoucherList();
}

/* ---------------- Voucher list export (detailed CSV, their master-list style) */
function appExportVoucherList() {
  const rows = state.vouchers.slice().sort((a, b) =>
    String(a.date || a.createdAt || "").localeCompare(String(b.date || b.createdAt || ""))
  );
  if (!rows.length) { showToast("No vouchers to export yet.", "warn"); return; }
  const esc = (v) => {
    const s = String(v == null ? "" : v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const acctName = (code) => {
    if (!code) return "";
    const all = DV_CASH.concat(DV_COA_ADV, DV_COA_EXPENSE, DV_COA_INCOME);
    const hit = all.find(r => r[0] === code);
    return hit ? hit[1] : "";
  };
  const head = ["DATE", "CHECK NUMBER", "DISBURSEMENT VOUCHER NO.", "TYPE", "ACCOUNT CODE", "ACCOUNT NAME", "PAYEE", "PARTICULARS", "AMOUNT DUE", "GROSS AMOUNT", "ADD/LESS DETAIL", "STATUS", "POSTED BY", "REMARKS"];
  const lines = [head.map(esc).join(",")];
  rows.forEach(v => {
    const base = Number(v.amount || 0);
    const sA = (v.adds || []).reduce((s, a) => s + Number(a.amount || 0), 0);
    const sL = (v.lesses || []).reduce((s, a) => s + Number(a.amount || 0), 0);
    const due = v.net != null ? Number(v.net) : base + sA - sL;
    const detail = [];
    (v.adds || []).forEach(a => {
      if (Number(a.amount || 0) || a.label) detail.push("add " + (a.label || "") + " " + Number(a.amount || 0).toFixed(2));
    });
    (v.lesses || []).forEach(a => {
      if (Number(a.amount || 0) || a.label) detail.push("less " + (a.label || "") + " " + Number(a.amount || 0).toFixed(2) + (a.account ? " [" + a.account + "]" : ""));
    });
    lines.push([
      v.date || String(v.createdAt || "").slice(0, 10),
      v.checkNo || "",
      v.ref,
      v.type || "",
      v.account || "",
      acctName(v.account),
      v.payee || "",
      v.particular || "",
      due.toFixed(2),
      (base + sA).toFixed(2),
      detail.join(" | "),
      v.status || "",
      v.createdBy || "",
      v.remarks || ""
    ].map(esc).join(","));
  });
  const csv = "\uFEFF" + lines.join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "ACTI-Voucher-List-" + new Date().toISOString().slice(0, 10) + ".csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  showToast("Voucher list downloaded (" + rows.length + " rows) ✓", "ok");
}

/* ---------------- Payment Schedule (reminders for upcoming vouchers) --------- */
function schedReminder(s, today) {
  if (s.status === "done") return { text: "Done", style: "badge-success" };
  if (s.date < today) return { text: "Overdue", style: "", error: true };
  if (s.date === today) return { text: "Due today", style: "badge-warning" };
  const d = Math.round((Date.parse(s.date + "T00:00:00") - Date.parse(today + "T00:00:00")) / 86400000);
  return { text: d === 1 ? "Tomorrow" : "In " + d + " days", style: "badge-bg" };
}

function schedAccountLabel(code) {
  if (!code) return "—";
  const hit = DV_COA_EXPENSE.concat(DV_COA_INCOME).find(a => a[0] === code);
  return hit ? hit[0] : code;
}

let schedPrintFor = null;

function renderPaymentSched(el) {
  const today = new Date().toISOString().split("T")[0];
  const rows = schedData().slice().sort((a, b) => {
    if (a.status !== b.status) return a.status === "pending" ? -1 : 1;
    return String(a.date).localeCompare(String(b.date));
  });

  el.innerHTML = `
    <div class="card">
      <div class="card-header"><h3>Add Scheduled Payment</h3></div>
      <div class="card-body">
        <div class="form-grid" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr));">
          <div class="field">
            <label>Due Date</label>
            <input type="date" id="scDate" value="${today}">
          </div>
          <div class="field">
            <label>Payee</label>
            <input type="text" id="scPayee" placeholder="Who will be paid">
          </div>
          <div class="field">
            <label>Particulars / what voucher?</label>
            <input type="text" id="scDesc" placeholder="e.g. December payroll, rent, supplier...">
          </div>
          <div class="field">
            <label>Amount (₱)</label>
            <input type="number" id="scAmount" step="0.01" min="0" placeholder="0.00">
          </div>
          <div class="field">
            <label>Account (COA)</label>
            <select id="scAccount">
              <option value="">— none —</option>
              <optgroup label="Expenses">
                ${DV_COA_EXPENSE.map(a => `<option value="${a[0]}">${escapeHtml(a[0])} — ${escapeHtml(a[1])}</option>`).join("")}
              </optgroup>
              <optgroup label="Income">
                ${DV_COA_INCOME.map(a => `<option value="${a[0]}">${escapeHtml(a[0])} — ${escapeHtml(a[1])}</option>`).join("")}
              </optgroup>
            </select>
          </div>
        </div>
        <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn-sm teal" onclick="appSchedAdd()">Add to Schedule</button>
        </div>
        <div id="schedMsg" class="hint" style="margin-top:8px;"></div>
      </div>
    </div>

    <div class="card" style="margin-top:16px;">
      <div class="card-header"><h3>Schedule List</h3><div class="card-actions"><span class="hint">Pending on top, sorted by due date</span></div></div>
      <div class="card-body">
        <table>
          <thead><tr><th>Due Date</th><th>Reminder</th><th>Payee</th><th>Particulars</th><th>Amount</th><th>Account</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            ${rows.map(s => {
              const r = schedReminder(s, today);
              return `
              <tr>
                <td><strong>${escapeHtml(s.date)}</strong></td>
                <td><span class="badge ${r.style}" ${r.error ? 'style="background:var(--error);color:#fff;"' : ''}>${r.text}</span></td>
                <td>${escapeHtml(s.payee || "—")}</td>
                <td>${escapeHtml(s.desc || "")}</td>
                <td>${s.amount !== "" && s.amount != null ? fmtMoney(Number(s.amount)) : "—"}</td>
                <td>${escapeHtml(schedAccountLabel(s.account))}</td>
                <td><span class="badge ${s.status === 'done' ? 'badge-success' : 'badge-warning'}">${escapeHtml(s.status)}</span></td>
                <td style="display:flex;gap:4px;flex-wrap:wrap;">
                  ${s.status === "pending"
                    ? `<button class="btn-sm teal" onclick="appSchedAction('${s.id}','done')" style="padding:3px 6px;font-size:0.72rem;">✓ Done</button>`
                    : `<button class="btn-sm" onclick="appSchedAction('${s.id}','reopen')" style="padding:3px 6px;font-size:0.72rem;">↩ Reopen</button>`}
                  <button class="btn-sm" onclick="appSchedAction('${s.id}','voucher')" style="padding:3px 6px;font-size:0.72rem;">🧾 Make Voucher</button>
                  <button class="btn-sm teal" onclick="appSchedAction('${s.id}','print')" style="padding:3px 6px;font-size:0.72rem;">🖨 Print</button>
                  <button class="btn-sm" onclick="appSchedAction('${s.id}','delete')" style="padding:3px 6px;font-size:0.72rem;color:var(--error);">✕</button>
                </td>
              </tr>${schedPrintFor === s.id ? `
              <tr>
                <td colspan="8" style="background:rgba(70,105,165,0.08);padding:10px 12px;">
                  <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;">
                    <div class="field" style="margin:0;min-width:150px;">
                      <label>Voucher Date</label>
                      <input type="date" id="spDate" value="${s.date || today}">
                    </div>
                    <div class="field" style="margin:0;min-width:150px;">
                      <label>Check No. (optional)</label>
                      <input type="text" id="spCheckNo" placeholder="e.g. 329350">
                    </div>
                    <button class="btn-sm teal" onclick="appSchedAction('${s.id}','printgo')">🖨 Print DV — auto no. ${nextDvRef(s.date || today)}</button>
                    <button class="btn-sm" onclick="appSchedAction('${s.id}','printcancel')">Cancel</button>
                  </div>
                  <div class="hint" style="margin-top:6px;">DV number is auto-assigned from the voucher date. Printing saves the voucher (posted) and opens the print dialog.</div>
                </td>
              </tr>` : ""}`;
            }).join("") || `<tr><td colspan="8" style="text-align:center;color:var(--ink-dim);padding:14px;">No scheduled payments yet — add your payment schedule list here so you get reminded which vouchers to prepare.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function appSchedAdd() {
  const date = ($q("#scDate") || {}).value || "";
  const desc = ((($q("#scDesc") || {}).value) || "").trim();
  const payee = ((($q("#scPayee") || {}).value) || "").trim();
  const amount = ($q("#scAmount") || {}).value || "";
  const account = ($q("#scAccount") || {}).value || "";
  if (!date || !desc) {
    const m = $q("#schedMsg");
    if (m) m.textContent = "Fill Due Date and Particulars first.";
    return;
  }
  schedData().push({ id: "s" + Date.now(), date, desc, payee, amount, account, status: "pending", createdAt: nowIso() });
  schedPersist();
  renderVoucher($q("#appContent"));
  showToast("Added to payment schedule ✓", "ok");
}

function appSchedAction(id, act) {
  const list = schedData();
  const s = list.find(x => x.id === id);
  if (!s) return;

  if (act === "done" || act === "reopen") {
    s.status = act === "done" ? "done" : "pending";
    schedPersist();
    renderVoucher($q("#appContent"));
    showToast(act === "done" ? "Marked done ✓" : "Reopened ✓", "ok");
    return;
  }

  if (act === "delete") {
    if (!confirm("Delete this schedule entry?")) return;
    paymentSched = list.filter(x => x.id !== id);
    schedPersist();
    renderVoucher($q("#appContent"));
    showToast("Schedule entry deleted", "ok");
    return;
  }

  if (act === "print") {
    schedPrintFor = schedPrintFor === id ? null : id;
    renderVoucher($q("#appContent"));
    return;
  }

  if (act === "printcancel") {
    schedPrintFor = null;
    renderVoucher($q("#appContent"));
    return;
  }

  if (act === "printgo") {
    const today = new Date().toISOString().split("T")[0];
    const date = ($q("#spDate") || {}).value || s.date || today;
    const checkNo = ((($q("#spCheckNo") || {}).value) || "").trim();
    if (!s.payee || !s.amount) {
      showToast("Schedule entry needs payee and amount to print a voucher.", "warn");
      return;
    }
    const ref = nextDvRef(date);
    if (!confirm("Print " + ref + "?\n\nPayee: " + s.payee + "\nAmount: " + fmtMoney(Number(s.amount)) + "\nDate: " + date + (checkNo ? "\nCheck No.: " + checkNo : ""))) return;
    const entry = {
      id: "v" + Date.now(),
      ref,
      date,
      type: "expense",
      account: s.account || "",
      payee: s.payee,
      particular: s.desc || "",
      amount: Number(s.amount),
      checkNo,
      remarks: "",
      status: "posted",
      createdBy: currentUser ? currentUser.email : ADMIN_EMAIL,
      createdAt: nowIso()
    };
    state.vouchers.unshift(entry);
    state.cashflow.unshift({
      id: "c" + Date.now(),
      date,
      type: "out",
      category: "Payment",
      amount: Number(s.amount),
      ref,
      note: entry.particular,
      source: "voucher"
    });
    audit("voucher_printed", ref, "printed from schedule: " + entry.payee + " ₱" + entry.amount);
    persist();
    notif(currentUser ? currentUser.id : "all", "Voucher " + ref + " posted (" + fmtMoney(entry.amount) + ")", "voucher");
    schedPrintFor = null;
    renderVoucher($q("#appContent"));
    openDisbursementPrint({
      ref,
      date,
      type: "expense",
      payee: entry.payee,
      particular: entry.particular,
      amount: entry.amount,
      account: entry.account,
      checkNo,
      remarks: ""
    });
    showToast(ref + " auto-numbered & sent to print ✓", "ok");
    return;
  }

  if (act === "voucher") {
    const today = new Date().toISOString().split("T")[0];
    const draft = lsLoad("voucher_draft") ||
      { ref: nextDvRef(s.date || today), date: today, account: "", payee: "", particular: "", amount: "", type: "expense", status: "draft" };
    voucherDraft = Object.assign({}, draft, {
      date: s.date || draft.date || today,
      payee: s.payee || draft.payee || "",
      particular: s.desc || draft.particular || "",
      amount: s.amount || draft.amount || "",
      account: s.account || draft.account || ""
    });
    lsSave("voucher_draft", voucherDraft);
    voucherTab = "details";
    renderVoucher($q("#appContent"));
    showToast("Draft filled from schedule — review, then Print ✓", "ok");
  }
}

function appAutoSaveVoucher() {
  const refEl = $q("#vRef");
  if (!refEl) return;
  /* every read is null-safe: a missing field must never throw here —
     Save Draft / Post / Print all run through this first */
  const val = (sel, fallback) => (($q(sel) || {}).value) || fallback || "";
  voucherDraft = {
    ref: refEl.value || (voucherDraft && voucherDraft.ref) || "",
    date: val("#vDate"),
    type: val("#vType", "expense"),
    account: val("#vAccount"),
    payee: val("#vPayee"),
    particular: val("#vParticular"),
    amount: val("#vAmount"),
    checkNo: val("#vCheckNo"),
    remarks: val("#vRemarks"),
    mode: val("#vMode", null) || (voucherDraft && voucherDraft.mode) || "BPI",
    adds: (voucherDraft && voucherDraft.adds) || [],
    lesses: (voucherDraft && voucherDraft.lesses) || [],
    _editId: (voucherDraft && voucherDraft._editId) || null,
    status: "draft"
  };
  lsSave("voucher_draft", voucherDraft);
  try { refreshVoucherSheet(); } catch (e) { /* preview is cosmetic — never block the action */ }
  /* silent autosave: no per-keystroke message/toast — the header badge shows the state */
}

function showVoucherMsg(t) {
  const m = $q("#voucherMsg");
  if (m) {
    m.textContent = t;
    setTimeout(() => { if (m && m.textContent === t) m.textContent = ""; }, 6000);
  }
  /* also pop a centered toast so the result is impossible to miss */
  try { showToast(t); } catch (e) {}
}

function voucherNet(d) {
  d = d || voucherDraft || {};
  const base = Number(d.amount || 0);
  const adds = (d.adds || []).reduce((s, a) => s + Number(a.amount || 0), 0);
  const less = (d.lesses || []).reduce((s, a) => s + Number(a.amount || 0), 0);
  return base + adds - less;
}

function appVoucherLineEdit(kind, i, field, value) {
  if (!voucherDraft) return;
  const key = kind === "add" ? "adds" : "lesses";
  const arr = voucherDraft[key] = voucherDraft[key] || [];
  if (field === "del") arr.splice(i, 1);
  else if (arr[i]) arr[i][field] = value;
  const n = $q("#vNet");
  if (n) n.textContent = "Amount Due: " + fmtMoney(voucherNet());
  lsSave("voucher_draft", voucherDraft);
  if (field === "del") renderVoucher($q("#appContent"));
  else refreshVoucherSheet();
}

function appVoucherLineAdd(kind) {
  if (!voucherDraft) return;
  const key = kind === "add" ? "adds" : "lesses";
  const arr = voucherDraft[key] = voucherDraft[key] || [];
  arr.push(kind === "add" ? { label: "", amount: "" } : { label: "", amount: "", account: "0-1207-00" });
  lsSave("voucher_draft", voucherDraft);
  renderVoucher($q("#appContent"));
  refreshVoucherSheet();
}

/* ---- Shared Accounting Entry builder: the PRINT and the live form preview
   both read voucherJeRows, so what you see while filling = what prints ---- */
function voucherJeRows(d) {
  d = d || {};
  const adds = Array.isArray(d.adds) ? d.adds : [];
  const lesses = Array.isArray(d.lesses) ? d.lesses : [];
  const sumAdds = adds.reduce((s, a) => s + Number(a.amount || 0), 0);
  const sumLess = lesses.reduce((s, a) => s + Number(a.amount || 0), 0);
  const gross = Number(d.amount || 0) + sumAdds;
  const net = gross - sumLess;
  const isExp = d.type !== "income";
  const sel = d.account ? DV_COA_EXPENSE.concat(DV_COA_INCOME).find(a => a[0] === d.account) : null;
  if (!sel || gross <= 0) return { rows: [], total: 0, isExp: isExp, gross: gross, net: net };
  const title = (code) => {
    const hit = DV_CASH.concat(DV_COA_ADV, DV_COA_EXPENSE, DV_COA_INCOME).find(a => a[0] === code);
    return hit ? hit[1] : code;
  };
  const lines = [];
  if (isExp) {
    lines.push({ t: sel[1], c: sel[0], dr: gross });
    const groups = new Map();
    lesses.forEach(l => {
      const amt = Number(l.amount || 0);
      if (amt <= 0) return;
      const code = l.account || "";
      const key = code || ("__" + (l.label || "less"));
      const g = groups.get(key) || { t: code ? title(code) : ("Less: " + (l.label || "Deduction")), c: code || "—", cr: 0 };
      g.cr += amt;
      groups.set(key, g);
    });
    groups.forEach(g => lines.push(g));
    if (net !== 0) lines.push({ t: DV_CASH[1], c: DV_CASH[0], cr: net });
    return { rows: lines, total: gross, isExp: isExp, gross: gross, net: net };
  }
  lines.push({ t: DV_CASH[1], c: DV_CASH[0], dr: net });
  lines.push({ t: sel[1], c: sel[0], cr: net });
  return { rows: lines, total: net, isExp: isExp, gross: gross, net: net };
}

function voucherJePreviewHtml() {
  const je = voucherJeRows(voucherDraft || {});
  if (!je.rows.length) {
    return `<div class="je-empty">Set an Account (COA) + amount → the Accounting Entry builds here automatically (exactly what prints).</div>`;
  }
  const rows = je.rows.map((l, i) => `
    <div class="vf-je-row${i > 0 ? " ind" : ""}">
      <span class="vj-t">${escapeHtml(l.t)}</span>
      <span class="vj-c">${escapeHtml(l.c)}</span>
      <span class="vj-dr">${l.dr ? "₱ " + fmtMoney(l.dr) : ""}</span>
      <span class="vj-cr">${l.cr ? "₱ " + fmtMoney(l.cr) : ""}</span>
    </div>`).join("");
  return `
    <div class="vf-je-row hdr"><span>Account Title</span><span>Account Code</span><span>Debit</span><span>Credit</span></div>
    ${rows}
    <div class="vf-je-row tot"><span>TOTAL</span><span></span><span></span><span>₱ ${fmtMoney(je.total)}</span></div>`;
}

function refreshVoucherSheet() {
  const je = $q("#jePreview");
  if (je) je.innerHTML = voucherJePreviewHtml();
  const n = $q("#vNet");
  if (n) n.textContent = "Amount Due: " + fmtMoney(voucherNet());
}

/* ---- Print template: editable signatories (Edit Template tab) ---- */
function voucherTemplate() {
  const d = lsLoad("voucher_template") || {};
  return {
    leftName: d.leftName || "DANICA R. TULIAO",
    leftPos: d.leftPos || "TREASURER",
    rightName: d.rightName || "REYGIE P. LOPEZ",
    rightPos: d.rightPos || "PRESIDENT",
    mgrName: d.mgrName || "PATRICIA FAE C. RAMEL",
    mgrPos: d.mgrPos || "MANAGER"
  };
}

function appSaveVoucherTemplate() {
  const g = (id) => ((($q(id) || {}).value) || "").trim();
  const t = {
    leftName: g("#vtLeftName"), leftPos: g("#vtLeftPos"),
    rightName: g("#vtRightName"), rightPos: g("#vtRightPos"),
    mgrName: g("#vtMgrName"), mgrPos: g("#vtMgrPos")
  };
  if (!t.leftName || !t.rightName || !t.mgrName) {
    showVoucherMsg("Signatory names cannot be blank.");
    return;
  }
  lsSave("voucher_template", t);
  showVoucherMsg("Signatories saved — they will appear on every printed voucher ✓");
}

function appResetVoucherTemplate() {
  lsSave("voucher_template", null);
  renderVoucher($q("#appContent"));
  showVoucherMsg("Signatories reset to defaults ✓");
}

function appSaveVoucherDraft() {
  appAutoSaveVoucher();
  showVoucherMsg("Draft saved ✓");
}

function appClearVoucher() {
  if (!confirm("Clear the draft voucher?")) return;
  const today = new Date().toISOString().split("T")[0];
  voucherDraft = { ref: nextDvRef(today), date: today, account: "", payee: "", particular: "", amount: "", checkNo: "", remarks: "", adds: [], lesses: [], type: "expense", status: "draft" };
  lsSave("voucher_draft", voucherDraft);
  renderVoucher($q("#appContent"));
  showVoucherMsg("New draft started");
}

function appPostVoucher() {
  appAutoSaveVoucher();
  const d = voucherDraft;
  if (!d || !d.payee || !d.amount) { showVoucherMsg("Fill payee and amount first."); return; }
  const ref = String(d.ref || "").trim();
  if (!ref) { showVoucherMsg("DV No. cannot be blank."); return; }
  if (state.vouchers.some(x => x.ref === ref)) {
    showVoucherMsg("DV No. " + ref + " is already used — change it before posting.");
    return;
  }
  if ((d.lesses || []).some(l => Number(l.amount || 0) > 0 && !l.account)) {
    showVoucherMsg("Each Less amount needs an account (for the Accounting Entry).");
    return;
  }
  const netAmt = voucherNet(d);
  if (netAmt <= 0) { showVoucherMsg("Amount Due must be positive — check your Less amounts."); return; }
  const entry = {
    id: "v" + Date.now(),
    ref: ref,
    date: d.date,
    type: d.type,
    account: d.account || "",
    payee: d.payee,
    particular: d.particular,
    amount: Number(d.amount),
    checkNo: d.checkNo || "",
    remarks: d.remarks || "",
    mode: d.mode || "BPI",
    adds: (d.adds || []).filter(a => a.label || Number(a.amount || 0)),
    lesses: (d.lesses || []).filter(a => a.label || Number(a.amount || 0)),
    net: netAmt,
    status: "posted",
    createdBy: currentUser ? currentUser.email : ADMIN_EMAIL,
    createdAt: nowIso()
  };
  state.vouchers.unshift(entry);
  audit("voucher_posted", entry.ref, `${d.type} ₱${netAmt} to ${d.payee}`);
  state.cashflow.unshift({
    id: "c" + Date.now(),
    date: d.date,
    type: d.type === "income" ? "in" : "out",
    category: d.type === "income" ? "Receipt" : "Payment",
    amount: netAmt,
    ref: entry.ref,
    note: d.particular,
    source: "voucher"
  });
  lsSave("voucher_draft", null);
  voucherDraft = null;
  persist();
  renderVoucher($q("#appContent"));
  showVoucherMsg("Voucher posted & cash flow updated ✓");
  notif(currentUser ? currentUser.id : "all", `Voucher ${entry.ref} posted (${fmtMoney(entry.net)})`, "voucher");
}

function appEditVoucher(id) {
  const v = state.vouchers.find(x => x.id === id);
  if (!v) { showVoucherMsg("Voucher not found."); return; }
  voucherDraft = {
    ref: v.ref,
    date: v.date || String(v.createdAt || "").slice(0, 10),
    type: v.type || "expense",
    account: v.account || "",
    payee: v.payee || "",
    particular: v.particular || "",
    amount: v.amount,
    checkNo: v.checkNo || "",
    remarks: v.remarks || "",
    mode: v.mode || "BPI",
    adds: (v.adds || []).map(a => Object.assign({}, a)),
    lesses: (v.lesses || []).map(a => Object.assign({}, a)),
    status: v.status || "posted",
    _editId: v.id
  };
  lsSave("voucher_draft", voucherDraft);
  voucherTab = "details";
  renderVoucher($q("#appContent"));
  showToast("Editing " + v.ref + " — change anything, then Update Voucher ✓", "ok");
}

function appUpdateVoucher() {
  appAutoSaveVoucher();
  const d = voucherDraft;
  if (!d || !d._editId) return;
  const v = state.vouchers.find(x => x.id === d._editId);
  if (!v) { showVoucherMsg("Voucher no longer exists."); return; }
  if (!d.payee || !d.amount) { showVoucherMsg("Fill payee and amount first."); return; }
  if ((d.lesses || []).some(l => Number(l.amount || 0) > 0 && !l.account)) {
    showVoucherMsg("Each Less amount needs an account (for the Accounting Entry).");
    return;
  }
  const netAmt = voucherNet(d);
  if (netAmt <= 0) { showVoucherMsg("Amount Due must be positive — check your Less amounts."); return; }
  const oldRef = v.ref;
  const newRef = String(d.ref || "").trim();
  if (!newRef) { showVoucherMsg("DV No. cannot be blank."); return; }
  if (newRef !== oldRef && state.vouchers.some(x => x.id !== v.id && x.ref === newRef)) {
    showVoucherMsg("DV No. " + newRef + " is already used by another voucher.");
    return;
  }
  const oldNet = v.net != null ? Number(v.net) : Number(v.amount || 0);
  v.ref = newRef;
  v.date = d.date;
  v.type = d.type;
  v.account = d.account || "";
  v.payee = d.payee;
  v.particular = d.particular;
  v.amount = Number(d.amount);
  v.checkNo = d.checkNo || "";
  v.remarks = d.remarks || "";
  v.mode = d.mode || "BPI";
  v.adds = (d.adds || []).filter(a => a.label || Number(a.amount || 0));
  v.lesses = (d.lesses || []).filter(a => a.label || Number(a.amount || 0));
  v.net = netAmt;
  const cf = state.cashflow.find(c => c.ref === oldRef && c.source === "voucher");
  if (cf) {
    cf.ref = newRef;
    cf.amount = netAmt;
    if (d.type === "income") { cf.type = "in"; cf.category = "Receipt"; }
    else { cf.type = "out"; cf.category = "Payment"; }
  }
  audit("voucher_updated", newRef, (newRef !== oldRef ? oldRef + " → " + newRef + "; " : "") + "Amount Due ₱" + oldNet + " → ₱" + netAmt);
  persist();
  renderVoucher($q("#appContent"));
  showVoucherMsg("Voucher " + v.ref + " updated ✓ (Amount Due " + fmtMoney(netAmt) + ")");
}

/* ==========================================================================
   MODULE: AUTO VOUCHER — Disbursement Voucher printing (ACTI form format,
   replicates the reference 'SAMPLE VOUCHER.pdf' layout)
   ========================================================================== */
const DV_CASH = ["0-1101-00", "CASH IN BANK - BPI"];
const DV_COA_ADV = [
  ["0-1207-00", "Advances to Officers and Employees"],
];
const DV_COA_EXPENSE = [
  ["4-1000-00", "SERVICE FEE- ICPAR"],
  ["4-2000-00", "WEB HOSTING EXPENSE"],
  ["4-3000-00", "WEBSITE DESIGN AND DEVELOPMENT"],
  ["5-1101-00", "SALARIES & WAGES"],
  ["5-1101-01", "SALARIES & WAGES - CONTRACTUAL"],
  ["5-1102-00", "13TH MONTH PAY"],
  ["5-1103-00", "SSS, MED, EC & OTHER CONT."],
  ["5-1104-00", "HDMF CONTRIBUTION"],
  ["5-1105-00", "EMPLOYEES ALLOWANCE & BENEFITS"],
  ["5-1106-00", "OFFICERS ALLOWANCE & BENEFITS"],
  ["5-1107-00", "PHILHEALTH CONTRIBUTION"],
  ["5-1201-00", "LEGAL, AUDIT & OTHER PROF FEE"],
  ["5-1202-00", "DEPRECIATION EXPENSE - OFFICE EQUIPMENT"],
  ["5-1202-01", "DEPRECIATION EXPENSE - BUILDING AND OTHER STRUCTURES"],
  ["5-1202-02", "DEPRECIATION EXPENSE - INFORMATION AND COMMUNICATION EQUIPMENT"],
  ["5-1202-03", "DEPRECIATION EXPENSE - LEASEHOLD IMPROVEMENTS"],
  ["5-1202-04", "DEPRECIATION EXPENSE - FURNITURE AND FIXTURES"],
  ["5-1202-05", "DEPRECIATION EXPENSE - OTHER PROPERTY, PLANT & EQUIPMENT"],
  ["5-1204-00", "REPAIRS & MAINT - BLDG. RENT"],
  ["5-1205-01", "SERVICE FEE - SECURITY"],
  ["5-1205-02", "SERVICE FEE - JANITORIAL"],
  ["5-1206-00", "TAXES,LICENSES & PERMIT"],
  ["5-1206-01", "INCOME TAX EXPENSE"],
  ["5-1206-02", "DOCUMENTARY STAMP"],
  ["5-1207-01", "REGISTRATION, TRANSFER & MORTGAGE"],
  ["5-1207-02", "INSURANCE EXPENSE"],
  ["5-1207-03", "DUES & SUBSCRIPTION"],
  ["5-1207-04", "NOTARIAL FEE"],
  ["5-1210-00", "OVERTIME EXPENSES"],
  ["5-1302-00", "OFFICE SUPPLIES EXPENSE"],
  ["5-1303-00", "TRAVELLING, GAS & OIL EXPENSE"],
  ["5-1304-00", "LIGHTS & WATER"],
  ["5-1305-00", "TELEPHONE, TELEGRAPH & POSTAGE EXPENSE"],
  ["5-1306-00", "RENT EXPENSE"],
  ["5-1307-00", "REPAIRS & MAINTENANCE - VEHICLE"],
  ["5-1308-00", "OTHER CONTROLLABLE EXPENSES"],
  ["5-1308-01", "MEETINGS & CONFERENCE EXPENSES"],
  ["5-1308-02", "REPRESENTATION EXPENSE"],
  ["5-1308-04", "ADVERTISING EXPENSE"],
  ["5-1308-05", "HONORARIA EXPENSE"],
  ["5-1308-08", "BANK CHARGES"],
  ["5-1308-11", "MISCELLANEOUS EXPENSE"],
  ["5-1308-12", "OTHER EXPENSE"],
  ["5-1308-13", "INTEREST EXPENSE"]
];
const DV_COA_INCOME = [
  ["3-1000-00", "CERTIFICATION AND TRAINING INCOME"],
  ["3-2000-00", "MISCELLANEOUS INCOME"],
  ["6-0001-00", "INTEREST INCOME FROM S/A"]
];

/* DVYY-MM-NNNNN — running number resets every month (per the voucher spec) */
function nextDvRef(dateStr) {
  const d = dateStr ? new Date(dateStr + "T00:00:00") : new Date();
  const yy = String(d.getFullYear()).slice(-2);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const prefix = "DV" + yy + "-" + mm + "-";
  const n = state.vouchers.filter(v => String(v.ref || "").startsWith(prefix)).length + 1;
  return prefix + String(n).padStart(5, "0");
}

function dvLongDate(iso) {
  if (!iso) return "";
  const s = String(iso);
  const d = new Date(s.length === 10 ? s + "T00:00:00" : s);
  if (isNaN(d.getTime())) return s;
  return d.toLocaleDateString("en-PH", { year: "numeric", month: "long", day: "numeric" });
}

function appPrintVoucher(id) {
  const v = state.vouchers.find(x => x.id === id);
  if (!v) { alert("Voucher not found"); return; }
  openDisbursementPrint({
    ref: v.ref,
    date: v.date || v.createdAt,
    type: v.type,
    payee: v.payee,
    particular: v.particular,
    amount: v.amount,
    account: v.account || "",
    checkNo: v.checkNo || "",
    remarks: v.remarks || "",
    adds: v.adds || [],
    lesses: v.lesses || []
  });
}

function appPrintDraftVoucher() {
  appAutoSaveVoucher();
  const d = voucherDraft;
  if (!d) { alert("No draft voucher."); return; }
  if (!d.payee || !d.amount) { showVoucherMsg("Fill payee and amount first."); return; }
  if ((d.lesses || []).some(l => Number(l.amount || 0) > 0 && !l.account)) {
    showVoucherMsg("Each Less amount needs an account (for the Accounting Entry).");
    return;
  }
  if (voucherNet(d) <= 0) { showVoucherMsg("Amount Due must be positive — check your Less amounts."); return; }
  openDisbursementPrint(d);
}

function openDisbursementPrint(d) {
  const logo = new URL("assets/acti-logo.png", location.href).href;
  const e = escapeHtml;
  const fmt2 = (n) => Number(n || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const amtNum = fmt2(d.amount);
  const adds = Array.isArray(d.adds) ? d.adds : [];
  const lesses = Array.isArray(d.lesses) ? d.lesses : [];
  const sumAdds = adds.reduce((s, a) => s + Number(a.amount || 0), 0);
  const sumLess = lesses.reduce((s, a) => s + Number(a.amount || 0), 0);
  const gross = Number(d.amount || 0) + sumAdds;
  const net = gross - sumLess;
  const grossNum = fmt2(gross), netNum = fmt2(net);
  const dateStr = dvLongDate(d.date);
  const tmpl = voucherTemplate();
  const isExp = d.type !== "income";
  const sel = d.account ? DV_COA_EXPENSE.concat(DV_COA_INCOME).find(a => a[0] === d.account) : null;
  const hasJe = !!(sel && gross > 0);
  /* Accounting Entry body — lines come from the shared voucherJeRows (the same
     builder the live form preview uses); blank template marks (₱) when no account */
  let jeAT = "", jeAC = "", jeDR = "", jeCR = "", jeTot = "";
  if (hasJe) {
    const lines = voucherJeRows(d).rows;
    jeAT = lines.map((l, i) => `<div class="je-l${i > 0 ? " je-l2" : ""}">${e(l.t)}</div>`).join("");
    jeAC = lines.map(l => `<div class="je-l">${e(l.c)}</div>`).join("");
    jeDR = lines.map(l => l.dr ? `<div class="je-l je-ad">₱ ${fmt2(l.dr)}</div>` : `<div class="je-l">&nbsp;</div>`).join("");
    jeCR = lines.map(l => l.cr ? `<div class="je-l je-ac">₱ ${fmt2(l.cr)}</div>` : `<div class="je-l">&nbsp;</div>`).join("");
    jeTot = `<div class="je-total"><span>₱</span><span>${fmt2(isExp ? gross : net)}</span></div>`;
  } else {
    jeDR = `<div class="je-peso">₱</div>`;
    jeTot = `<div class="je-total"><span>₱</span><span>-</span></div>`;
  }

  /* AMOUNT cell: base amount on top, then add:/less: lines (their spreadsheet style) */
  let amtCell = `<div class="amt-row"><span>₱</span><span>${amtNum}</span></div>`;
  const amtLines = (tag, items) => `<div class="amt-extra"><div class="amt-tag">${tag}:</div>` +
    items.map(a => `<div class="amt-line"><span class="amt-lbl">${e(a.label || "")}</span><span>${fmt2(a.amount)}</span></div>`).join("") +
    `</div>`;
  if (adds.length) amtCell += amtLines("add", adds);
  if (lesses.length) amtCell += amtLines("less", lesses);

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Disbursement Voucher ${e(d.ref || "")} — ACTI Control Center</title>
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  @page { size: letter; margin: 0.4in; }
  body { font-family:"Times New Roman", Times, serif; color:#000; background:#fff; padding:14px; }
  @media print { body { padding:0; } }
  table.dv { border-collapse:collapse; table-layout:fixed; width:474.9pt; margin:0 auto;
             border:1.6px solid #000; zoom:1.16; }
  :where(table.dv td) { border:1.6px solid #000; padding:0; vertical-align:middle;
                font-family:"Times New Roman", Times, serif; color:#000; }
  /* row heights (measured from the reference PDF) */
  .r-hdr>td{height:54pt} .r-title>td{height:29.35pt} .r-mode>td{height:37.05pt}
  .r-payee>td,.r-addr>td{height:18pt} .r-ph>td{height:15.15pt}
  .r-pbody>td{height:107.25pt} .r-due>td{height:15.35pt} .r-ael>td{height:15.1pt}
  .r-jeh>td{height:11pt} .r-jeb>td{height:66.4pt} .r-ch>td{height:15.3pt}
  .r-cb>td{height:45pt} .r-sig>td{height:12.25pt} .r-pn>td{height:21.75pt}
  .r-pos>td{height:11.55pt} .r-date>td{height:11.3pt} .r-rcpt>td{height:11.55pt}
  .r-last>td{height:15.65pt} .r-note>td{height:16pt}
  /* header */
  .r-hdr>td{position:relative; vertical-align:top}
  .hdr-logo{position:absolute; left:6pt; top:2.5pt; width:48pt; height:48pt}
  .hdr-text{padding-left:60pt}
  .co1{font-size:13.85pt; font-weight:bold; color:#0099cc; text-align:center; line-height:16pt;
       padding-top:2pt; white-space:nowrap}
  .co2{font-size:13.11pt; font-weight:bold; color:#0099cc; text-align:center; line-height:17pt}
  .co3{font-size:6.88pt; text-align:center; line-height:8.6pt}
  .co4{font-size:6.9pt; text-align:center; line-height:8.85pt}
  /* title */
  .c-title{font-size:14.09pt; font-weight:bold; text-align:center}
  .c-dv{vertical-align:top; padding:1.4pt 0 0 2pt}
  .dv-l1{font-size:7.12pt; font-weight:bold; line-height:13.3pt}
  .dv-l2{font-size:7.31pt; font-weight:bold; line-height:13.3pt}
  /* mode of payment */
  .mode-lab{font-size:7.33pt; font-weight:bold; text-align:center; line-height:8.8pt;
            padding-top:9.7pt; vertical-align:top}
  .mode-val{font-size:7.5pt; font-weight:bold; line-height:12.4pt; padding-left:2.25pt; vertical-align:top}
  /* payee / address */
  .c-lab{font-size:7.3pt; font-weight:bold; text-align:center}
  .v-payee{font-size:8.48pt; font-weight:bold; padding-left:2.25pt}
  .v-tin{font-size:7.38pt; padding-left:3.85pt}
  /* particulars / amount */
  .c-ph{font-size:7.52pt; font-weight:bold; text-align:center}
  .c-amt-h{font-size:7.44pt; font-weight:bold; text-align:center}
  .c-part{font-size:7.6pt; line-height:10.5pt; padding:0 8pt; text-align:center; vertical-align:middle}
  .c-due{font-size:7.42pt; font-weight:bold; text-align:center}
  .amt-row{display:flex; justify-content:space-between; font-size:7.6pt}
  .r-pbody .c-amt{vertical-align:top; overflow:hidden}
  .r-pbody .amt-row{padding:0.5pt 11.85pt 0 2.8pt}
  .amt-extra{font-size:6.5pt; padding:0 11.85pt 0 2.8pt}
  .amt-tag{line-height:8pt; padding-top:1pt}
  .amt-line{display:flex; justify-content:space-between; line-height:8.4pt; gap:4pt}
  .amt-lbl{white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
  .r-due .amt-row{padding:0 11.85pt 0 2.8pt}
  /* accounting entry */
  .c-ael{font-size:7.45pt; font-weight:bold; padding-left:9.65pt}
  .c-jh{font-size:7.3pt; text-align:center}
  .r-jeb>td{vertical-align:top}
  .je-l{font-size:7.5pt; line-height:10pt; padding-left:7pt}
  .je-l2{padding-left:17pt}
  .c-jac{text-align:center}
  .c-jac .je-l{padding-left:0}
  .je-ad{text-align:right; padding:0 3.5pt 0 0}
  .je-ac{text-align:right; padding:0 11.85pt 0 0}
  .je-peso{font-size:7.6pt; line-height:10pt; padding-left:36pt}
  .c-jc{position:relative}
  .je-total{position:absolute; bottom:0.7pt; left:2.15pt; right:11.85pt;
            display:flex; justify-content:space-between; font-size:7.6pt; line-height:9pt}
  /* certified / approved */
  .c-cert{font-size:7.25pt; font-weight:bold; padding-left:8.25pt}
  .c-appr{font-size:7.51pt; font-weight:bold; padding-left:3.4pt}
  .r-cb>td{vertical-align:top}
  .c-cb{padding:8.5pt 0 0 9.35pt}
  .cb-line{display:flex; align-items:flex-start; gap:4.5pt}
  .cbx{flex:none; display:inline-flex; align-items:center; justify-content:center;
       width:11.5pt; height:7.6pt; border:0.9px solid #000; font-size:6.4pt;
       line-height:1; margin-top:1.2pt}
  .cb-t{font-size:7.42pt; line-height:9.5pt; padding-right:8pt}
  .cb-line+.cb-line{margin-top:0}
  .cb-line2 .cb-t{line-height:9pt}
  .cb-line3{padding-left:16pt}
  .cb-line3 .cb-t{line-height:9pt}
  .mgr-wrap{margin-left:34pt; width:166.3pt; text-align:center}
  .mgr-name{font-size:7.56pt; font-weight:bold; line-height:10pt; padding-top:26pt;
            border-bottom:0.9px solid #000}
  .mgr-pos{font-size:7.48pt; line-height:8.5pt; padding-top:0.7pt}
  /* signature rows */
  .c-lbl{font-size:7.3pt; padding-left:8.25pt; text-align:left}
  .c-lbl-c{text-align:center; padding-left:0}
  .c-pn{font-size:7.5pt; font-weight:bold; text-align:center; vertical-align:bottom}
  .r-pos .c-val{font-size:7.45pt; text-align:center}
  /* receipt / JEV */
  .c-rcpt{font-size:7.43pt; font-weight:bold; padding-left:8.45pt}
  .c-jev{font-size:7.86pt; font-weight:bold; padding-left:3.85pt}
  .c-nsg{font-size:6.91pt; padding-left:2.85pt}
  .c-dl{font-size:7.04pt; padding-left:3.8pt}
  /* note */
  .c-note{font-size:6.9pt; padding-left:8.25pt}
  .c-note b{font-size:7.08pt}
  .c-remarks{font-size:7.08pt; padding:2pt 8pt 0 8.25pt; vertical-align:top}
</style>
</head>
<body>
<table class="dv">
  <colgroup>
    <col style="width:63.6pt"><col style="width:149.55pt"><col style="width:68.05pt"><col style="width:41.05pt">
    <col style="width:41.2pt"><col style="width:41.95pt"><col style="width:8.45pt"><col style="width:61.05pt">
  </colgroup>
  <tr class="r-hdr">
    <td colspan="8">
      <img class="hdr-logo" src="${logo}" alt="ACTI Seal">
      <div class="hdr-text">
        <div class="co1">ACCOUNTING CERTIFICATION AND TRAINING INSTITUTE,</div>
        <div class="co2">INC.</div>
        <div class="co3">2nd Floor Vicente Manlapaz Bldg., District I, Cauayan City, Isabela</div>
        <div class="co4">TIN: 602-580-815-0000</div>
      </div>
    </td>
  </tr>
  <tr class="r-title">
    <td colspan="5" class="c-title">DISBURSEMENT VOUCHER</td>
    <td colspan="3" class="c-dv">
      <div class="dv-l1">Date: ${e(dateStr)}</div>
      <div class="dv-l2">DV No. : ${e(d.ref || "")}</div>
    </td>
  </tr>
  <tr class="r-mode">
    <td class="mode-lab">Mode of<br>Payment</td>
    <td colspan="7" class="mode-val">
      Bank Account: Bank of the Philippine Island - Cauayan Branch<br>
      Check No.: ${e(d.checkNo || "")}<br>
      Check Date: ${e(dateStr)}
    </td>
  </tr>
  <tr class="r-payee">
    <td class="c-lab">Payee</td>
    <td colspan="2" class="v-payee">${e(d.payee || "")}</td>
    <td colspan="5" class="v-tin">TIN/Employee No.:</td>
  </tr>
  <tr class="r-addr">
    <td class="c-lab">Address</td>
    <td colspan="2"></td>
    <td colspan="5"></td>
  </tr>
  <tr class="r-ph">
    <td colspan="7" class="c-ph">PARTICULARS</td>
    <td class="c-amt-h">AMOUNT</td>
  </tr>
  <tr class="r-pbody">
    <td colspan="7" class="c-part">${e(d.particular || "")}</td>
    <td class="c-amt">${amtCell}</td>
  </tr>
  <tr class="r-due">
    <td colspan="7" class="c-due">Amount Due</td>
    <td class="c-amt"><div class="amt-row"><span>₱</span><span>${netNum}</span></div></td>
  </tr>
  <tr class="r-ael"><td colspan="8" class="c-ael">Accounting Entry:</td></tr>
  <tr class="r-jeh">
    <td colspan="2" class="c-jh">Account Title</td>
    <td colspan="2" class="c-jh">Account Code</td>
    <td colspan="2" class="c-jh">Debit</td>
    <td colspan="2" class="c-jh">Credit</td>
  </tr>
  <tr class="r-jeb">
    <td colspan="2" class="c-jat">${jeAT}</td>
    <td colspan="2" class="c-jac">${jeAC}</td>
    <td colspan="2" class="c-jd">${jeDR}</td>
    <td colspan="2" class="c-jc">${jeCR}${jeTot}</td>
  </tr>
  <tr class="r-ch">
    <td colspan="2" class="c-cert">Certified:</td>
    <td colspan="6" class="c-appr">Approved for Payment:</td>
  </tr>
  <tr class="r-cb">
    <td colspan="2" class="c-cb">
      <div class="cb-line"><span class="cbx">&#10003;</span><span class="cb-t">Cash available</span></div>
      <div class="cb-line cb-line2"><span class="cbx">&#10003;</span><span class="cb-t">Supporting documents complete and amount claimed proper</span></div>
    </td>
    <td colspan="6">
      <div class="mgr-wrap">
        <div class="mgr-name">${e(tmpl.mgrName)}</div>
        <div class="mgr-pos">${e(tmpl.mgrPos)}</div>
      </div>
    </td>
  </tr>
  <tr class="r-sig">
    <td class="c-lbl">Signature</td><td></td>
    <td class="c-lbl c-lbl-c">Signature</td><td colspan="5"></td>
  </tr>
  <tr class="r-pn">
    <td class="c-lbl">Printed Name</td><td class="c-pn">${e(tmpl.leftName)}</td>
    <td class="c-lbl c-lbl-c">Printed Name</td><td colspan="5" class="c-pn">${e(tmpl.rightName)}</td>
  </tr>
  <tr class="r-pos">
    <td class="c-lbl">Position</td><td class="c-val">${e(tmpl.leftPos)}</td>
    <td class="c-lbl c-lbl-c">Position</td><td colspan="5" class="c-val">${e(tmpl.rightPos)}</td>
  </tr>
  <tr class="r-date">
    <td class="c-lbl">Date</td><td></td>
    <td class="c-lbl c-lbl-c">Date</td><td colspan="5"></td>
  </tr>
  <tr class="r-rcpt">
    <td colspan="6" class="c-rcpt">Receipt of Payment:</td>
    <td colspan="2" class="c-jev">JEV No.</td>
  </tr>
  <tr class="r-last">
    <td class="c-nsg">Name &amp; Signature :</td><td></td>
    <td colspan="4" class="c-dl">Date</td><td colspan="2"></td>
  </tr>
  <tr class="r-note">
    <td colspan="8" class="c-note"><b>Note:</b>&nbsp;</td>
  </tr>
  <tr class="r-remarks">
    <td colspan="8" class="c-remarks" style="height:${d.remarks ? 16 : 24}pt"><b>Remarks:</b>&nbsp;${e(d.remarks || "")}</td>
  </tr>
</table>
<script>
window.addEventListener("load", function () {
  setTimeout(function () { window.print(); }, 150);
});
</script>
</body>
</html>`;
  const win = window.open("", "_blank");
  if (!win) { alert("Please allow popups to print vouchers."); return; }
  win.document.write(html);
  win.document.close();
}

function appDeleteVoucher(id) {
  if (!isAdmin()) { alert("Only admins can delete vouchers"); return; }
  const v = state.vouchers.find(x => x.id === id);
  if (!v) return;
  if (!confirm(`Delete voucher ${v.ref} (${fmtMoney(v.amount)})?`)) return;
  state.vouchers = state.vouchers.filter(x => x.id !== id);
  audit("voucher_deleted", v.ref, `Deleted voucher ${v.ref}`);
  persist();
  renderVoucher($q("#appContent"));
}

function renderVoucherList() {
  const t = $q("#voucherList");
  if (!t) return;
  t.innerHTML = state.vouchers.map(v => `
    <tr>
      <td><strong>${escapeHtml(v.ref)}</strong></td>
      <td>${escapeHtml(v.checkNo || "")}</td>
      <td>${fmtDate(v.createdAt || v.date)}</td>
      <td><span class="badge ${v.type==='income'?'badge-success':'badge-info'}">${escapeHtml(v.type)}</span></td>
      <td>${escapeHtml(v.payee)}</td>
      <td>${escapeHtml(v.particular)}</td>
      <td>${fmtMoney(v.net != null ? v.net : Number(v.amount || 0))}</td>
      <td><span class="badge badge-bg">${escapeHtml(v.status)}</span></td>
      <td style="font-size:0.75rem;color:var(--ink-dim);">${escapeHtml(v.createdBy)}</td>
      <td style="display:flex;gap:4px;">
        <button class="btn-sm" onclick="appEditVoucher('${v.id}')" style="padding:3px 6px;font-size:0.72rem;">✏ Edit</button>
        <button class="btn-sm teal" onclick="appPrintVoucher('${v.id}')" style="padding:3px 6px;font-size:0.72rem;">Print</button>
        ${isAdmin() ? `<button class="btn-sm" onclick="appDeleteVoucher('${v.id}')" style="padding:3px 6px;font-size:0.72rem;color:var(--error);">Delete</button>` : ''}
      </td>
    </tr>
  `).join("") || `<tr><td colspan="10" style="text-align:center;color:var(--ink-dim);padding:14px;">No vouchers yet</td></tr>`;
}

/* ==========================================================================
   MODULE: CASH FLOW + SOA
   ========================================================================== */
function renderCashFlow(el) {
  const ins = state.cashflow.filter(c => c.type === "in").reduce((a,c)=>a+Number(c.amount||0),0);
  const outs = state.cashflow.filter(c => c.type === "out").reduce((a,c)=>a+Number(c.amount||0),0);
  el.innerHTML = `
    <div class="module-header">
      <div>
        <h2>Cash Flow + SOA</h2>
        <div class="sub">Money in vs money out. Sync from vouchers and upload Statement of Account (SOA) PDF.</div>
      </div>
      <div class="card-actions">
        <button class="btn-sm teal" onclick="appSyncVouchersToCashFlow()">Sync from Vouchers</button>
        <button class="btn-sm" onclick="appOpenSOAUpload()">Upload SOA PDF</button>
        <button class="btn-sm" onclick="appAddCashFlowModal()">+ Entry</button>
        <button type="button" class="btn-sm teal" onclick="appExportCashFlowList()">⬇ Download List</button>
        <button class="btn-sm" onclick="appNavigateBack()">Back</button>
      </div>
    </div>

    <div class="kpi-row">
      <div class="kpi"><div class="kpi-label">Cash In</div><div class="kpi-value">${fmtMoney(ins)}</div><div class="kpi-delta pos">Inflows</div></div>
      <div class="kpi"><div class="kpi-label">Cash Out</div><div class="kpi-value">${fmtMoney(outs)}</div><div class="kpi-delta neg">Outflows</div></div>
      <div class="kpi"><div class="kpi-label">Net Cash</div><div class="kpi-value">${fmtMoney(ins-outs)}</div><div class="kpi-delta ${ins>=outs?'pos':'neg'}">${ins>=outs?'Surplus':'Deficit'}</div></div>
    </div>

    <div class="card">
      <div class="card-header"><h3>Cash Flow Entries</h3></div>
      <div class="card-body">
        <table>
          <thead><tr><th>Date</th><th>Type</th><th>Category</th><th>Ref</th><th>Amount</th><th>Note</th><th>Action</th></tr></thead>
          <tbody id="cashflowList"></tbody>
        </table>
      </div>
    </div>

    <div class="card" style="margin-top:16px;">
      <div class="card-header"><h3>Uploaded Statement of Account (SOA) Documents</h3></div>
      <div class="card-body">
        <table>
          <thead><tr><th>File Name</th><th>Description</th><th>Size</th><th>Uploaded By</th><th>Date</th><th>Actions</th></tr></thead>
          <tbody id="soaList"></tbody>
        </table>
      </div>
    </div>
  `;

  const t = $q("#cashflowList");
  if (t) {
    t.innerHTML = state.cashflow.map(c => `
      <tr>
        <td>${fmtDate(c.date)}</td>
        <td><span class="badge ${c.type==='in'?'badge-success':'badge-error'}">${c.type === 'in' ? 'IN' : 'OUT'}</span></td>
        <td>${escapeHtml(c.category)}</td>
        <td>${escapeHtml(c.ref || "-")}</td>
        <td>${c.type === 'in' ? "+" : "-"}${fmtMoney(c.amount)}</td>
        <td>${escapeHtml(c.note)}</td>
        <td>
          <button class="btn-sm" onclick="appDeleteCashFlow('${c.id}')" style="padding:3px 6px;font-size:0.72rem;color:var(--error);">Delete</button>
        </td>
      </tr>
    `).join("") || `<tr><td colspan="7" style="text-align:center;color:var(--ink-dim);padding:14px;">No cash flow entries yet</td></tr>`;
  }

  const soaTable = $q("#soaList");
  if (soaTable) {
    soaTable.innerHTML = (state.soaUploads || []).map(s => `
      <tr>
        <td><strong>${escapeHtml(s.fileName)}</strong></td>
        <td>${escapeHtml(s.desc || "-")}</td>
        <td>${escapeHtml(s.fileSize)}</td>
        <td>${escapeHtml(s.uploadedBy)}</td>
        <td>${fmtDate(s.uploadedAt)}</td>
        <td style="display:flex;gap:4px;">
          <button class="btn-sm teal" onclick="appDownloadSOA('${s.id}')" style="padding:3px 6px;font-size:0.72rem;">Download PDF</button>
          ${isAdmin() ? `<button class="btn-sm" onclick="appDeleteSOA('${s.id}')" style="padding:3px 6px;font-size:0.72rem;color:var(--error);">Delete</button>` : ''}
        </td>
      </tr>
    `).join("") || `<tr><td colspan="6" style="text-align:center;color:var(--ink-dim);padding:14px;">No SOA PDFs uploaded yet</td></tr>`;
  }
}

async function appSyncVouchersToCashFlow() {
  if (!confirm("Create cash flow entries from all posted vouchers?")) return;
  let added = 0;
  state.vouchers.forEach(v => {
    const already = state.cashflow.find(c => c.ref === v.ref && c.source === "voucher");
    if (!already) {
      state.cashflow.unshift({
        id: "c" + Date.now() + Math.random().toString(36).slice(2,5),
        date: v.date || new Date().toISOString().split("T")[0],
        type: v.type === "income" ? "in" : "out",
        category: v.type === "income" ? "Voucher Income" : "Voucher Expense",
        amount: Number(v.amount),
        ref: v.ref,
        note: v.particular,
        source: "voucher",
        createdAt: nowIso()
      });
      added++;
    }
  });
  audit("cashflow_sync", "vouchers", `${added} voucher(s) synced to cash flow`);
  persist();
  renderCashFlow($q("#appContent"));
  notif(currentUser ? currentUser.id : "all", `${added} voucher(s) synced to cash flow`, "cashflow");
}

function appAddCashFlowModal() {
  const mod = document.createElement("div");
  mod.className = "modal-overlay";
  mod.innerHTML = `
    <div class="modal" style="max-width:500px;">
      <div class="modal-header"><h3>Add Cash Flow Entry</h3><button class="btn-close" onclick="this.closest('.modal-overlay').remove()">&times;</button></div>
      <div class="modal-body">
        <div class="form-grid">
          <div class="field">
            <label>Date</label>
            <input type="date" id="cfDate" value="${new Date().toISOString().split('T')[0]}">
          </div>
          <div class="field">
            <label>Flow Type</label>
            <select id="cfType"><option value="in">Cash In (Inflow)</option><option value="out">Cash Out (Outflow)</option></select>
          </div>
          <div class="field">
            <label>Category</label>
            <input type="text" id="cfCategory" placeholder="e.g. Training Fees, Rent, Supplies">
          </div>
          <div class="field">
            <label>Amount (₱)</label>
            <input type="number" id="cfAmount" step="0.01" min="0" placeholder="0.00">
          </div>
          <div class="field">
            <label>Reference # (Optional)</label>
            <input type="text" id="cfRef" placeholder="e.g. INV-001 or V-2026-0001">
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label>Particulars / Note</label>
            <input type="text" id="cfNote" placeholder="Details about this transaction">
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn-sm" onclick="this.closest('.modal-overlay').remove()">Cancel</button>
        <button class="btn-sm teal" onclick="appSaveCashFlowEntry()">Save Entry</button>
      </div>
    </div>
  `;
  $q("#modals").appendChild(mod);
}

function appSaveCashFlowEntry() {
  const date = $q("#cfDate").value;
  const type = $q("#cfType").value;
  const category = $q("#cfCategory").value.trim();
  const amount = Number($q("#cfAmount").value || 0);
  const ref = $q("#cfRef").value.trim();
  const note = $q("#cfNote").value.trim();
  if (!date || !category || isNaN(amount) || amount <= 0) {
    alert("Please fill in date, category, and a valid amount.");
    return;
  }
  const entry = {
    id: "c" + Date.now(),
    date,
    type,
    category,
    amount,
    ref,
    note,
    createdAt: nowIso()
  };
  state.cashflow.unshift(entry);
  audit("cashflow_entry", `${type.toUpperCase()} ${category}`, fmtMoney(amount));
  persist();
  const mod = $q(".modal-overlay");
  if (mod) mod.remove();
  renderCashFlow($q("#appContent"));
  notif(currentUser ? currentUser.id : "all", `Cash flow entry added: ${category} (${fmtMoney(amount)})`, "cashflow");
}

function appDeleteCashFlow(id) {
  if (!confirm("Delete this cash flow entry?")) return;
  state.cashflow = state.cashflow.filter(c => c.id !== id);
  audit("cashflow_deleted", id, "Cash flow entry deleted");
  persist();
  renderCashFlow($q("#appContent"));
}

function appAddCashFlow() {
  appAddCashFlowModal();
}

/* ---------------- Cash flow export (detailed CSV, same style as the voucher list) */
function appExportCashFlowList() {
  const rows = state.cashflow.slice().sort((a, b) =>
    String(a.date || a.createdAt || "").localeCompare(String(b.date || b.createdAt || ""))
  );
  if (!rows.length) { showToast("No cash flow entries to export yet.", "warn"); return; }
  const esc = (v) => {
    const s = String(v == null ? "" : v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const head = ["DATE", "TYPE", "CATEGORY", "REF", "AMOUNT", "NOTE", "SOURCE"];
  const lines = [head.map(esc).join(",")];
  rows.forEach(c => {
    const amt = Number(c.amount || 0);
    lines.push([
      c.date || String(c.createdAt || "").slice(0, 10),
      c.type === "in" ? "IN" : "OUT",
      c.category || "",
      c.ref || "",
      (c.type === "out" ? -amt : amt).toFixed(2),
      c.note || "",
      c.source === "voucher" ? "voucher" : "manual"
    ].map(esc).join(","));
  });
  const csv = "\uFEFF" + lines.join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "ACTI-CashFlow-" + new Date().toISOString().slice(0, 10) + ".csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function appOpenSOAUpload() {
  const mod = document.createElement("div");
  mod.className = "modal-overlay";
  mod.innerHTML = `
    <div class="modal" style="max-width:500px;">
      <div class="modal-header"><h3>Upload SOA (Statement of Account)</h3><button class="btn-close" onclick="this.closest('.modal-overlay').remove()">&times;</button></div>
      <div class="modal-body">
        <div class="form-grid">
          <div class="field" style="grid-column:1/-1;">
            <label>SOA PDF File</label>
            <input type="file" id="soaFile" accept=".pdf">
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label>Description / Note</label>
            <input type="text" id="soaDesc" placeholder="e.g. November 2026 SOA Statement">
          </div>
        </div>
        <p class="hint" style="margin-top:6px;">Upload PDF only. File will be saved and downloadable anytime.</p>
      </div>
      <div class="modal-footer">
        <button class="btn-sm" onclick="this.closest('.modal-overlay').remove()">Cancel</button>
        <button class="btn-sm teal" onclick="appSaveSOA()">Upload PDF</button>
      </div>
    </div>
  `;
  $q("#modals").appendChild(mod);
}

async function appSaveSOA() {
  const fileInput = $q("#soaFile");
  const file = fileInput ? fileInput.files[0] : null;
  if (!file) { alert("Select a PDF file"); return; }
  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) { alert("Only PDF files allowed"); return; }
  if (file.size > 10 * 1024 * 1024) { alert("File too large (max 10MB)"); return; }

  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const soa = {
        id: "soa" + Date.now(),
        fileName: file.name,
        fileSize: (file.size / 1024 / 1024).toFixed(2) + " MB",
        dataUrl: e.target.result,
        uploadedBy: currentUser ? currentUser.email : ADMIN_EMAIL,
        uploadedAt: nowIso(),
        desc: ($q("#soaDesc") ? $q("#soaDesc").value.trim() : "")
      };
      try { await api.create("soaUploads", soa); } catch (_) {}
      state.soaUploads.unshift(soa);
      audit("soa_uploaded", soa.fileName, `SOA PDF uploaded (${soa.fileSize})`);
      notif(currentUser ? currentUser.id : "all", `SOA uploaded: ${soa.fileName}`, "cashflow");
      persist();
      const mod = $q(".modal-overlay");
      if (mod) mod.remove();
      renderCashFlow($q("#appContent"));
    } catch (errMsg) { alert(errMsg); }
  };
  reader.readAsDataURL(file);
}

function appDownloadSOA(id) {
  const soa = state.soaUploads.find(s => s.id === id);
  if (!soa) { alert("SOA not found"); return; }
  const a = document.createElement("a");
  a.href = soa.dataUrl;
  a.download = soa.fileName;
  a.click();
}

function appDeleteSOA(id) {
  if (!confirm("Delete this uploaded SOA document?")) return;
  state.soaUploads = state.soaUploads.filter(s => s.id !== id);
  audit("soa_deleted", id, "Deleted SOA PDF");
  persist();
  renderCashFlow($q("#appContent"));
}

/* ==========================================================================
   MODULE: AUTO PAYROLL
   ========================================================================== */
function renderPayroll(el) {
  const eligible = state.employees.filter(e => e.type !== "contractual");
  const totalGross = eligible.reduce((a,e)=>a+Number(e.salary||0),0);
  const totalNet = totalGross * 0.9;
  el.innerHTML = `
    <div class="module-header">
      <div>
        <h2>Auto Payroll</h2>
        <div class="sub">Active staff members. Auto-computes gross, statutory deductions (10%), and net pay.</div>
      </div>
      <div class="card-actions">
        <button class="btn-sm teal" onclick="appRunPayroll()">Run Payroll</button>
        <button class="btn-sm" onclick="appNavigateBack()">Back</button>
      </div>
    </div>

    <div class="kpi-row">
      <div class="kpi"><div class="kpi-label">Eligible Staff</div><div class="kpi-value">${eligible.length}</div><div class="kpi-delta neu">employees</div></div>
      <div class="kpi"><div class="kpi-label">Total Gross</div><div class="kpi-value">${fmtMoney(totalGross)}</div><div class="kpi-delta neu">per period</div></div>
      <div class="kpi"><div class="kpi-label">Est. Net Pay</div><div class="kpi-value">${fmtMoney(totalNet)}</div><div class="kpi-delta neu">after 10% deduction</div></div>
    </div>

    <div class="card">
      <div class="card-header"><h3>Payroll Register</h3></div>
      <div class="card-body">
        <table>
          <thead><tr><th>Period</th><th>Employee</th><th>Gross</th><th>Deductions</th><th>Net Pay</th><th>Status</th><th>Paid At</th></tr></thead>
          <tbody id="payrollList"></tbody>
        </table>
      </div>
    </div>
  `;
  const t = $q("#payrollList");
  t.innerHTML = state.payroll.map(p => {
    const emp = state.employees.find(e => e.id === p.employeeId);
    return `<tr>
      <td>${escapeHtml(p.period)}</td>
      <td>${escapeHtml(emp ? emp.name : "Staff")}</td>
      <td>${fmtMoney(p.gross)}</td>
      <td>${fmtMoney(p.deductions)}</td>
      <td>${fmtMoney(p.net)}</td>
      <td><span class="badge badge-bg">${escapeHtml(p.status)}</span></td>
      <td>${fmtDate(p.paidAt)}</td>
    </tr>`;
  }).join("") || `<tr><td colspan="7" style="text-align:center;color:var(--ink-dim);padding:14px;">No payroll runs yet</td></tr>`;
}

function appRunPayroll() {
  if (!confirm("Run auto payroll for all eligible employees?")) return;
  const period = "Payroll " + new Date().toLocaleDateString("en-PH", { month: "long", year: "numeric" });
  const today = new Date().toISOString().split("T")[0];
  const eligible = state.employees.filter(e => e.type !== "contractual");
  eligible.forEach(e => {
    const gross = Number(e.salary || 30000);
    const deductions = Math.round(gross * 0.10);
    state.payroll.unshift({
      id: "p" + Date.now() + Math.random().toString(36).slice(2,5),
      period, employeeId: e.id, gross, deductions,
      net: gross - deductions, status: "paid", paidAt: today
    });
    notif("all", `Payroll processed for ${escapeHtml(e.name)} — Net ${fmtMoney(gross - deductions)}`, "payroll");
  });
  audit("payroll_run", period, `Auto payroll for ${eligible.length} staff`);
  persist();
  renderPayroll($q("#appContent"));
}

/* ==========================================================================
   MODULE: BLOGGER AUTOMATION
   The passer pages, the workbook and the pictures are in js/blogger.js. The
   local drafts and their QR codes stay here, on the "Drafts" tab of that page.
   ========================================================================== */
function renderBloggerV2(el) {
  if (window.ACTIBloggerV2 && window.ACTIBloggerV2.mount) {
    return window.ACTIBloggerV2.mount(el, {
      api,
      showToast,
      back: appNavigateBack
    });
  }
  el.innerHTML = `
    <div class="empty-state">
      <div class="empty-icon">⚠️</div>
      <h3>Blogger Auto V2 script not loaded</h3>
      <p>Make sure js/blogger-v2.js is loaded before js/app.js in dashboard.html.</p>
    </div>`;
}
function renderBlogger(el) {
  if (window.ACTIBlogger && window.ACTIBlogger.mount) {
    return window.ACTIBlogger.mount(el, {
      api,
      showToast,
      back: appNavigateBack,
      paintDrafts: renderBlogDrafts
    });
  }
  // js/blogger.js did not load: the drafts still work
  return renderBlogDrafts(el);
}

function renderBlogDrafts(el) {
  el.innerHTML = `
    <div class="module-header">
      <div>
        <h2>Drafts</h2>
        <div class="sub">Posts drafted in this browser. QR code generated for each post. These are not published to the blog.</div>
      </div>
      <div class="card-actions">
        <button class="btn-sm teal" onclick="appOpenBlogModal()">+ New Post</button>
        <button class="btn-sm" onclick="appNavigateBack()">Back</button>
      </div>
    </div>

    <div class="card">
      <div class="card-header"><h3>Blog Posts</h3></div>
      <div class="card-body">
        <table>
          <thead><tr><th>Title</th><th>Status</th><th>Created</th><th>Actions</th></tr></thead>
          <tbody id="blogList"></tbody>
        </table>
      </div>
    </div>
  `;
  const t = el.querySelector("#blogList");
  t.innerHTML = state.blogs.map(b => `
    <tr>
      <td>${escapeHtml(b.title)}</td>
      <td><span class="badge ${b.status==='published'?'badge-success':'badge-warning'}">${escapeHtml(b.status)}</span></td>
      <td>${fmtDate(b.createdAt)}</td>
      <td style="display:flex;gap:4px;">
        <button class="btn-sm" onclick="appViewQR('${escapeHtml(b.id)}')">QR</button>
        <button class="btn-sm teal" onclick="appViewBlog('${escapeHtml(b.id)}')">View</button>
      </td>
    </tr>
  `).join("") || `<tr><td colspan="4" style="text-align:center;color:var(--ink-dim);padding:14px;">No posts yet</td></tr>`;
}

function appOpenBlogModal(blogId) {
  const existing = blogId ? state.blogs.find(b => b.id === blogId) : null;
  const mod = document.createElement("div");
  mod.className = "modal-overlay";
  mod.id = "blogModal";
  mod.innerHTML = `
    <div class="modal" style="max-width:560px;">
      <div class="modal-header">
        <h3>${existing ? "Edit Post" : "New Blog Post"}</h3>
        <button class="btn-close" onclick="this.closest('.modal-overlay').remove()">&times;</button>
      </div>
      <div class="modal-body">
        <div class="form-grid">
          <div class="field" style="grid-column:1/-1;">
            <label>Title</label>
            <input type="text" id="blogTitle" value="${existing ? escapeHtml(existing.title) : ''}" placeholder="e.g. Accounting Training Update">
          </div>
          <div class="field">
            <label>Status</label>
            <select id="blogStatus">${['draft','published'].map(s => `<option ${existing&&existing.status===s?'selected':''}>${s}</option>`).join("")}</select>
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label>Content</label>
            <textarea id="blogContent" placeholder="Write your update..." rows="5">${existing ? escapeHtml(existing.content || '') : ''}</textarea>
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn-sm" onclick="this.closest('.modal-overlay').remove()">Cancel</button>
        <button class="btn-sm teal" onclick="appSaveBlog('${existing ? existing.id : ''}')">Save Post</button>
      </div>
    </div>
  `;
  $q("#modals").appendChild(mod);
}

function appSaveBlog(id) {
  const title = $q("#blogTitle").value.trim();
  const status = $q("#blogStatus").value;
  const content = $q("#blogContent").value.trim();
  if (!title) { alert("Enter a title"); return; }
  if (id) {
    const b = state.blogs.find(b => b.id === id);
    if (b) {
      b.title = title; b.status = status; b.content = content;
      audit("blog_updated", title, "Edited post");
    }
  } else {
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-+/g,"-").replace(/^-|-$/g,"");
    const b = {
      id: "b" + Date.now(), title, slug, content, status,
      createdAt: nowIso(),
      url: window.location.origin + window.location.pathname + "?blog=" + slug
    };
    state.blogs.unshift(b);
    audit("blog_created", title, "New post " + (status === 'published' ? 'published' : 'draft'));
    notif(currentUser ? currentUser.id : "all", `New blog post: ${title}`, "blogger");
  }
  persist();
  const m = $q("#blogModal");
  if (m) m.remove();
  renderBlogger($q("#appContent"));
}

function appViewQR(id) {
  const b = state.blogs.find(x => x.id === id);
  if (!b) return;
  const mod = document.createElement("div");
  mod.className = "modal-overlay";
  mod.innerHTML = `
    <div class="modal" style="max-width:480px;text-align:center;">
      <div class="modal-header">
        <h3>QR Code</h3>
        <button class="btn-close" onclick="this.closest('.modal-overlay').remove()">&times;</button>
      </div>
      <div class="modal-body" style="padding:20px;">
        <div style="font-size:0.85rem;color:var(--ink-dim);margin-bottom:12px;">${escapeHtml(b.title)}</div>
        <div id="qrCanvas" style="margin:0 auto 12px;"></div>
        <div class="hint" style="margin-bottom:8px;">Scan to open: ${escapeHtml(b.url || location.origin)}</div>
        <button class="btn-sm" onclick="appDownloadQR('${b.id}')">Download</button>
        <button class="btn-sm teal" onclick="navigator.clipboard.writeText('${escapeHtml(b.url || location.origin)}')">Copy Link</button>
      </div>
    </div>
  `;
  $q("#modals").appendChild(mod);
  renderQR(b.url || location.origin, "qrCanvas");
}

function appDownloadQR(id) {
  const b = state.blogs.find(x => x.id === id);
  alert("QR Link: " + (b ? b.url : location.origin) + "\n(Right-click or screenshot the QR code to save as image)");
}

function appViewBlog(id) {
  const b = state.blogs.find(x => x.id === id);
  if (!b) return;
  const mod = document.createElement("div");
  mod.className = "modal-overlay";
  mod.innerHTML = `
    <div class="modal" style="max-width:620px;">
      <div class="modal-header">
        <h3>${escapeHtml(b.title)}</h3>
        <button class="btn-close" onclick="this.closest('.modal-overlay').remove()">&times;</button>
      </div>
      <div class="modal-body" style="padding:18px;">
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:12px;flex-wrap:wrap;">
          <span class="badge ${b.status==='published'?'badge-success':'badge-warning'}">${escapeHtml(b.status)}</span>
          <span style="font-size:0.75rem;color:var(--ink-dim);">Created ${fmtDate(b.createdAt)}</span>
        </div>
        <div style="white-space:pre-wrap;line-height:1.6;color:var(--ink);border-top:1px solid var(--line);padding-top:12px;font-size:0.85rem;">${escapeHtml(b.content || "")}</div>
      </div>
      <div class="modal-footer">
        <button class="btn-sm" onclick="this.closest('.modal-overlay').remove()">Close</button>
        <button class="btn-sm teal" onclick="this.closest('.modal-overlay').remove();appOpenBlogModal('${b.id}')">Edit</button>
      </div>
    </div>
  `;
  $q("#modals").appendChild(mod);
}

function renderQR(text, containerId) {
  const container = $q("#" + containerId);
  if (!container) return;
  try {
    if (typeof QRCode === "undefined") {
      container.innerHTML = `<div style="padding:20px;font-size:0.82rem;">QR Code: ${escapeHtml(text)}</div>`;
      return;
    }
    const qr = QRCode.encode(text, { ecLevel: 1 });   // 1 = L; the smallest version that fits
    const size = qr.moduleCount;
    const scale = 5;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", size * scale + 30);
    svg.setAttribute("height", size * scale + 30);
    svg.style.background = "#fff";
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (qr.modules[r][c]) {
          const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
          rect.setAttribute("x", c * scale + 15);
          rect.setAttribute("y", r * scale + 15);
          rect.setAttribute("width", scale);
          rect.setAttribute("height", scale);
          rect.setAttribute("fill", "#000");
          svg.appendChild(rect);
        }
      }
    }
    container.innerHTML = "";
    container.appendChild(svg);
  } catch (e) {
    container.innerHTML = `<div style="padding:20px;color:var(--error);">QR could not be rendered. Link: ${escapeHtml(text)}</div>`;
  }
}

/* ==========================================================================
   MODULE: ONLINE LEAVE FILING (ACTI FORM & MULTI-TAB PORTAL)
   Policy: 5 leave days per year, super admins control, supervisor edits need manager approval
   ========================================================================== */
function leaveEligible(emp) {
  const permDateStr = emp ? (emp.permanentDate || emp.joinDate || "2022-01-01") : "2022-01-01";
  const entitlement = 5; // 5 days per year
  return {
    eligible: true,
    entitlement,
    permDate: permDateStr,
    message: "Eligible: " + entitlement + " leave days per year"
  };
}

function renderLeave(el) {
  const myEmp = currentUser ? employeeByEmail(currentUser.email) : null;
  const pendingCount = state.leaves.filter(l => l.status === "pending").length;
  const myLeaves = currentUser ? state.leaves.filter(l => l.employeeEmail && l.employeeEmail.toLowerCase() === currentUser.email.toLowerCase()) : state.leaves;

  el.innerHTML = `
    <div class="module-header">
      <div>
        <h2>File Leave</h2>
        <div class="sub">Accounting Certification and Training Institute, Inc. • Cauayan City, Isabela (Policy: 5 leave days per year)</div>
      </div>
      <div class="card-actions">
        <button class="btn-sm teal" onclick="appSwitchLeaveTab('file')">+ File Official Form</button>
        <button class="btn-sm" onclick="appPrintLeave()">Print Summary</button>
        <button class="btn-sm" onclick="appNavigateBack()">Back</button>
      </div>
    </div>

    <!-- Multi-Tabs -->
    <div class="module-tabs">
      <button class="tab-btn ${leaveActiveTab === 'file' ? 'active' : ''}" onclick="appSwitchLeaveTab('file')">
        <span>📝 File Application Form</span>
      </button>
      <button class="tab-btn ${leaveActiveTab === 'approval' ? 'active' : ''}" onclick="appSwitchLeaveTab('approval')">
        <span>⏳ Requests for Approval</span>
        ${pendingCount > 0 ? `<span class="badge badge-warning" style="padding:2px 6px;font-size:0.68rem;">${pendingCount}</span>` : ''}
      </button>
      <button class="tab-btn ${leaveActiveTab === 'staff' ? 'active' : ''}" onclick="appSwitchLeaveTab('staff')">
        <span>👥 Staff List &amp; Leave Balances</span>
      </button>
      <button class="tab-btn ${leaveActiveTab === 'my' ? 'active' : ''}" onclick="appSwitchLeaveTab('my')">
        <span>📋 My Filed Leaves (${myLeaves.length})</span>
      </button>
    </div>

    <div id="leaveTabContent"></div>
  `;

  renderLeaveTabBody();
}

function appSwitchLeaveTab(tab) {
  leaveActiveTab = tab;
  renderLeave($q("#appContent"));
}

// In-memory signature storage for Leave Application Form
const paperFormSignatures = {
  emp: null,
  supervisor: null,
  manager: null,
  conforme: null,
  noted: null
};

function appAutoComputeLeaveDays() {
  const fromEl = $q("#pDateFrom");
  const toEl = $q("#pDateTo");
  const daysEl = $q("#pDays");
  const datesEl = $q("#pDates");
  if (!fromEl || !toEl || !daysEl) return;
  if (!fromEl.value) return;
  if (!toEl.value) toEl.value = fromEl.value;

  const d1 = new Date(fromEl.value);
  const d2 = new Date(toEl.value);
  if (isNaN(d1.getTime()) || isNaN(d2.getTime())) return;

  if (d2 < d1) {
    toEl.value = fromEl.value;
  }

  const diffTime = Math.abs(new Date(toEl.value) - d1);
  const diffDays = Math.max(1, Math.round(diffTime / (1000 * 60 * 60 * 24)) + 1);

  daysEl.value = diffDays + (diffDays === 1 ? " day" : " days");

  const opts = { month: "long", day: "numeric", year: "numeric" };
  const str1 = d1.toLocaleDateString("en-US", opts);
  const str2 = new Date(toEl.value).toLocaleDateString("en-US", opts);
  if (datesEl) {
    datesEl.value = (str1 === str2) ? str1 : `${str1} — ${str2}`;
  }
}

function appHandleSigUpload(event, targetKey) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function(e) {
    const img = new Image();
    img.onload = function() {
      // Process signature through canvas: automatic clean white/transparent background
      const canvas = document.createElement("canvas");
      const maxW = 320;
      const scale = Math.min(1, maxW / img.width);
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);

      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const data = imgData.data;

      // Scan all pixels: convert light/grayish paper background to transparent/white, darken ink
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;

        if (lum > 165) {
          // Background paper or light shadow -> transparent
          data[i + 3] = 0;
        } else {
          // Signature ink -> enhance contrast
          const alpha = Math.min(255, Math.round((1 - lum / 165) * 255 * 1.35));
          data[i] = 10;     // R
          data[i + 1] = 40; // G
          data[i + 2] = 65; // B
          data[i + 3] = alpha;
        }
      }

      ctx.putImageData(imgData, 0, 0);
      const cleanDataUrl = canvas.toDataURL("image/png");
      paperFormSignatures[targetKey] = cleanDataUrl;
      appRenderSignatureInBox(targetKey, cleanDataUrl);
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function appStampDigitalSignature(targetKey, name) {
  const canvas = document.createElement("canvas");
  canvas.width = 240;
  canvas.height = 60;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, 240, 60);

  ctx.font = "italic 23px 'Brush Script MT', 'Dancing Script', cursive, 'Segoe Script', sans-serif";
  ctx.fillStyle = "#0c424e";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  ctx.fillText(name || "Authorized Signature", 120, 28);

  // Artistic underline flourish
  ctx.beginPath();
  ctx.moveTo(30, 42);
  ctx.bezierCurveTo(85, 48, 155, 36, 210, 41);
  ctx.strokeStyle = "rgba(12, 66, 78, 0.75)";
  ctx.lineWidth = 1.8;
  ctx.stroke();

  const stampDataUrl = canvas.toDataURL("image/png");
  paperFormSignatures[targetKey] = stampDataUrl;
  appRenderSignatureInBox(targetKey, stampDataUrl);
}

function appClearSignature(targetKey) {
  paperFormSignatures[targetKey] = null;
  const box = $q(`#sigBox_${targetKey}`);
  if (box) {
    box.classList.remove("has-sig");
    box.innerHTML = `<span class="sig-placeholder-hint">Click or Upload Signature</span>`;
  }
}

function appRenderSignatureInBox(targetKey, dataUrl) {
  const box = $q(`#sigBox_${targetKey}`);
  if (!box) return;
  box.classList.add("has-sig");
  box.innerHTML = `<img src="${dataUrl}" alt="Digital Signature" class="sig-preview-img">`;
}

function appOnRecCheck(status) {
  if (status === "approved") {
    if ($q("#pRecApproved")) $q("#pRecApproved").checked = true;
    if ($q("#pRecDisapproved")) $q("#pRecDisapproved").checked = false;
  } else {
    if ($q("#pRecApproved")) $q("#pRecApproved").checked = false;
    if ($q("#pRecDisapproved")) $q("#pRecDisapproved").checked = true;
  }
}

function appOnAppCheck(status) {
  if (status === "approved") {
    if ($q("#pAppApproved")) $q("#pAppApproved").checked = true;
    if ($q("#pAppDisapproved")) $q("#pAppDisapproved").checked = false;
  } else {
    if ($q("#pAppApproved")) $q("#pAppApproved").checked = false;
    if ($q("#pAppDisapproved")) $q("#pAppDisapproved").checked = true;
  }
}

function renderLeaveTabBody() {
  const container = $q("#leaveTabContent");
  if (!container) return;

  const myEmp = currentUser ? employeeByEmail(currentUser.email) : null;
  const defaultEmpName = myEmp ? myEmp.name : (currentUser ? currentUser.name : "Edlene G. Lobendino");
  const defaultDesignation = myEmp ? (myEmp.designation || myEmp.type) : "Admin Staff";
  const defaultContact = myEmp ? (myEmp.contactNumber || "9693195520") : "9693195520";
  const defaultBalance = leaveBalanceOf(myEmp);

  if (leaveActiveTab === "file") {
    // Exact Authentic Paper Sheet Replica of image-24.png with all editable fields!
    container.innerHTML = `
      <div class="acti-paper-wrapper">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:8px;">
          <div id="paperStaffPicker" style="display:flex;align-items:center;gap:8px;">
            ${paperStaffPickerHtml()}
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn-sm" onclick="appResetPaperLeaveForm()">Reset Form</button>
            <button type="button" class="btn-sm teal" onclick="appPrintOfficialLeaveForm()">Print Form</button>
          </div>
        </div>

        <form id="actiPaperLeaveForm" onsubmit="event.preventDefault();appSubmitPaperLeave();">
          <div class="acti-paper-sheet">
            <!-- Header (Clean Circular Logo, No Black Box) -->
            <div class="paper-header">
              <img src="assets/acti-logo.png" alt="ACTI Seal" class="paper-logo">
              <div class="paper-company-title">ACCOUNTING CERTIFICATION AND TRAINING INSTITUTE, INC.</div>
              <div class="paper-company-sub">2nd Floor Vicente Manlapaz Bldg., District 1, Cauayan City, Isabela</div>
            </div>

            <!-- Banner -->
            <div class="paper-banner-title">APPLICATION FOR LEAVE</div>

            <!-- Meta Row: 4 Underlined Fields -->
            <div class="paper-meta-row">
              <div class="paper-meta-field">
                <span>DATE OF FILING :</span>
                <input type="text" id="pDateFiling" class="paper-line-input" value="${new Date().toLocaleDateString('en-US')}">
              </div>
              <div class="paper-meta-field">
                <span>NAME:</span>
                <input type="text" id="pEmpName" class="paper-line-input" value="${escapeHtml(defaultEmpName)}">
              </div>
              <div class="paper-meta-field">
                <span>DESIGNATION:</span>
                <input type="text" id="pDesignation" class="paper-line-input" value="${escapeHtml(defaultDesignation)}">
              </div>
              <div class="paper-meta-field">
                <span>CONTACT NUMBER:</span>
                <input type="text" id="pContact" class="paper-line-input" value="${escapeHtml(defaultContact)}">
              </div>
            </div>

            <!-- Subheader Banner -->
            <div class="paper-section-banner">DETAILS OF APPLICATION</div>

            <!-- Details Split Grid -->
            <div class="paper-details-grid">
              <!-- Left Column: Leave Types & Reason -->
              <div class="paper-col-left">
                <div>
                  <div style="font-weight:700;margin-bottom:6px;font-size:11px;">TYPE OF LEAVE APPLIED FOR</div>
                  <label class="paper-checkbox-item">
                    <input type="checkbox" id="pTypeVacation" onchange="appPaperToggleType('Vacation Leave')">
                    <span>Vacation Leave</span>
                  </label>
                  <label class="paper-checkbox-item">
                    <input type="checkbox" id="pTypeSick" onchange="appPaperToggleType('Sick Leave')">
                    <span>Sick Leave</span>
                  </label>
                  <div style="margin-top:4px;">
                    <span style="font-style:italic;">Others:</span>
                    <input type="text" id="pTypeOther" class="paper-line-input" value="Academic Leave" placeholder="Specify other leave type" style="margin-top:2px;">
                  </div>
                </div>

                <div style="margin-top:auto;">
                  <div style="font-weight:700;margin-bottom:4px;font-size:11px;">REASON FOR LEAVE</div>
                  <textarea id="pReason" class="paper-reason-textarea" rows="3" placeholder="State reason for leave application...">Final Examination in Legal and Judicial Ethics</textarea>
                </div>
              </div>

              <!-- Right Column: Dates (Auto-Compute), Days, Signature Upload -->
              <div class="paper-col-right">
                <div>
                  <div style="font-weight:700;margin-bottom:4px;font-size:11px;">INCLUSIVE DATES</div>
                  <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:4px;">
                    <div>
                      <span style="font-size:9.5px;color:#475569;font-weight:600;">Date From:</span>
                      <input type="date" id="pDateFrom" class="paper-line-input" value="${new Date().toISOString().split('T')[0]}" onchange="appAutoComputeLeaveDays()">
                    </div>
                    <div>
                      <span style="font-size:9.5px;color:#475569;font-weight:600;">Date To:</span>
                      <input type="date" id="pDateTo" class="paper-line-input" value="${new Date().toISOString().split('T')[0]}" onchange="appAutoComputeLeaveDays()">
                    </div>
                  </div>
                  <input type="text" id="pDates" class="paper-line-input" value="November 11, 2026" placeholder="e.g. November 11, 2026">
                  <div style="margin-top:10px;font-weight:600;font-size:11px;display:flex;align-items:center;justify-content:space-between;">
                    <span>NUMBER OF DAYS:</span>
                    <span style="font-size:9px;color:var(--teal);font-weight:500;">Auto-computed</span>
                  </div>
                  <input type="text" id="pDays" class="paper-line-input" value="1 day" readonly style="background:#f8fafc;font-weight:600;color:var(--teal);">
                </div>

                <!-- Employee Signature Upload & Line -->
                <div class="sig-capture-wrap" style="margin-top:16px;">
                  <div class="sig-preview-box" id="sigBox_emp">
                    <span class="sig-placeholder-hint">Click or Upload Signature</span>
                  </div>
                  <input type="file" id="sigFile_emp" accept="image/*" style="display:none;" onchange="appHandleSigUpload(event, 'emp')">
                  <div class="sig-tools-row no-print">
                    <button type="button" class="btn-sig-pill" onclick="$q('#sigFile_emp').click()">✍️ Upload PNG / JPG</button>
                    <button type="button" class="btn-sig-pill pill-stamp" onclick="appStampDigitalSignature('emp', $q('#pEmpName')?$q('#pEmpName').value:'Employee')">Stamp</button>
                    <button type="button" class="btn-sig-pill pill-clear" onclick="appClearSignature('emp')">Clear</button>
                  </div>
                  <input type="text" id="pSigEmpName" class="paper-line-input" value="${escapeHtml(defaultEmpName)}" style="text-align:center;font-weight:600;">
                  <div style="font-size:10px;font-style:italic;color:#475569;margin-top:2px;">Employee's Name and Signature</div>
                </div>
              </div>
            </div>

            <!-- Signatory Split: Recommended By & Approved By with Signature Upload & Check Badges -->
            <div class="paper-sig-box-split">
              <!-- Recommended By -->
              <div class="paper-sig-box">
                <div class="paper-sig-head">RECOMMENDED BY:</div>
                <div style="display:flex;gap:10px;margin-bottom:8px;">
                  <label class="paper-check-badge-label">
                    <input type="checkbox" id="pRecApproved" checked onchange="appOnRecCheck('approved')">
                    <span class="paper-check-badge approved">
                      <svg viewBox="0 0 24 24" width="13" height="13"><path d="M20 6L9 17l-5-5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
                      Approved
                    </span>
                  </label>
                  <label class="paper-check-badge-label">
                    <input type="checkbox" id="pRecDisapproved" onchange="appOnRecCheck('disapproved')">
                    <span class="paper-check-badge disapproved">
                      <svg viewBox="0 0 24 24" width="13" height="13"><line x1="18" y1="6" x2="6" y2="18" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/><line x1="6" y1="6" x2="18" y2="18" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>
                      Disapproved
                    </span>
                  </label>
                </div>
                <div style="margin-bottom:10px;">
                  <span style="font-style:italic;font-size:10px;">Reason:</span>
                  <input type="text" id="pRecReason" class="paper-line-input" placeholder="Reason if disapproved...">
                </div>

                <div class="sig-capture-wrap" style="margin-top:8px;">
                  <div class="sig-preview-box" id="sigBox_supervisor">
                    <span class="sig-placeholder-hint">Click or Upload Signature</span>
                  </div>
                  <input type="file" id="sigFile_supervisor" accept="image/*" style="display:none;" onchange="appHandleSigUpload(event, 'supervisor')">
                  <div class="sig-tools-row no-print">
                    <button type="button" class="btn-sig-pill" onclick="$q('#sigFile_supervisor').click()">✍️ Upload Signature</button>
                    <button type="button" class="btn-sig-pill pill-stamp" onclick="appStampDigitalSignature('supervisor', 'Angelina A. Aquino')">Stamp</button>
                    <button type="button" class="btn-sig-pill pill-clear" onclick="appClearSignature('supervisor')">Clear</button>
                  </div>
                  <input type="text" id="pSupervisorName" class="paper-line-input" value="ANGELINA A. AQUINO" style="text-align:center;font-weight:600;">
                  <div class="paper-sig-title">Supervisor</div>
                </div>
              </div>

              <!-- Approved By -->
              <div class="paper-sig-box">
                <div class="paper-sig-head">APPROVED BY:</div>
                <div style="display:flex;gap:10px;margin-bottom:8px;">
                  <label class="paper-check-badge-label">
                    <input type="checkbox" id="pAppApproved" checked onchange="appOnAppCheck('approved')">
                    <span class="paper-check-badge approved">
                      <svg viewBox="0 0 24 24" width="13" height="13"><path d="M20 6L9 17l-5-5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
                      Approved
                    </span>
                  </label>
                  <label class="paper-check-badge-label">
                    <input type="checkbox" id="pAppDisapproved" onchange="appOnAppCheck('disapproved')">
                    <span class="paper-check-badge disapproved">
                      <svg viewBox="0 0 24 24" width="13" height="13"><line x1="18" y1="6" x2="6" y2="18" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/><line x1="6" y1="6" x2="18" y2="18" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>
                      Disapproved
                    </span>
                  </label>
                </div>
                <div style="margin-bottom:10px;">
                  <span style="font-style:italic;font-size:10px;">Reason:</span>
                  <input type="text" id="pAppReason" class="paper-line-input" placeholder="Reason if disapproved...">
                </div>

                <div class="sig-capture-wrap" style="margin-top:8px;">
                  <div class="sig-preview-box" id="sigBox_manager">
                    <span class="sig-placeholder-hint">Click or Upload Signature</span>
                  </div>
                  <input type="file" id="sigFile_manager" accept="image/*" style="display:none;" onchange="appHandleSigUpload(event, 'manager')">
                  <div class="sig-tools-row no-print">
                    <button type="button" class="btn-sig-pill" onclick="$q('#sigFile_manager').click()">✍️ Upload Signature</button>
                    <button type="button" class="btn-sig-pill pill-stamp" onclick="appStampDigitalSignature('manager', 'Patricia Fae C. Ramel, CPA')">Stamp</button>
                    <button type="button" class="btn-sig-pill pill-clear" onclick="appClearSignature('manager')">Clear</button>
                  </div>
                  <input type="text" id="pManagerName" class="paper-line-input" value="PATRICIA FAE C. RAMEL, CPA" style="text-align:center;font-weight:600;">
                  <div class="paper-sig-title">Manager</div>
                </div>
              </div>
            </div>

            <!-- Cancelled & Conforme / Noted -->
            <div class="paper-bottom-section">
              <label class="paper-checkbox-item" style="margin-bottom:4px;">
                <input type="checkbox" id="pCancelled">
                <span style="font-weight:700;">CANCELLED</span>
              </label>
              <div>
                <span style="font-style:italic;font-size:10px;">Reason:</span>
                <input type="text" id="pCancelledReason" class="paper-line-input" placeholder="Reason if cancelled...">
              </div>

              <div class="paper-bottom-grid">
                <div class="sig-capture-wrap">
                  <div style="font-weight:700;font-size:10px;text-align:left;margin-bottom:6px;width:100%;">CONFORME BY:</div>
                  <div class="sig-preview-box" id="sigBox_conforme">
                    <span class="sig-placeholder-hint">Click or Upload Signature</span>
                  </div>
                  <input type="file" id="sigFile_conforme" accept="image/*" style="display:none;" onchange="appHandleSigUpload(event, 'conforme')">
                  <div class="sig-tools-row no-print">
                    <button type="button" class="btn-sig-pill" onclick="$q('#sigFile_conforme').click()">✍️ Upload</button>
                    <button type="button" class="btn-sig-pill pill-stamp" onclick="appStampDigitalSignature('conforme', $q('#pEmpName')?$q('#pEmpName').value:'Employee')">Stamp</button>
                    <button type="button" class="btn-sig-pill pill-clear" onclick="appClearSignature('conforme')">Clear</button>
                  </div>
                  <input type="text" id="pConformeSig" class="paper-line-input" value="${escapeHtml(defaultEmpName)}" style="text-align:center;font-weight:600;">
                  <div class="paper-sig-title">Employee's Signature</div>
                </div>

                <div class="sig-capture-wrap">
                  <div style="font-weight:700;font-size:10px;text-align:left;margin-bottom:6px;width:100%;">NOTED BY:</div>
                  <div class="sig-preview-box" id="sigBox_noted">
                    <span class="sig-placeholder-hint">Click or Upload Signature</span>
                  </div>
                  <input type="file" id="sigFile_noted" accept="image/*" style="display:none;" onchange="appHandleSigUpload(event, 'noted')">
                  <div class="sig-tools-row no-print">
                    <button type="button" class="btn-sig-pill" onclick="$q('#sigFile_noted').click()">✍️ Upload</button>
                    <button type="button" class="btn-sig-pill pill-stamp" onclick="appStampDigitalSignature('noted', 'Chamie D.')">Stamp</button>
                    <button type="button" class="btn-sig-pill pill-clear" onclick="appClearSignature('noted')">Clear</button>
                  </div>
                  <input type="text" id="pNotedSig" class="paper-line-input" value="CHAMIE D." style="text-align:center;font-weight:600;">
                  <div class="paper-sig-title">Authorized Signatory</div>
                </div>
              </div>
            </div>
          </div>

          <!-- Bottom Action Bar -->
          <div class="paper-action-bar">
            <span style="font-size:0.78rem;color:#64748b;">Annual Policy: <strong>5 leave days/year</strong></span>
            <button type="submit" class="btn-primary" style="padding:8px 22px;">Submit Leave Application</button>
          </div>
        </form>
      </div>
    `;
  } else if (leaveActiveTab === "approval") {
    // Matching Image 7: Action buttons strictly on 1 single line with uniform equal proportions
    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h3>Leave Requests for Approval</h3>
          <div class="card-actions">
            <button class="btn-sm" onclick="renderLeaveTabBody()">Refresh</button>
          </div>
        </div>
        <div class="card-body">
          <table>
            <thead>
              <tr>
                <th>Filing Date</th>
                <th>Employee</th>
                <th>Designation</th>
                <th>Type of Leave</th>
                <th>Inclusive Dates</th>
                <th>Days</th>
                <th>Reason</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${state.leaves.map(l => {
                return `
                  <tr>
                    <td>${fmtDate(l.createdAt)}</td>
                    <td><strong>${escapeHtml(l.employeeName)}</strong></td>
                    <td>${escapeHtml(l.designation || "Admin Staff")}</td>
                    <td><span class="badge badge-info" style="text-transform:none;">${escapeHtml(l.type)}</span></td>
                    <td>${escapeHtml(l.datesFormatted || (fmtDate(l.from) + (l.to && l.to !== l.from ? ' — ' + fmtDate(l.to) : '')))}</td>
                    <td><strong>${l.days}</strong> day(s)</td>
                    <td>${escapeHtml(l.reason)}</td>
                    <td>
                      <span class="badge ${l.status === 'approved' ? 'badge-success' : l.status === 'pending' ? 'badge-warning' : 'badge-error'}">
                        ${escapeHtml(l.status.toUpperCase())}
                      </span>
                      ${l.disapprovalReason ? `<div style="font-size:0.7rem;color:var(--error);margin-top:2px;">Reason: ${escapeHtml(l.disapprovalReason)}</div>` : ''}
                    </td>
                    <td class="approval-actions-cell">
                      <div class="approval-actions-row">
                        <button class="btn-appr-action btn-appr-approve" onclick="appLeaveAction('${l.id}','approved')" title="Approve Application">
                          <svg viewBox="0 0 24 24" width="12" height="12"><path d="M20 6L9 17l-5-5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
                          <span>Approve</span>
                        </button>
                        <button class="btn-appr-action btn-appr-reject" onclick="appDisapproveLeaveModal('${l.id}')" title="Reject Application">
                          <svg viewBox="0 0 24 24" width="12" height="12"><line x1="18" y1="6" x2="6" y2="18" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/><line x1="6" y1="6" x2="18" y2="18" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>
                          <span>Reject</span>
                        </button>
                        <button class="btn-appr-action btn-appr-view" onclick="appLoadLeaveToForm('${l.id}')" title="Open in Official Form">
                          <svg viewBox="0 0 24 24" width="12" height="12"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
                          <span>View/Edit</span>
                        </button>
                        <button class="btn-appr-action btn-appr-print" onclick="appPrintOfficialLeaveForm('${l.id}')" title="Print ACTI Form">
                          <svg viewBox="0 0 24 24" width="12" height="12"><polyline points="6 9 6 2 18 2 18 9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2" fill="none" stroke="currentColor" stroke-width="2"/><rect x="6" y="14" width="12" height="8" fill="none" stroke="currentColor" stroke-width="2"/></svg>
                          <span>Print</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join("") || `<tr><td colspan="9" style="text-align:center;color:var(--ink-dim);padding:20px;">No leave requests</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
  } else if (leaveActiveTab === "staff") {
    const pendingAdj = (state.balanceAdjustments || []).filter(a => a.status === "pending");
    const roster = staffRoster();
    const canManage = isAdmin();           // may enroll a new staff member
    const canEditStaff = isSuperAdmin();   // only a Super Admin edits or deletes a staff row

    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h3>Staff List &amp; Total Leave per Employee (${LEAVE_DAYS_PER_YEAR} days / year)</h3>
          <div class="card-actions">
            ${isSuperAdmin() ? `<span class="badge badge-success" style="font-size:0.7rem;">Super Admin Edit Control Active</span>` : (isSupervisor() ? `<span class="badge badge-info" style="font-size:0.7rem;">Supervisor (Requires Manager Approval)</span>` : '')}
            ${canManage ? `<button class="btn-sm teal" onclick="appOpenStaffModal()">+ Enroll Staff</button>` : ''}
          </div>
        </div>
        <div class="card-body">
          <p class="hint" style="margin-bottom:10px;">Every staff member is entitled to ${LEAVE_DAYS_PER_YEAR} leave days per year. The remaining balance starts at 0: the Super Admin gives it with <strong>Balance</strong>, a Supervisor proposes it and the Manager approves. Only a Super Admin can <strong>edit</strong> or <strong>delete</strong> a staff member.</p>
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Designation</th>
                <th>Contact</th>
                <th>Status</th>
                <th>Joined ACTI / Start of Contract</th>
                <th>Annual Entitlement</th>
                <th>Remaining Balance</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${roster.map(emp => {
                const balanceBtn = isSuperAdmin()
                  ? `<button class="btn-sm" onclick="appAdjustLeaveBalanceSuperAdmin('${emp.id}')" title="Adjust the remaining leave balance" style="padding:3px 6px;font-size:0.72rem;">Balance</button>`
                  : (isSupervisor() ? `<button class="btn-sm" onclick="appProposeLeaveBalanceSupervisor('${emp.id}')" title="Propose a leave balance (needs manager approval)" style="padding:3px 6px;font-size:0.72rem;">Propose</button>` : '');
                return `
                  <tr>
                    <td><strong>${escapeHtml(emp.name)}</strong></td>
                    <td>${escapeHtml(emp.email)}</td>
                    <td><span class="badge badge-info" style="text-transform:none;">${escapeHtml(emp.designation || emp.type)}</span></td>
                    <td>${escapeHtml(emp.contactNumber || '—')}</td>
                    <td><span class="badge ${staffStatusClass(emp.status)}">${escapeHtml(emp.status || '—')}</span></td>
                    <td>${escapeHtml(fmtDay(emp.joinDate) || '—')}</td>
                    <td><strong>${LEAVE_DAYS_PER_YEAR} days</strong> / year</td>
                    <td><strong style="color:var(--teal-dark);">${leaveBalanceOf(emp)}</strong> / ${LEAVE_DAYS_PER_YEAR} days</td>
                    <td>
                      <div style="display:flex;align-items:center;gap:6px;">
                        ${balanceBtn}
                        ${canEditStaff ? `
                          <button class="btn-sm" onclick="appEditStaff('${emp.id}')" style="padding:3px 6px;font-size:0.72rem;">Edit</button>
                          <button class="btn-sm" onclick="appDeleteStaff('${emp.id}')" style="padding:3px 6px;font-size:0.72rem;color:var(--error);">Delete</button>
                        ` : `<span style="font-size:0.75rem;color:var(--ink-dim);">View only</span>`}
                      </div>
                    </td>
                  </tr>
                `;
              }).join("") || `<tr><td colspan="9" style="text-align:center;color:var(--ink-dim);padding:20px;">No staff enrolled yet.${canManage ? " Use <strong>+ Enroll Staff</strong> to add one." : ""}</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>

      <!-- Pending Supervisor Adjustments Queue (Needs Manager Approval) -->
      ${pendingAdj.length > 0 ? `
        <div class="card" style="margin-top:16px;border:1.5px solid #fde68a;">
          <div class="card-header" style="background:#fefce8;">
            <h3 style="color:#92400e;">Pending Leave Balance Adjustments (Requires Manager Approval)</h3>
            <span class="badge badge-warning">${pendingAdj.length} Pending</span>
          </div>
          <div class="card-body">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Employee</th>
                  <th>Current Balance</th>
                  <th>Proposed Balance</th>
                  <th>Reason</th>
                  <th>Proposed By</th>
                  <th>Manager Action</th>
                </tr>
              </thead>
              <tbody>
                ${pendingAdj.map(a => `
                  <tr>
                    <td>${fmtDate(a.createdAt)}</td>
                    <td><strong>${escapeHtml(a.employeeName)}</strong></td>
                    <td>${a.currentBalance} days</td>
                    <td><strong style="color:#086375;">${a.requestedBalance} days</strong></td>
                    <td>${escapeHtml(a.reason || 'Not specified')}</td>
                    <td>${escapeHtml(a.requestedBy)}</td>
                    <td style="display:flex;gap:6px;">
                      ${isManager() || isSuperAdmin() ? `
                        <button class="btn-sm teal" style="padding:3px 8px;font-size:0.72rem;" onclick="appApproveBalanceAdjustment('${a.id}')">Approve Adjustment</button>
                        <button class="btn-sm" style="padding:3px 8px;font-size:0.72rem;color:var(--error);" onclick="appRejectBalanceAdjustment('${a.id}')">Disapprove</button>
                      ` : `<span class="badge badge-warning" style="font-size:0.68rem;">Awaiting Manager</span>`}
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      ` : ''}
    `;
  } else if (leaveActiveTab === "my") {
    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h3>My Leave Applications History</h3>
          <div class="card-actions">
            <button class="btn-sm teal" onclick="appSwitchLeaveTab('file')">+ File New Leave</button>
          </div>
        </div>
        <div class="card-body">
          <table>
            <thead>
              <tr>
                <th>Filing Date</th>
                <th>Leave Type</th>
                <th>Inclusive Dates</th>
                <th>Days</th>
                <th>Reason</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${myLeaves.map(l => `
                <tr>
                  <td>${fmtDate(l.createdAt)}</td>
                  <td><span class="badge badge-info" style="text-transform:none;">${escapeHtml(l.type)}</span></td>
                  <td>${escapeHtml(l.datesFormatted || (fmtDate(l.from) + (l.to && l.to !== l.from ? ' — ' + fmtDate(l.to) : '')))}</td>
                  <td>${l.days} day(s)</td>
                  <td>${escapeHtml(l.reason)}</td>
                  <td>
                    <span class="badge ${l.status === 'approved' ? 'badge-success' : l.status === 'pending' ? 'badge-warning' : 'badge-error'}">
                      ${escapeHtml(l.status.toUpperCase())}
                    </span>
                    ${l.disapprovalReason ? `<div style="font-size:0.7rem;color:var(--error);margin-top:2px;">Reason: ${escapeHtml(l.disapprovalReason)}</div>` : ''}
                  </td>
                  <td style="display:flex;gap:4px;">
                    <button class="btn-sm" style="padding:3px 6px;font-size:0.72rem;" onclick="appLoadLeaveToForm('${l.id}')">View Form</button>
                    <button class="btn-sm" style="padding:3px 6px;font-size:0.72rem;" onclick="appPrintOfficialLeaveForm('${l.id}')">Print</button>
                  </td>
                </tr>
              `).join("") || `<tr><td colspan="7" style="text-align:center;color:var(--ink-dim);padding:20px;">You have not filed any leave applications yet.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }
}

function appOnPaperEmpSelect(empId) {
  const emp = state.employees.find(e => e.id === empId);
  if (!emp) return;
  if ($q("#pEmpName")) $q("#pEmpName").value = emp.name;
  if ($q("#pDesignation")) $q("#pDesignation").value = emp.designation || emp.type || "Staff";
  if ($q("#pContact") && emp.contactNumber) $q("#pContact").value = emp.contactNumber;
  if ($q("#pSigEmpName")) $q("#pSigEmpName").value = emp.name;
  if ($q("#pConformeSig")) $q("#pConformeSig").value = emp.name;
}

/* "Fill / Load Staff" on the leave form: the same staff list as the roster.
   The built-in admin accounts are not staff, so they are not offered here. */
function paperStaffPickerHtml() {
  const myEmp = currentUser ? employeeByEmail(currentUser.email) : null;
  const defaultEmpName = myEmp ? myEmp.name : (currentUser ? currentUser.name : "");
  const roster = staffRoster();
  if (!roster.length) {
    return `
      <span style="font-size:0.78rem;color:var(--ink-dim);">No staff enrolled yet.</span>
      ${isAdmin() ? `<button type="button" class="btn-sm teal" onclick="appOpenStaffModal()">+ Enroll Staff</button>` : ""}
    `;
  }
  const hasDefault = roster.some(e => e.name === defaultEmpName);
  return `
    <span style="font-size:0.78rem;font-weight:600;color:var(--ink);">Fill / Load Staff:</span>
    <select id="paperEmpQuickSelect" onchange="appOnPaperEmpSelect(this.value)" style="padding:4px 8px;font-size:0.78rem;border-radius:6px;border:1px solid #cbd5e1;">
      ${hasDefault ? "" : `<option value="" selected disabled>— Select staff —</option>`}
      ${roster.map(e => `<option value="${e.id}" ${e.name === defaultEmpName ? 'selected' : ''}>${escapeHtml(e.name)} (${escapeHtml(e.designation || e.type)})</option>`).join("")}
    </select>
  `;
}

function refreshPaperStaffPicker() {
  const box = $q("#paperStaffPicker");
  if (box) box.innerHTML = paperStaffPickerHtml();
}

function appPaperToggleType(val) {
  if (val === "Vacation Leave") {
    if ($q("#pTypeVacation") && $q("#pTypeVacation").checked) {
      if ($q("#pTypeSick")) $q("#pTypeSick").checked = false;
      if ($q("#pTypeOther")) $q("#pTypeOther").value = "";
    }
  } else if (val === "Sick Leave") {
    if ($q("#pTypeSick") && $q("#pTypeSick").checked) {
      if ($q("#pTypeVacation")) $q("#pTypeVacation").checked = false;
      if ($q("#pTypeOther")) $q("#pTypeOther").value = "";
    }
  }
}

function appResetPaperLeaveForm() {
  const form = $q("#actiPaperLeaveForm");
  if (form) form.reset();
}

function appSubmitPaperLeave() {
  const filingDate = ($q("#pDateFiling") ? $q("#pDateFiling").value.trim() : "") || new Date().toISOString().split("T")[0];
  const empName = ($q("#pEmpName") ? $q("#pEmpName").value.trim() : "") || "Employee";
  const designation = ($q("#pDesignation") ? $q("#pDesignation").value.trim() : "") || "Admin Staff";
  const contact = ($q("#pContact") ? $q("#pContact").value.trim() : "") || "N/A";

  let leaveType = "Academic Leave";
  if ($q("#pTypeVacation") && $q("#pTypeVacation").checked) leaveType = "Vacation Leave";
  else if ($q("#pTypeSick") && $q("#pTypeSick").checked) leaveType = "Sick Leave";
  else if ($q("#pTypeOther") && $q("#pTypeOther").value.trim()) leaveType = "Others: " + $q("#pTypeOther").value.trim();

  const reason = ($q("#pReason") ? $q("#pReason").value.trim() : "") || "Leave of absence";
  const dates = ($q("#pDates") ? $q("#pDates").value.trim() : "") || "Inclusive Dates";
  const daysText = ($q("#pDays") ? $q("#pDays").value.trim() : "") || "1 day";
  const daysNum = parseFloat(daysText) || 1;

  const recApproved = $q("#pRecApproved") ? $q("#pRecApproved").checked : true;
  const recReason = $q("#pRecReason") ? $q("#pRecReason").value.trim() : "";
  const supervisorName = ($q("#pSupervisorName") ? $q("#pSupervisorName").value.trim() : "") || "ANGELINA A. AQUINO";

  const appApproved = $q("#pAppApproved") ? $q("#pAppApproved").checked : true;
  const appReason = $q("#pAppReason") ? $q("#pAppReason").value.trim() : "";
  const managerName = ($q("#pManagerName") ? $q("#pManagerName").value.trim() : "") || "PATRICIA FAE C. RAMEL, CPA";

  const isCancelled = $q("#pCancelled") ? $q("#pCancelled").checked : false;
  const cancelledReason = $q("#pCancelledReason") ? $q("#pCancelledReason").value.trim() : "";

  const empNameKey = empName.toLowerCase();
  const emp = state.employees.find(e => !isBuiltInAdmin(e) && e.name.toLowerCase() === empNameKey)
    || state.employees.find(e => e.name.toLowerCase() === empNameKey)
    || (currentUser ? employeeByEmail(currentUser.email) : state.employees[0]);

  let status = "pending";
  if (isCancelled) status = "cancelled";
  else if (appApproved && recApproved) status = "approved";
  else if (!appApproved || !recApproved) status = "disapproved";

  const newLeave = {
    id: "l" + Date.now(),
    employeeName: empName,
    employeeEmail: emp ? emp.email : (currentUser ? currentUser.email : "user@office.local"),
    designation,
    contactNumber: contact,
    type: leaveType,
    from: dates,
    to: dates,
    datesFormatted: dates,
    days: daysNum,
    reason,
    status,
    disapprovalReason: appReason || recReason || cancelledReason || "",
    recommendedBy: supervisorName,
    approvedBy: managerName,
    signatures: { ...paperFormSignatures },
    createdAt: filingDate.includes("-") ? filingDate : nowIso()
  };

  state.leaves.unshift(newLeave);
  if (status === "approved" && emp) {
    emp.leaveBalance = Math.max(0, leaveBalanceOf(emp) - daysNum);
  }
  audit("leave_filed_paper", `${leaveType} (${daysNum} days)`, `Filed for ${empName}`);
  notif(currentUser ? currentUser.id : "all", `Official Leave Application filed: ${empName} (${leaveType})`, "leave");
  persist();

  alert(`Official Leave Application filed successfully for ${empName} (${daysNum} day(s))!`);
  leaveActiveTab = "approval";
  renderLeave($q("#appContent"));
}

function appLoadLeaveToForm(id) {
  const l = state.leaves.find(x => x.id === id);
  if (!l) return;
  leaveActiveTab = "file";
  renderLeave($q("#appContent"));

  setTimeout(() => {
    if ($q("#pEmpName")) $q("#pEmpName").value = l.employeeName || "";
    if ($q("#pDesignation")) $q("#pDesignation").value = l.designation || "";
    if ($q("#pContact")) $q("#pContact").value = l.contactNumber || "";
    if ($q("#pDates")) $q("#pDates").value = l.datesFormatted || (l.from + (l.to && l.to !== l.from ? " — " + l.to : ""));
    if ($q("#pDays")) $q("#pDays").value = l.days + " day(s)";
    if ($q("#pReason")) $q("#pReason").value = l.reason || "";
    if ($q("#pSigEmpName")) $q("#pSigEmpName").value = l.employeeName || "";
    if ($q("#pConformeSig")) $q("#pConformeSig").value = l.employeeName || "";
    if ($q("#pSupervisorName")) $q("#pSupervisorName").value = l.recommendedBy || "ANGELINA A. AQUINO";
    if ($q("#pManagerName")) $q("#pManagerName").value = l.approvedBy || "PATRICIA FAE C. RAMEL, CPA";

    if (l.signatures) {
      Object.assign(paperFormSignatures, l.signatures);
      if (l.signatures.emp) appRenderSignatureInBox("emp", l.signatures.emp);
      if (l.signatures.supervisor) appRenderSignatureInBox("supervisor", l.signatures.supervisor);
      if (l.signatures.manager) appRenderSignatureInBox("manager", l.signatures.manager);
      if (l.signatures.conforme) appRenderSignatureInBox("conforme", l.signatures.conforme);
      if (l.signatures.noted) appRenderSignatureInBox("noted", l.signatures.noted);
    }

    const isVacation = (l.type || "").toLowerCase().includes("vacation");
    const isSick = (l.type || "").toLowerCase().includes("sick");
    if ($q("#pTypeVacation")) $q("#pTypeVacation").checked = isVacation;
    if ($q("#pTypeSick")) $q("#pTypeSick").checked = isSick;
    if ($q("#pTypeOther")) {
      $q("#pTypeOther").value = (!isVacation && !isSick) ? l.type.replace(/^Others:\s*/i, "") : "";
    }

    if (l.status === "approved") {
      if ($q("#pRecApproved")) $q("#pRecApproved").checked = true;
      if ($q("#pAppApproved")) $q("#pAppApproved").checked = true;
      if ($q("#pRecDisapproved")) $q("#pRecDisapproved").checked = false;
      if ($q("#pAppDisapproved")) $q("#pAppDisapproved").checked = false;
    } else if (l.status === "disapproved") {
      if ($q("#pRecDisapproved")) $q("#pRecDisapproved").checked = true;
      if ($q("#pAppDisapproved")) $q("#pAppDisapproved").checked = true;
      if ($q("#pRecApproved")) $q("#pRecApproved").checked = false;
      if ($q("#pAppApproved")) $q("#pAppApproved").checked = false;
      if ($q("#pAppReason")) $q("#pAppReason").value = l.disapprovalReason || "";
    }
  }, 50);
}

function appLeaveAction(id, status) {
  const l = state.leaves.find(x => x.id === id);
  if (!l) return;
  const oldStatus = l.status;
  l.status = status;
  l.approvedBy = currentUser ? (currentUser.name || currentUser.email) : "CHAMIE D.";
  const emp = findEmployeeForLeave(l);

  if (status === "approved" && oldStatus !== "approved") {
    if (emp) emp.leaveBalance = Math.max(0, leaveBalanceOf(emp) - Number(l.days || 1));
  } else if (status !== "approved" && oldStatus === "approved") {
    if (emp) emp.leaveBalance = Math.min(LEAVE_DAYS_PER_YEAR, leaveBalanceOf(emp) + Number(l.days || 1));
  }

  audit("leave_" + status, l.id, `${l.type} for ${l.employeeName}`);
  persist();
  renderLeaveTabBody();
  notif(currentUser ? currentUser.id : "all", `Leave for ${l.employeeName} was ${status}.`, "leave");
}

function appDisapproveLeaveModal(id) {
  const l = state.leaves.find(x => x.id === id);
  if (!l) return;
  const reason = prompt(`Enter reason for disapproving ${l.employeeName}'s leave application:`, "Schedule conflict / Peak training week");
  if (reason === null) return;
  l.status = "disapproved";
  l.disapprovalReason = reason || "Not specified";
  l.approvedBy = currentUser ? (currentUser.name || currentUser.email) : "CHAMIE D.";
  const emp = findEmployeeForLeave(l);
  if (emp && l.status !== "approved") {
    emp.leaveBalance = Math.min(LEAVE_DAYS_PER_YEAR, leaveBalanceOf(emp));
  }
  audit("leave_disapproved", l.id, `Disapproved: ${reason}`);
  persist();
  renderLeaveTabBody();
  notif(currentUser ? currentUser.id : "all", `Leave for ${l.employeeName} was disapproved.`, "leave");
}

function appAdjustLeaveBalanceSuperAdmin(empId) {
  if (!isSuperAdmin()) { alert("Only a Super Admin can adjust the leave balance."); return; }
  const emp = state.employees.find(e => e.id === empId);
  if (!emp) return;
  const newBal = prompt(`[Super Admin Control]\nAdjust remaining leave balance for ${emp.name} (Policy: 5 days/year, currently ${leaveBalanceOf(emp)} days):`, leaveBalanceOf(emp));
  if (newBal === null) return;
  const num = Number(newBal);
  if (isNaN(num) || num < 0) { alert("Enter a valid number"); return; }
  emp.leaveBalance = num;
  audit("leave_balance_adjusted_superadmin", emp.email, `Super admin set leave balance to ${num} days`);
  persist();
  renderLeaveTabBody();
  alert(`Leave balance for ${emp.name} updated to ${num} days.`);
}

function appProposeLeaveBalanceSupervisor(empId) {
  const emp = state.employees.find(e => e.id === empId);
  if (!emp) return;
  const newBal = prompt(`[Supervisor Adjustment Proposal]\nEnter proposed leave balance for ${emp.name} (currently ${leaveBalanceOf(emp)} days):`, leaveBalanceOf(emp));
  if (newBal === null) return;
  const num = Number(newBal);
  if (isNaN(num) || num < 0) { alert("Enter a valid number"); return; }
  const reason = prompt("Enter reason for supervisor adjustment proposal (Requires Manager Approval):", "Tenure policy credit / Special leave grant");
  if (reason === null) return;

  const adj = {
    id: "adj_" + Date.now(),
    employeeId: emp.id,
    employeeName: emp.name,
    currentBalance: leaveBalanceOf(emp),
    requestedBalance: num,
    reason: reason || "Supervisor proposed adjustment",
    requestedBy: currentUser ? (currentUser.name || currentUser.email) : "Supervisor",
    status: "pending",
    createdAt: nowIso()
  };

  if (!state.balanceAdjustments) state.balanceAdjustments = [];
  state.balanceAdjustments.unshift(adj);
  audit("leave_balance_proposal", emp.email, `Supervisor proposed ${num} days (Reason: ${reason})`);
  notif(currentUser ? currentUser.id : "all", `Supervisor proposed leave balance adjustment for ${emp.name} (${num} days). Manager approval required.`, "leave");
  persist();
  renderLeaveTabBody();
  alert(`Leave balance adjustment proposal for ${emp.name} submitted successfully. It will take effect once approved by the Manager.`);
}

function appApproveBalanceAdjustment(adjId) {
  const adj = (state.balanceAdjustments || []).find(a => a.id === adjId);
  if (!adj) return;
  const emp = state.employees.find(e => e.id === adj.employeeId);
  if (emp) {
    emp.leaveBalance = adj.requestedBalance;
  }
  adj.status = "approved";
  adj.approvedBy = currentUser ? (currentUser.name || currentUser.email) : "Manager";
  adj.approvedAt = nowIso();
  audit("balance_adjustment_approved", adj.employeeName, `Manager approved leave balance ${adj.requestedBalance} days`);
  notif(currentUser ? currentUser.id : "all", `Manager approved leave balance adjustment for ${adj.employeeName}: ${adj.requestedBalance} days`, "leave");
  persist();
  renderLeaveTabBody();
  alert(`Balance adjustment for ${adj.employeeName} approved and applied!`);
}

function appRejectBalanceAdjustment(adjId) {
  const adj = (state.balanceAdjustments || []).find(a => a.id === adjId);
  if (!adj) return;
  const reason = prompt("Enter reason for rejecting adjustment proposal:", "Not aligned with 5-day annual entitlement policy");
  if (reason === null) return;
  adj.status = "rejected";
  adj.rejectionReason = reason;
  audit("balance_adjustment_rejected", adj.employeeName, `Manager rejected: ${reason}`);
  persist();
  renderLeaveTabBody();
  alert("Adjustment proposal rejected.");
}

function appPrintLeave() {
  const win = window.open("", "_blank");
  if (!win) { alert("Please allow popups to print."); return; }

  const now = new Date();
  const dateFormatted = now.toLocaleDateString("en-US", { month: "2-digit", day: "2-digit", year: "2-digit" });
  const timeFormatted = now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
  const timestampStr = `${dateFormatted}, ${timeFormatted}`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title></title>
<style>
  @page {
    size: auto;
    margin: 20mm;
  }
  * { box-sizing: border-box; }
  body { font-family: 'Poppins', Arial, sans-serif; font-size: 11px; padding: 20px; margin: 0 auto; max-width: 820px; color: #1e293b; background: #fff; }
  .header { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #0e90a2; padding-bottom: 12px; margin-bottom: 16px; }
  .header h1 { margin: 0; font-size: 13px; color: #0e90a2; font-weight: 600; }
  .header p { margin: 2px 0 0; font-size: 10px; color: #64748b; }
  table { width: 100%; border-collapse: collapse; margin-top: 14px; }
  th, td { padding: 8px 10px; border: 1px solid #cbd5e1; font-size: 10px; text-align: left; }
  th { background: #f8fafc; font-weight: 500; color: #475569; }
  .print-page-footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-top: 14px;
    padding-top: 6px;
    font-size: 9.5px;
    color: #64748b;
    border-top: 1px solid #e2e8f0;
  }
  @media print { body { padding: 0; margin: 0; max-width: 100%; } }
</style>
</head>
<body>
  <div class="header">
    <div>
      <h1>ACCOUNTING CERTIFICATION AND TRAINING INSTITUTE, INC.</h1>
      <p>2nd Floor Vicente Manlapaz Bldg., District 1, Cauayan City, Isabela</p>
    </div>
    <div>
      <h2 style="margin:0;font-size:13px;color:#0e90a2;font-weight:600;">LEAVE REGISTER SUMMARY</h2>
      <p style="margin:2px 0 0;font-size:10px;">Official Office Records</p>
    </div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Date Filed</th>
        <th>Employee Name</th>
        <th>Designation</th>
        <th>Leave Type</th>
        <th>Inclusive Dates</th>
        <th>Days</th>
        <th>Reason</th>
        <th>Status</th>
      </tr>
    </thead>
    <tbody>
      ${state.leaves.map(l => `
        <tr>
          <td>${fmtDate(l.createdAt)}</td>
          <td><strong>${escapeHtml(l.employeeName)}</strong></td>
          <td>${escapeHtml(l.designation || 'Staff')}</td>
          <td>${escapeHtml(l.type)}</td>
          <td>${escapeHtml(l.datesFormatted || (fmtDate(l.from) + ' — ' + fmtDate(l.to)))}</td>
          <td>${l.days}</td>
          <td>${escapeHtml(l.reason)}</td>
          <td>${escapeHtml(l.status.toUpperCase())}</td>
        </tr>
      `).join('')}
    </tbody>
  </table>
  <div class="print-page-footer">
    <div>Leave Register Summary — ACTI Control Center</div>
    <div>${timestampStr}</div>
  </div>
  <script>
    document.title = "";
    window.print();
  </script>
</body>
</html>`;
  win.document.write(html);
  win.document.close();
}

function appPrintOfficialLeaveForm(id) {
  const l = (id ? state.leaves.find(x => x.id === id) : null) || state.leaves[0] || {
    employeeName: ($q("#pEmpName") ? $q("#pEmpName").value : "Edlene G. Lobendino"),
    designation: ($q("#pDesignation") ? $q("#pDesignation").value : "Admin Staff"),
    contactNumber: ($q("#pContact") ? $q("#pContact").value : "9693195520"),
    type: ($q("#pTypeOther") && $q("#pTypeOther").value ? $q("#pTypeOther").value : "Academic Leave"),
    datesFormatted: ($q("#pDates") ? $q("#pDates").value : "November 11, 2026"),
    days: ($q("#pDays") ? $q("#pDays").value : "1 day"),
    reason: ($q("#pReason") ? $q("#pReason").value : "Final Examination in Legal and Judicial Ethics"),
    status: "approved",
    recommendedBy: ($q("#pSupervisorName") ? $q("#pSupervisorName").value : "ANGELINA A. AQUINO"),
    approvedBy: ($q("#pManagerName") ? $q("#pManagerName").value : "PATRICIA FAE C. RAMEL, CPA"),
    createdAt: ($q("#pDateFiling") ? $q("#pDateFiling").value : "11/10/2026")
  };

  const win = window.open("", "_blank");
  if (!win) { alert("Please allow popups to print."); return; }

  const now = new Date();
  const dateFormatted = now.toLocaleDateString("en-US", { month: "2-digit", day: "2-digit", year: "2-digit" });
  const timeFormatted = now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
  const timestampStr = `${dateFormatted}, ${timeFormatted}`;

  const isVacation = (l.type || "").toLowerCase().includes("vacation");
  const isSick = (l.type || "").toLowerCase().includes("sick");
  const isAcademic = (l.type || "").toLowerCase().includes("academic");
  const isOther = !isVacation && !isSick;

  const sigEmp = (l.signatures && l.signatures.emp) || paperFormSignatures.emp;
  const sigSupervisor = (l.signatures && l.signatures.supervisor) || paperFormSignatures.supervisor;
  const sigManager = (l.signatures && l.signatures.manager) || paperFormSignatures.manager;
  const sigConforme = (l.signatures && l.signatures.conforme) || paperFormSignatures.conforme;
  const sigNoted = (l.signatures && l.signatures.noted) || paperFormSignatures.noted;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title></title>
<style>
  @page {
    size: auto;
    margin: 20mm;
  }
  * { box-sizing: border-box; }
  body {
    font-family: Arial, Helvetica, sans-serif;
    font-size: 11px;
    color: #0f172a;
    padding: 20px;
    margin: 0 auto;
    max-width: 800px;
    background: #fff;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .sheet { border: 2px solid #1e293b; background: #fff; width: 100%; box-sizing: border-box; }
  .header { text-align: center; padding: 12px 14px 8px; }
  .logo { width: 56px; height: 56px; margin: 0 auto 4px; display: block; border-radius: 50%; object-fit: contain; }
  .company { color: #0e90a2; font-size: 13px; font-weight: bold; letter-spacing: 0.4px; text-transform: uppercase; }
  .sub { color: #475569; font-size: 10px; font-style: italic; margin-top: 2px; }
  .title-bar { border-top: 2px solid #1e293b; border-bottom: 2px solid #1e293b; text-align: center; font-weight: bold; font-size: 12px; padding: 5px; letter-spacing: 1px; }
  .meta-row { display: grid; grid-template-columns: 1.1fr 1.3fr 1.2fr 1.2fr; border-bottom: 2px solid #1e293b; padding: 6px 10px; gap: 8px; font-size: 10px; font-weight: bold; }
  .details-banner { border-bottom: 2px solid #1e293b; text-align: center; font-weight: bold; font-size: 11px; padding: 4px; }
  .details-grid { display: grid; grid-template-columns: 1fr 1fr; min-height: 200px; }
  .col-left { padding: 12px 14px; border-right: 2px solid #1e293b; }
  .col-right { padding: 12px 14px; display: flex; flex-direction: column; justify-content: space-between; }
  .checkbox-row { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; font-size: 11px; }
  .check-box-square { width: 14px; height: 14px; border: 1.5px solid #1e293b; display: inline-flex; align-items: center; justify-content: center; font-size: 10px; font-weight: bold; }
  .underline-text { border-bottom: 1.5px solid #1e293b; padding-bottom: 2px; display: inline-block; width: 100%; min-height: 16px; }
  .sig-split { display: grid; grid-template-columns: 1fr 1fr; border-top: 2px solid #1e293b; }
  .sig-box { padding: 10px 14px; }
  .sig-box:first-child { border-right: 2px solid #1e293b; }
  .sig-name { font-weight: bold; font-size: 11px; text-align: center; border-bottom: 1.5px solid #1e293b; padding-bottom: 2px; margin-top: 8px; }
  .sig-role { font-size: 10px; font-style: italic; color: #475569; text-align: center; margin-top: 2px; }
  .bottom-box { border-top: 2px solid #1e293b; padding: 10px 14px; }
  .bottom-grid { display: grid; grid-template-columns: 1fr 1fr; margin-top: 20px; gap: 24px; }
  .print-page-footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-top: 10px;
    padding: 4px 2px 0;
    font-size: 9.5px;
    color: #64748b;
    border-top: 1px solid #cbd5e1;
  }
  @media print { body { padding: 0; margin: 0; max-width: 100%; } }
</style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <img src="assets/acti-logo.png" alt="ACTI Seal" class="logo">
      <div class="company">ACCOUNTING CERTIFICATION AND TRAINING INSTITUTE, INC.</div>
      <div class="sub">2nd Floor Vicente Manlapaz Bldg., District 1, Cauayan City, Isabela</div>
    </div>

    <div class="title-bar">APPLICATION FOR LEAVE</div>

    <div class="meta-row">
      <div>DATE OF FILING : <span class="underline-text" style="width:auto;min-width:70px;">${fmtDate(l.createdAt)}</span></div>
      <div>NAME: <span class="underline-text" style="width:auto;min-width:110px;">${escapeHtml(l.employeeName)}</span></div>
      <div>DESIGNATION: <span class="underline-text" style="width:auto;min-width:80px;">${escapeHtml(l.designation || 'Admin Staff')}</span></div>
      <div>CONTACT NUMBER: <span class="underline-text" style="width:auto;min-width:80px;">${escapeHtml(l.contactNumber || 'N/A')}</span></div>
    </div>

    <div class="details-banner">DETAILS OF APPLICATION</div>

    <div class="details-grid">
      <div class="col-left">
        <div style="font-weight:bold;margin-bottom:6px;">TYPE OF LEAVE APPLIED FOR</div>
        <div class="checkbox-row"><span class="check-box-square">${isVacation ? '✓' : ''}</span> Vacation Leave</div>
        <div class="checkbox-row"><span class="check-box-square">${isSick ? '✓' : ''}</span> Sick Leave</div>
        <div style="margin-top:6px;">
          <span style="font-style:italic;">Others:</span>
          <div class="underline-text">${isOther ? escapeHtml(l.type) : 'Academic Leave'}</div>
        </div>

        <div style="margin-top:20px;">
          <div style="font-weight:bold;margin-bottom:4px;">REASON FOR LEAVE</div>
          <div class="underline-text" style="min-height:48px;line-height:22px;">${escapeHtml(l.reason)}</div>
        </div>
      </div>

      <div class="col-right">
        <div>
          <div style="font-weight:bold;margin-bottom:4px;">INCLUSIVE DATES</div>
          <div class="underline-text">${escapeHtml(l.datesFormatted || (fmtDate(l.from) + ' to ' + fmtDate(l.to)))}</div>
          <div style="margin-top:12px;font-weight:bold;">NUMBER OF DAYS:</div>
          <div class="underline-text">${l.days} day(s)</div>
        </div>

        <div style="text-align:center;margin-top:20px;">
          ${sigEmp ? `<div style="height:38px;display:flex;align-items:flex-end;justify-content:center;margin-bottom:-6px;"><img src="${sigEmp}" style="max-height:38px;max-width:170px;object-fit:contain;"></div>` : ''}
          <div class="sig-name">${escapeHtml(l.employeeName)}</div>
          <div class="sig-role">Employee's Name and Signature</div>
        </div>
      </div>
    </div>

    <div class="sig-split">
      <div class="sig-box">
        <div style="font-weight:bold;margin-bottom:6px;">RECOMMENDED BY:</div>
        <div style="display:flex;gap:14px;margin-bottom:6px;">
          <div class="checkbox-row"><span class="check-box-square">${l.status === 'approved' ? '✓' : ''}</span> Approved</div>
          <div class="checkbox-row"><span class="check-box-square">${l.status === 'disapproved' ? '✓' : ''}</span> Disapproved</div>
        </div>
        <div>
          <span style="font-style:italic;">Reason:</span>
          <span class="underline-text">${l.status === 'disapproved' ? escapeHtml(l.disapprovalReason || '') : ''}</span>
        </div>
        ${sigSupervisor ? `<div style="height:38px;display:flex;align-items:flex-end;justify-content:center;margin-bottom:-6px;"><img src="${sigSupervisor}" style="max-height:38px;max-width:170px;object-fit:contain;"></div>` : ''}
        <div class="sig-name">${escapeHtml(l.recommendedBy || 'ANGELINA A. AQUINO')}</div>
        <div class="sig-role">Supervisor</div>
      </div>

      <div class="sig-box">
        <div style="font-weight:bold;margin-bottom:6px;">APPROVED BY:</div>
        <div style="display:flex;gap:14px;margin-bottom:6px;">
          <div class="checkbox-row"><span class="check-box-square">${l.status === 'approved' ? '✓' : ''}</span> Approved</div>
          <div class="checkbox-row"><span class="check-box-square">${l.status === 'disapproved' ? '✓' : ''}</span> Disapproved</div>
        </div>
        <div>
          <span style="font-style:italic;">Reason:</span>
          <span class="underline-text">${l.status === 'disapproved' ? escapeHtml(l.disapprovalReason || '') : ''}</span>
        </div>
        ${sigManager ? `<div style="height:38px;display:flex;align-items:flex-end;justify-content:center;margin-bottom:-6px;"><img src="${sigManager}" style="max-height:38px;max-width:170px;object-fit:contain;"></div>` : ''}
        <div class="sig-name">${escapeHtml(l.approvedBy || 'PATRICIA FAE C. RAMEL, CPA')}</div>
        <div class="sig-role">Manager</div>
      </div>
    </div>

    <div class="bottom-box">
      <div class="checkbox-row"><span class="check-box-square">${l.status === 'cancelled' ? '✓' : ''}</span> CANCELLED</div>
      <div>
        <span style="font-style:italic;">Reason:</span>
        <span class="underline-text">${l.status === 'cancelled' ? escapeHtml(l.disapprovalReason || '') : ''}</span>
      </div>

      <div class="bottom-grid">
        <div>
          <div style="font-weight:bold;margin-bottom:8px;">CONFORME BY:</div>
          ${sigConforme ? `<div style="height:38px;display:flex;align-items:flex-end;justify-content:center;margin-bottom:-6px;"><img src="${sigConforme}" style="max-height:38px;max-width:170px;object-fit:contain;"></div>` : ''}
          <div class="sig-name">${escapeHtml(l.employeeName)}</div>
          <div class="sig-role">Employee's Signature</div>
        </div>
        <div>
          <div style="font-weight:bold;margin-bottom:8px;">NOTED BY:</div>
          ${sigNoted ? `<div style="height:38px;display:flex;align-items:flex-end;justify-content:center;margin-bottom:-6px;"><img src="${sigNoted}" style="max-height:38px;max-width:170px;object-fit:contain;"></div>` : ''}
          <div class="sig-name">CHAMIE D.</div>
          <div class="sig-role">Authorized Signatory</div>
        </div>
      </div>
    </div>
  </div>
  <div class="print-page-footer">
    <div>Official Leave Application — ${escapeHtml(l.employeeName)}</div>
    <div>${timestampStr}</div>
  </div>
  <script>
    document.title = "";
    window.print();
  </script>
</body>
</html>`;
  win.document.write(html);
  win.document.close();
}

/* ==========================================================================
   MODULE: STUDENT INVOICES & REFUNDS
   Two tabs, the way the Google Sheet "REFUND AND INVOICE REQUEST" is laid out:

     INVOICE REQUESTS   the answers of the invoice request form  ->  INVOICE
     REFUND REQUESTS    the answers of the refund form           ->  REFUND

   The sheet stays the record. /api/billing reads its four tabs and writes the
   status cells and the tracking rows the staff change here.
   ========================================================================== */
let billingTab = "invoice";   // 'invoice' | 'refund'
let billingView = { invoice: "requests", refund: "requests" }; // 'requests' | 'tracking'
let billingData = null;
let billingError = "";
let billingLoading = false;
let billingRequestId = 0;
let billingBusy = false;
let billingNotice = null;     // { text, error }
let billingSearch = "";
let billingStatusFilter = "";

const BILLING_SERVICE_ACCOUNT = "control-center@automatic-vent-516723-r1.iam.gserviceaccount.com";
const BILLING_TABS = {
  invoice: { label: "INVOICE REQUESTS", icon: "🧾", requests: "invoiceRequests", tracking: "invoiceTracking", trackingLabel: "INVOICE" },
  refund: { label: "REFUND REQUESTS", icon: "↩️", requests: "refundRequests", tracking: "refundTracking", trackingLabel: "REFUND" }
};

async function renderInvoice(el) {
  el.innerHTML = `
    <div class="module-header">
      <div>
        <h2>Student Invoices &amp; Refunds</h2>
        <div class="sub">Live from the Google Sheet “REFUND AND INVOICE REQUEST”: the requests sent through the forms, and the invoice and refund tracking they are encoded into.</div>
      </div>
      <div class="card-actions">
        <button class="btn-sm teal" id="billingRefreshBtn" onclick="appRefreshBilling()">Refresh</button>
        <button class="btn-sm" onclick="appNavigateBack()">Back</button>
      </div>
    </div>
    <div class="module-tabs" id="billingTabs"></div>
    <div id="billingContent"></div>
  `;
  await loadBilling(false);
}

async function loadBilling(refresh) {
  const requestId = ++billingRequestId;
  billingLoading = true;
  billingError = "";
  paintBilling();
  const before = $q("#billingRefreshBtn");
  if (before) before.disabled = true;
  let signedOut = false;
  try {
    const res = await api.billing(refresh);
    if (requestId !== billingRequestId) return; // a newer request took over
    billingData = res.data;
  } catch (e) {
    if (requestId !== billingRequestId) return;
    billingError = (e && e.message) || "Could not load the invoices and refunds.";
    signedOut = /Not signed in/i.test(billingError); // the session ended while the page was open
  }
  billingLoading = false;
  const after = $q("#billingRefreshBtn");
  if (after) after.disabled = false;
  paintBilling();
  if (signedOut) goSignIn();
}

function appRefreshBilling() { loadBilling(true); }

/* ---------- small pieces ---------- */

function billingText(value) {
  const v = String(value === null || value === undefined ? "" : value).trim();
  return v ? escapeHtml(v) : `<span class="billing-none">—</span>`;
}

function billingMoney(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return "—";
  const cents = Math.abs(v - Math.round(v)) > 0.001;
  return (v < 0 ? "-₱" : "₱") + Math.abs(v).toLocaleString("en-PH", { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: 2 });
}

/* A number when the cell holds one number, otherwise the text as it is (two
   amounts in one cell stay on two lines). */
function billingAmount(text, number) {
  if (number !== null && number !== undefined && Number.isFinite(number)) return escapeHtml(billingMoney(number));
  const raw = String(text === null || text === undefined ? "" : text).trim();
  return raw ? `<span class="billing-multiline">${escapeHtml(raw)}</span>` : `<span class="billing-none">—</span>`;
}

function billingLinks(list) {
  const safe = (list || []).filter(u => /^https?:\/\//i.test(String(u || "")));
  if (!safe.length) return `<span class="billing-none">—</span>`;
  return safe.map((u, i) =>
    `<a href="${escapeAttr(u)}" target="_blank" rel="noopener noreferrer">Open${safe.length > 1 ? " " + (i + 1) : ""}</a>`
  ).join("<br>");
}

function billingStatusClass(status) {
  const s = String(status || "").trim().toUpperCase();
  if (["DONE", "SHIPPED W/ CERT AND ID", "RESOLVED", "SHIPPED", "REFUNDED"].includes(s)) return "is-done";
  if (["FOR SHIPPING", "SENT VIA FB", "TO SEND"].includes(s)) return "is-moving";
  if (["PROCESSING", "TO PROCESS", "TO ENDORSE", "FOR APPROVAL", "ENDORSED TO SUP.", "FOR REFUND"].includes(s)) return "is-waiting";
  return "is-new";
}

function billingStatusBadge(status) {
  const s = String(status || "").trim();
  return `<span class="badge billing-status ${billingStatusClass(s)}">${s ? escapeHtml(s) : "No status"}</span>`;
}

function billingStatusOptions(statuses, current) {
  const now = String(current || "").trim().toUpperCase();
  const known = statuses.some(s => s.toUpperCase() === now);
  return (known ? "" : `<option value="" selected>${now ? escapeHtml(current) : "— No status —"}</option>`) +
    statuses.map(s => `<option value="${escapeAttr(s)}"${s.toUpperCase() === now ? " selected" : ""}>${escapeHtml(s)}</option>`).join("");
}

function billingStatusesFor(tab, view, d) {
  if (view === "tracking") return tab === "invoice" ? d.options.invoiceStatus : d.options.refundStatus;
  return tab === "invoice" ? d.options.invoiceRequestStatus : d.options.refundStatus;
}

function billingSheetRowUrl(tabKey, row) {
  const d = billingData;
  const tab = d && d.tabs[tabKey];
  if (!tab || tab.gid === undefined || tab.gid === null) return "";
  return `${d.sheetUrl}#gid=${tab.gid}&range=A${row}`;
}

function billingWhen(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso);
  return d.toLocaleString("en-PH", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

/* ---------- the page ---------- */

function paintBilling() {
  const tabs = $q("#billingTabs");
  const content = $q("#billingContent");
  if (!content) return; // the user moved to another module

  const d = billingData;
  if (tabs) {
    tabs.innerHTML = Object.keys(BILLING_TABS).map(key => {
      const t = BILLING_TABS[key];
      const count = d ? d.tabs[t.requests].rows.length : 0;
      return `<button class="tab-btn ${billingTab === key ? "active" : ""}" onclick="appSwitchBillingTab('${key}')"><span>${t.icon} ${t.label} (${count})</span></button>`;
    }).join("");
  }

  if (billingLoading) {
    content.innerHTML = `<div class="empty-state"><p>Loading the Google Sheet…</p></div>`;
    return;
  }
  if (billingError) {
    content.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">⚠️</div>
        <h3>Could not load the invoices and refunds</h3>
        <p>${escapeHtml(billingError)}</p>
        <ol class="concerns-steps" style="text-align:left;max-width:600px;margin:12px auto;">
          <li>Open the Google Sheet <strong>REFUND AND INVOICE REQUEST</strong> and press <strong>Share</strong>.</li>
          <li>Add <strong>${escapeHtml(BILLING_SERVICE_ACCOUNT)}</strong> as <strong>Editor</strong>.</li>
          <li>Press <strong>Refresh</strong>.</li>
        </ol>
        <button class="btn-sm teal" style="margin-top:14px;" onclick="appRefreshBilling()">Try again</button>
      </div>`;
    return;
  }
  if (!d) {
    content.innerHTML = `<div class="empty-state"><p>No data yet.</p></div>`;
    return;
  }

  const t = BILLING_TABS[billingTab];
  const requests = d.tabs[t.requests];
  const tracking = d.tabs[t.tracking];
  const view = billingView[billingTab];
  const notice = billingNotice
    ? `<div class="billing-note ${billingNotice.error ? "error" : "ok"}">${escapeHtml(billingNotice.text)}</div>`
    : "";
  const forms = billingTab === "refund" && d.links && d.links.length
    ? `<div class="billing-refund-form"><span>Refund forms</span>${d.links.map(l =>
        `<a href="${escapeAttr(l.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(l.label)}</a>`).join("")}</div>`
    : "";
  content.innerHTML = `
    ${notice}
    <div class="kpi-row">${billingKpis(billingTab, view, d)}</div>
    ${forms}
    <div class="billing-subtabs">
      <button class="billing-subtab ${view === "requests" ? "active" : ""}" onclick="appSwitchBillingView('requests')">Requests (${requests.rows.length})</button>
      <button class="billing-subtab ${view === "tracking" ? "active" : ""}" onclick="appSwitchBillingView('tracking')">${t.trackingLabel} tracking (${tracking.rows.length})</button>
    </div>
    ${view === "requests" ? billingRequestsCard(billingTab, requests, d) : billingTrackingCard(billingTab, tracking, d)}
    <p class="hint" style="margin-top:10px;">Source: Google Sheet, tabs “${escapeHtml(requests.title)}” and “${escapeHtml(tracking.title)}” · Last updated ${escapeHtml(billingWhen(d.fetchedAt))} · Changes made here are saved in the sheet.</p>
  `;
}

function billingKpis(tab, view, d) {
  const t = BILLING_TABS[tab];
  const rows = d.tabs[view === "requests" ? t.requests : t.tracking].rows;
  const count = (...statuses) => rows.filter(r => statuses.includes(String(r.status || "").trim().toUpperCase())).length;
  let cards;
  if (tab === "invoice" && view === "requests") {
    cards = [
      ["Invoice requests", rows.length, "from the form"],
      ["Processing", count("PROCESSING"), "being prepared"],
      ["For shipping", count("FOR SHIPPING"), "with the courier"],
      ["Done / shipped", count("DONE", "SHIPPED W/ CERT AND ID"), "completed"]
    ];
  } else if (tab === "invoice") {
    cards = [
      ["Invoices encoded", rows.length, "in the INVOICE tab"],
      ["To process / to send", count("TO PROCESS", "TO SEND"), "to work on"],
      ["For shipping", count("FOR SHIPPING"), "with the courier"],
      ["Shipped / resolved", count("SHIPPED", "RESOLVED"), "completed"]
    ];
  } else if (view === "requests") {
    cards = [
      ["Refund requests", rows.length, "from the form"],
      ["To endorse / for approval", count("TO ENDORSE", "FOR APPROVAL", "ENDORSED TO SUP."), "waiting"],
      ["For refund", count("FOR REFUND"), "ready to release"],
      ["Refunded", count("REFUNDED"), "completed"]
    ];
  } else {
    const refunded = rows.filter(r => String(r.status || "").trim().toUpperCase() === "REFUNDED");
    const total = refunded.reduce((a, r) => a + (r.refundAmountNumber || 0), 0);
    cards = [
      ["Refund records", rows.length, "in the REFUND tab"],
      ["To endorse / for approval", count("TO ENDORSE", "FOR APPROVAL", "ENDORSED TO SUP."), "waiting"],
      ["For refund", count("FOR REFUND"), "ready to release"],
      ["Refunded amount", billingMoney(total), `${refunded.length} record(s)`]
    ];
  }
  return cards.map(([label, value, note]) => `
    <div class="kpi">
      <div class="kpi-label">${escapeHtml(label)}</div>
      <div class="kpi-value">${escapeHtml(String(value))}</div>
      <div class="kpi-delta neu">${escapeHtml(note)}</div>
    </div>`).join("");
}

function billingTools(statuses) {
  return `
    <input type="search" class="billing-search" id="billingSearch" placeholder="Search name, program, company…" value="${escapeAttr(billingSearch)}" oninput="appBillingSearch(this.value)">
    <select class="billing-filter" id="billingStatusFilter" onchange="appBillingStatusFilter(this.value)">
      <option value="">All statuses</option>
      ${statuses.map(s => `<option value="${escapeAttr(s)}"${billingStatusFilter === s ? " selected" : ""}>${escapeHtml(s)}</option>`).join("")}
    </select>`;
}

function billingFiltered(rows) {
  const q = billingSearch.trim().toLowerCase();
  const f = billingStatusFilter.trim().toUpperCase();
  return rows.filter(r => {
    if (f && String(r.status || "").trim().toUpperCase() !== f) return false;
    if (!q) return true;
    return Object.keys(r).some(k => typeof r[k] === "string" && r[k].toLowerCase().includes(q));
  });
}

function billingRequestsCard(tab, requests, d) {
  return `
    <div class="card">
      <div class="card-header">
        <h3>${escapeHtml(requests.title)}</h3>
        <div class="card-actions">${billingTools(billingStatusesFor(tab, "requests", d))}</div>
      </div>
      <div class="card-body billing-table-wrap" id="billingList">${billingRequestsTable(tab, requests.rows)}</div>
    </div>`;
}

function billingTrackingCard(tab, tracking, d) {
  const t = BILLING_TABS[tab];
  return `
    <div class="card">
      <div class="card-header">
        <h3>${escapeHtml(tracking.title)} — tracking</h3>
        <div class="card-actions">
          ${billingTools(billingStatusesFor(tab, "tracking", d))}
          <button class="btn-sm teal" onclick="appBillingNewRecord('${tab}')">+ Encode in ${t.trackingLabel}</button>
        </div>
      </div>
      <div class="card-body billing-table-wrap" id="billingList">${billingTrackingTable(tab, tracking.rows)}</div>
    </div>`;
}

function billingEmpty(what, total) {
  return `<p class="hint">${total ? `No ${what} matches the search.` : `No ${what} yet.`}</p>`;
}

function billingRequestsTable(tab, all) {
  const rows = billingFiltered(all);
  if (!rows.length) return billingEmpty(tab === "invoice" ? "invoice request" : "refund request", all.length);
  const action = (r) => `<td class="billing-actions"><button type="button" class="btn-sm" onclick="appBillingOpenRequest('${tab}', ${r.row})">Open</button></td>`;
  if (tab === "invoice") {
    return `
      <table class="billing-table">
        <thead><tr>
          <th>Timestamp</th><th>Student</th><th>Program</th><th>Invoice copy / Facebook</th><th>Amount paid</th>
          <th>Proof of payment</th><th>Company / payee</th><th>Status</th><th>Action</th>
        </tr></thead>
        <tbody>
          ${rows.map(r => `
            <tr>
              <td class="billing-nowrap">${billingText(r.timestamp)}</td>
              <td><div class="billing-main">${billingText(r.name)}</div><div class="billing-sub">${billingText(r.email)}</div></td>
              <td>${billingText(r.program)}</td>
              <td>${billingText(r.invoiceCopy)}<div class="billing-sub">FB: ${billingText(r.facebook)}</div></td>
              <td class="billing-amount">${billingAmount(r.amountPaid, r.amountPaidNumber)}</td>
              <td class="billing-nowrap">${billingLinks(r.proofUrls)}</td>
              <td>${billingText(r.company)}<div class="billing-sub">${billingText(r.address)}</div><div class="billing-sub">TIN ${billingText(r.tin)} · ${billingText(r.lineOfBusiness)}</div></td>
              <td>${billingStatusBadge(r.status)}</td>
              ${action(r)}
            </tr>`).join("")}
        </tbody>
      </table>`;
  }
  return `
    <table class="billing-table">
      <thead><tr>
        <th>Timestamp</th><th>Full name / Facebook</th><th>Email</th><th>Program</th><th>Amount paid</th>
        <th>Proof of payment</th><th>Refund form</th><th>Status</th><th>Action</th>
      </tr></thead>
      <tbody>
        ${rows.map(r => `
          <tr>
            <td class="billing-nowrap">${billingText(r.timestamp)}</td>
            <td><div class="billing-main">${billingText(r.name)}</div><div class="billing-sub">FB: ${billingText(r.facebook)}</div></td>
            <td>${billingText(r.email)}</td>
            <td>${billingText(r.program)}</td>
            <td class="billing-amount">${billingAmount(r.amountPaid, r.amountPaidNumber)}</td>
            <td class="billing-nowrap">${billingLinks(r.proofUrls)}</td>
            <td class="billing-nowrap">${billingLinks(r.refundFormUrls)}</td>
            <td>${billingStatusBadge(r.status)}</td>
            ${action(r)}
          </tr>`).join("")}
      </tbody>
    </table>`;
}

function billingTrackingTable(tab, all) {
  const rows = billingFiltered(all);
  if (!rows.length) return billingEmpty(tab === "invoice" ? "invoice record" : "refund record", all.length);
  const action = (r) => `<td class="billing-actions"><button type="button" class="btn-sm" onclick="appBillingOpenRecord('${tab}', ${r.row})">Open</button></td>`;
  if (tab === "invoice") {
    return `
      <table class="billing-table">
        <thead><tr>
          <th>NO.</th><th>Date</th><th>Payee</th><th>Company name</th><th>Complete address</th><th>TIN</th>
          <th>Line of business</th><th>Program</th><th>Amount</th><th>Status</th><th>Note</th><th>Action</th>
        </tr></thead>
        <tbody>
          ${rows.map(r => `
            <tr>
              <td class="billing-nowrap">${billingText(r.no)}</td>
              <td class="billing-nowrap">${billingText(r.date)}</td>
              <td><div class="billing-main">${billingText(r.payee)}</div></td>
              <td>${billingText(r.company)}</td>
              <td>${billingText(r.address)}</td>
              <td class="billing-nowrap">${billingText(r.tin)}</td>
              <td>${billingText(r.lineOfBusiness)}</td>
              <td>${billingText(r.program)}</td>
              <td class="billing-amount">${billingAmount(r.amount, r.amountNumber)}</td>
              <td>${billingStatusBadge(r.status)}</td>
              <td>${billingText(r.note)}</td>
              ${action(r)}
            </tr>`).join("")}
        </tbody>
      </table>`;
  }
  return `
    <table class="billing-table">
      <thead><tr>
        <th>Name</th><th>Program</th><th>Amount</th><th>5%</th><th>Convenience fee</th><th>Refund amount</th>
        <th>Column 9</th><th>Status</th><th>Remarks</th><th>Note</th><th>Action</th>
      </tr></thead>
      <tbody>
        ${rows.map(r => `
          <tr>
            <td><div class="billing-main">${billingText(r.name)}</div></td>
            <td>${billingText(r.program)}</td>
            <td class="billing-amount">${billingAmount(r.amount, r.amountNumber)}</td>
            <td class="billing-amount">${billingAmount(r.fivePercent, r.fivePercentNumber)}</td>
            <td class="billing-amount">${billingAmount(r.convenienceFee, r.convenienceFeeNumber)}</td>
            <td class="billing-amount"><strong>${billingAmount(r.refundAmount, r.refundAmountNumber)}</strong></td>
            <td class="billing-amount">${billingAmount(r.column9, r.column9Number)}</td>
            <td>${billingStatusBadge(r.status)}</td>
            <td>${billingText(r.remarks)}</td>
            <td>${billingText(r.note)}</td>
            ${action(r)}
          </tr>`).join("")}
      </tbody>
    </table>`;
}

function appSwitchBillingTab(tab) {
  if (!BILLING_TABS[tab] || billingTab === tab) return;
  billingTab = tab;
  billingSearch = "";
  billingStatusFilter = "";
  billingNotice = null;
  paintBilling();
}

function appSwitchBillingView(view) {
  billingView[billingTab] = view === "tracking" ? "tracking" : "requests";
  billingSearch = "";
  billingStatusFilter = "";
  paintBilling();
}

function appBillingSearch(value) {
  billingSearch = value;
  repaintBillingList();
}

function appBillingStatusFilter(value) {
  billingStatusFilter = value;
  repaintBillingList();
}

/* Only the table is redrawn while typing, so the search box keeps the focus */
function repaintBillingList() {
  const d = billingData;
  const box = $q("#billingList");
  if (!d || !box) return;
  const t = BILLING_TABS[billingTab];
  if (billingView[billingTab] === "tracking") box.innerHTML = billingTrackingTable(billingTab, d.tabs[t.tracking].rows);
  else box.innerHTML = billingRequestsTable(billingTab, d.tabs[t.requests].rows);
}

/* ---------- the request window ---------- */

function closeBillingModal() {
  document.querySelectorAll(".modal-overlay").forEach(m => { if (m.querySelector(".billing-modal")) m.remove(); });
}

function appBillingOpenRequest(tab, row) {
  const d = billingData;
  const t = BILLING_TABS[tab];
  const r = d && d.tabs[t.requests].rows.find(x => x.row === row);
  if (!r) return;
  const statuses = billingStatusesFor(tab, "requests", d);
  const field = (label, value, wide) => value
    ? `<div class="field${wide ? " wide" : ""}"><label>${label}</label><div class="billing-detail-value">${value}</div></div>`
    : "";
  const sheetRow = billingSheetRowUrl(t.requests, r.row);
  const mod = document.createElement("div");
  mod.className = "modal-overlay";
  mod.innerHTML = `
    <div class="modal billing-modal">
      <div class="modal-header">
        <div class="billing-modal-title"><h3>${escapeHtml(t.label)}</h3>${billingStatusBadge(r.status)}</div>
        <button class="btn-close" onclick="this.closest('.modal-overlay').remove()">&times;</button>
      </div>
      <div class="modal-body">
        <div class="billing-detail-grid">
          ${field("Timestamp", billingText(r.timestamp))}
          ${field("Email address", billingText(r.email))}
          ${field(tab === "invoice" ? "Name of enrollee / student" : "Full name", billingText(r.name))}
          ${field("Facebook account name", billingText(r.facebook))}
          ${field("Program enrolled", billingText(r.program), true)}
          ${tab === "invoice" ? field("Invoice copy", billingText(r.invoiceCopy), true) : ""}
          ${field("Amount paid", billingAmount(r.amountPaid, r.amountPaidNumber))}
          ${field("Proof of payment", billingLinks(r.proofUrls))}
          ${tab === "refund" ? field("Refund form", billingLinks(r.refundFormUrls)) : ""}
          ${tab === "invoice" ? field("Name of company / payee", billingText(r.company)) : ""}
          ${tab === "invoice" ? field("TIN", billingText(r.tin)) : ""}
          ${tab === "invoice" ? field("Line of business", billingText(r.lineOfBusiness)) : ""}
          ${tab === "invoice" ? field("Complete address", billingText(r.address), true) : ""}
        </div>
        <div class="billing-actions" id="billingActions">
          <div class="billing-action-buttons">
            <button class="btn-sm teal" onclick="appBillingEncode('${tab}', ${r.row})">Encode in ${t.trackingLabel}</button>
            ${sheetRow ? `<a class="btn-sm" href="${escapeAttr(sheetRow)}" target="_blank" rel="noopener noreferrer">Open this row in the sheet</a>` : ""}
          </div>
          <div class="billing-form-grid" style="margin-top:10px;">
            <div class="field">
              <label>Status</label>
              <select id="billingStatus">${billingStatusOptions(statuses, r.status)}</select>
            </div>
            <div class="field" style="justify-content:flex-end;">
              <button class="btn-sm" onclick="appBillingSetStatus('${t.requests}', ${r.row})">Save status</button>
            </div>
          </div>
          <div class="billing-action-status" id="billingActionStatus"></div>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn-sm teal" onclick="this.closest('.modal-overlay').remove()">Close</button>
      </div>
    </div>
  `;
  $q("#modals").appendChild(mod);
}

function billingActionStatus(message, isError) {
  const el = $q("#billingActionStatus");
  if (!el) return;
  el.textContent = message;
  el.className = "billing-action-status" + (isError ? " error" : "");
}

function billingActionLock(locked) {
  billingBusy = locked;
  document.querySelectorAll("#billingActions button").forEach(b => { b.disabled = locked; });
}

async function appBillingSetStatus(tabKey, row) {
  if (billingBusy) return;
  const sel = $q("#billingStatus");
  if (!sel || !sel.value) { billingActionStatus("Choose a status.", true); return; }
  billingActionLock(true);
  billingActionStatus("Saving to the Google Sheet…");
  try {
    const res = await api.billingAction({ action: "set_status", tab: tabKey, row, status: sel.value });
    billingActionLock(false);
    closeBillingModal();
    await loadBilling(true);
    billingNotice = { text: `Row ${row} is now ${res.status}.`, error: false };
    paintBilling();
  } catch (e) {
    billingActionLock(false);
    billingActionStatus((e && e.message) || "The status could not be saved.", true);
  }
}

/* ---------- the tracking window: encode a request, or edit a record ---------- */

function appBillingOpenRecord(tab, row) { billingRecordModal(tab, { record: row }); }
function appBillingEncode(tab, requestRow) { billingRecordModal(tab, { request: requestRow }); }
function appBillingNewRecord(tab) { billingRecordModal(tab, {}); }

function billingRecordModal(tab, opts) {
  const d = billingData;
  if (!d) return;
  const isInvoice = tab === "invoice";
  const t = BILLING_TABS[tab];
  const record = opts.record ? d.tabs[t.tracking].rows.find(x => x.row === opts.record) : null;
  const request = opts.request ? d.tabs[t.requests].rows.find(x => x.row === opts.request) : null;
  if ((opts.record && !record) || (opts.request && !request)) return;

  const statuses = billingStatusesFor(tab, "tracking", d);
  const requestStatuses = billingStatusesFor(tab, "requests", d);
  const first = (recordKey, fromRequest) => (record ? record[recordKey] : (request ? fromRequest : ""));
  const input = (id, label, value, type, wide, extra) => `
    <div class="field${wide ? " wide" : ""}">
      <label>${label}</label>
      <input type="${type || "text"}" id="${id}" value="${escapeAttr(value === null || value === undefined ? "" : value)}"${type === "number" ? ' step="any" min="0"' : ""}${extra || ""}>
    </div>`;

  const form = isInvoice ? `
    <div class="billing-form-grid">
      ${input("billingDate", "Date", record ? record.dateIso : (request ? request.timestampIso : ""), "date")}
      ${input("billingPayee", "Payee", first("payee", request ? request.name : ""))}
      ${input("billingCompany", "Company name", first("company", request ? request.company : ""))}
      ${input("billingTin", "TIN", first("tin", request ? request.tin : ""))}
      ${input("billingAddress", "Complete address", first("address", request ? request.address : ""), "text", true)}
      ${input("billingLine", "Line of business", first("lineOfBusiness", request ? request.lineOfBusiness : ""))}
      ${input("billingProgram", "Program", first("program", request ? request.program : ""), "text", true)}
      ${input("billingAmount", "Amount", first("amount", request ? request.amountPaid : ""))}
      <div class="field">
        <label>Status</label>
        <select id="billingRecordStatus">${billingStatusOptions(statuses, record ? record.status : "TO PROCESS")}</select>
      </div>
      ${input("billingNote", "Note", first("note", ""), "text", true)}
    </div>
    <p class="hint" style="margin-top:8px;">The next free NO. is assigned by the sheet. A TIN that starts with zeros is kept as text.</p>`
  : `
    <div class="billing-form-grid">
      ${input("billingName", "Name", first("name", request ? request.name : ""))}
      ${input("billingProgram", "Program", first("program", request ? request.program : ""))}
      ${input("billingAmount", "Amount", record ? (record.amountNumber === null ? record.amount : record.amountNumber) : (request ? request.amountPaid : ""), "number", false, ' oninput="appBillingCompute()"')}
      ${input("billingFee", "Convenience fee", record && record.convenienceFeeNumber !== null ? record.convenienceFeeNumber : d.rules.convenienceFee, "number", false, ' oninput="appBillingCompute()"')}
      <div class="field">
        <label>Status</label>
        <select id="billingRecordStatus">${billingStatusOptions(statuses, record ? record.status : "TO ENDORSE")}</select>
      </div>
      <div class="field">
        <label>Remarks</label>
        <select id="billingRemarks">
          <option value="">—</option>
          ${d.options.refundRemarks.map(x => `<option value="${escapeAttr(x)}"${record && record.remarks === x ? " selected" : ""}>${escapeHtml(x)}</option>`).join("")}
        </select>
      </div>
      ${input("billingNote", "Note", first("note", ""), "text", true)}
    </div>
    <div class="billing-computation" id="billingComputation" style="margin-top:10px;"></div>
    <p class="hint" style="margin-top:8px;">5% = amount × 5% · Refund amount = amount − convenience fee · Column 9 = refund amount − ${d.rules.column9Deduction}. The sheet computes these with its own formulas.</p>`;

  const requestStatus = request ? `
    <div class="field" style="margin-top:10px;">
      <label>After encoding, set the request status to</label>
      <select id="billingRequestStatus">
        <option value="">Leave it as “${escapeHtml(request.status || "No status")}”</option>
        ${requestStatuses.map(s => `<option value="${escapeAttr(s)}"${!request.status && s === (isInvoice ? "PROCESSING" : "TO ENDORSE") ? " selected" : ""}>${escapeHtml(s)}</option>`).join("")}
      </select>
    </div>` : "";

  const sheetRow = record ? billingSheetRowUrl(t.tracking, record.row) : "";
  const mod = document.createElement("div");
  mod.className = "modal-overlay";
  mod.innerHTML = `
    <div class="modal billing-modal">
      <div class="modal-header">
        <div class="billing-modal-title"><h3>${record ? `Edit ${t.trackingLabel} record` : `Encode in ${t.trackingLabel}`}</h3>${record ? billingStatusBadge(record.status) : ""}</div>
        <button class="btn-close" onclick="this.closest('.modal-overlay').remove()">&times;</button>
      </div>
      <div class="modal-body">
        ${form}
        <div class="billing-actions" id="billingActions">
          ${requestStatus}
          <div class="billing-action-buttons" style="margin-top:10px;">
            <button class="btn-sm teal" onclick="appBillingSaveRecord('${tab}', ${record ? record.row : "null"}, ${request ? request.row : "null"})">${record ? "Save changes" : `Save in ${t.trackingLabel}`}</button>
            ${sheetRow ? `<a class="btn-sm" href="${escapeAttr(sheetRow)}" target="_blank" rel="noopener noreferrer">Open this row in the sheet</a>` : ""}
          </div>
          <div class="billing-action-status" id="billingActionStatus"></div>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn-sm" onclick="this.closest('.modal-overlay').remove()">Cancel</button>
      </div>
    </div>
  `;
  $q("#modals").appendChild(mod);
  if (!isInvoice) appBillingCompute();
}

/* The REFUND tab's formulas, shown while the amount or the fee is typed */
function appBillingCompute() {
  const amountEl = $q("#billingAmount");
  const feeEl = $q("#billingFee");
  const box = $q("#billingComputation");
  if (!amountEl || !feeEl || !box) return;
  const num = (el) => {
    const raw = String(el.value || "").replace(/[₱,\s]/g, "");
    return raw && /^-?\d+(\.\d+)?$/.test(raw) ? Number(raw) : null;
  };
  const rules = (billingData && billingData.rules) || { column9Deduction: 5 };
  const amount = num(amountEl);
  const fee = num(feeEl);
  const base = amount === null ? 0 : amount;
  const feeValue = fee === null ? 0 : fee;
  const five = Math.round(base * 0.05 * 100) / 100;
  const refund = Math.round((base - feeValue) * 100) / 100;
  const column9 = Math.round((refund - rules.column9Deduction) * 100) / 100;
  box.innerHTML = `
    <div><span>5%</span><strong>${escapeHtml(billingMoney(five))}</strong></div>
    <div><span>Convenience fee</span><strong>${escapeHtml(billingMoney(feeValue))}</strong></div>
    <div class="is-total"><span>Refund amount</span><strong>${escapeHtml(billingMoney(refund))}</strong></div>
    <div><span>Column 9</span><strong>${escapeHtml(billingMoney(column9))}</strong></div>`;
}

async function appBillingSaveRecord(tab, row, requestRow) {
  if (billingBusy) return;
  const isInvoice = tab === "invoice";
  const value = (sel) => { const node = $q(sel); return node ? node.value : ""; };
  const fields = isInvoice
    ? {
        date: value("#billingDate"), payee: value("#billingPayee").trim(), company: value("#billingCompany").trim(),
        address: value("#billingAddress").trim(), tin: value("#billingTin").trim(), lineOfBusiness: value("#billingLine").trim(),
        program: value("#billingProgram").trim(), amount: value("#billingAmount").trim(),
        status: value("#billingRecordStatus"), note: value("#billingNote").trim()
      }
    : {
        name: value("#billingName").trim(), program: value("#billingProgram").trim(),
        amount: value("#billingAmount").trim(), convenienceFee: value("#billingFee").trim(),
        status: value("#billingRecordStatus"), remarks: value("#billingRemarks"), note: value("#billingNote").trim()
      };
  if (isInvoice && !fields.payee) { billingActionStatus("Enter the payee.", true); return; }
  if (!isInvoice && !fields.name) { billingActionStatus("Enter the name.", true); return; }
  if (!isInvoice && fields.amount === "") { billingActionStatus("Enter the amount paid.", true); return; }

  const payload = { action: isInvoice ? "save_invoice" : "save_refund", fields };
  if (row) payload.row = row;
  if (requestRow) {
    payload.requestRow = requestRow;
    const next = value("#billingRequestStatus");
    if (next) payload.requestStatus = next;
  }

  billingActionLock(true);
  billingActionStatus("Saving to the Google Sheet…");
  try {
    const res = await api.billingAction(payload);
    billingActionLock(false);
    closeBillingModal();
    await loadBilling(true);
    const what = isInvoice ? "INVOICE" : "REFUND";
    let text = res.created
      ? `Encoded in ${what}, row ${res.row}${res.no ? ` (NO. ${res.no})` : ""}.`
      : `${what} row ${res.row} updated.`;
    if (payload.requestStatus) text += ` The request is now ${payload.requestStatus}.`;
    billingNotice = { text, error: false };
    paintBilling();
  } catch (e) {
    billingActionLock(false);
    billingActionStatus((e && e.message) || "The record could not be saved.", true);
  }
}

/* ==========================================================================
   MODULE: STAFF DAILY TASKS (PER-EMPLOYEE BOXES & DASHBOARD)
   ========================================================================== */
function renderTasks(el) {
  const myEmp = currentUser ? employeeByEmail(currentUser.email) : null;

  el.innerHTML = `
    <div class="module-header">
      <div>
        <h2>Staff Daily Task Monitoring</h2>
        <div class="sub">Individual employee task boxes, daily goals, and progress tracking.</div>
      </div>
      <div class="card-actions">
        <button class="btn-sm teal" onclick="appOpenTaskModal()">+ Add Task</button>
        <button class="btn-sm" onclick="appNavigateBack()">Back</button>
      </div>
    </div>

    <!-- Filter Tabs -->
    <div class="module-tabs">
      <button class="tab-btn ${taskActiveFilter === 'boxes' ? 'active' : ''}" onclick="appSwitchTaskFilter('boxes')">
        <span>🏢 Per-Employee Boxes (Super Admin View)</span>
      </button>
      <button class="tab-btn ${taskActiveFilter === 'my' ? 'active' : ''}" onclick="appSwitchTaskFilter('my')">
        <span>👤 My Daily Tasks (${myEmp ? state.tasks.filter(t => t.employeeId === myEmp.id).length : 0})</span>
      </button>
      <button class="tab-btn ${taskActiveFilter === 'all' ? 'active' : ''}" onclick="appSwitchTaskFilter('all')">
        <span>📋 All Tasks List (${state.tasks.length})</span>
      </button>
    </div>

    <div id="taskModuleContent"></div>
  `;

  renderTasksContent();
}

function appSwitchTaskFilter(filter) {
  taskActiveFilter = filter;
  renderTasks($q("#appContent"));
}

function renderTasksContent() {
  const container = $q("#taskModuleContent");
  if (!container) return;

  const myEmp = currentUser ? employeeByEmail(currentUser.email) : null;

  if (taskActiveFilter === "boxes") {
    container.innerHTML = `
      <div class="staff-task-grid">
        ${state.employees.map(emp => {
          const empTasks = state.tasks.filter(t => t.employeeId === emp.id);
          const doneTasks = empTasks.filter(t => t.status === "done").length;
          const pct = empTasks.length ? Math.round((doneTasks / empTasks.length) * 100) : 0;
          const initials = emp.name.split(" ").map(w => w[0]).join("").toUpperCase().slice(0, 2);

          return `
            <div class="employee-task-box">
              <div class="emp-box-header">
                <div class="emp-profile-mini">
                  <div class="emp-avatar-circle">${initials}</div>
                  <div>
                    <div class="emp-box-title">${escapeHtml(emp.name)}</div>
                    <div class="emp-box-designation">${escapeHtml(emp.designation || emp.type)}</div>
                  </div>
                </div>
                <span class="badge ${pct === 100 ? 'badge-success' : 'badge-info'}" style="font-size:0.68rem;">${pct}% Done</span>
              </div>

              <div class="emp-box-body">
                <div class="emp-progress-bar-wrap">
                  <div class="emp-progress-meta">
                    <span>${doneTasks} of ${empTasks.length} Completed</span>
                    <span>${pct}%</span>
                  </div>
                  <div class="emp-progress-track">
                    <div class="emp-progress-fill" style="width:${pct}%;"></div>
                  </div>
                </div>

                <div>
                  ${empTasks.map(t => `
                    <div class="emp-task-item ${t.status === 'done' ? 'done' : ''}">
                      <div style="flex:1;">
                        <div style="font-weight:600;color:var(--ink);">${escapeHtml(t.title)}</div>
                        <div style="font-size:0.7rem;color:#64748b;margin-top:2px;">Due: ${fmtDate(t.due)}</div>
                      </div>
                      <div style="display:flex;align-items:center;gap:4px;">
                        <button class="btn-sm" style="padding:2px 6px;font-size:0.68rem;" onclick="appToggleTask('${t.id}')">
                          ${t.status === 'done' ? '✓ Done' : t.status === 'in progress' ? 'In Progress' : 'Start'}
                        </button>
                        <button class="btn-sm" style="padding:2px 4px;font-size:0.68rem;color:var(--error);" title="Delete Task" onclick="appDeleteTask('${t.id}')">&times;</button>
                      </div>
                    </div>
                  `).join("") || `<div style="text-align:center;color:#94a3b8;font-size:0.78rem;padding:16px;">No tasks assigned yet</div>`}
                </div>
              </div>

              <div class="emp-box-footer">
                <button class="btn-sm teal" style="width:100%;font-size:0.78rem;" onclick="appOpenTaskModalForEmp('${emp.id}')">+ Add Task for ${escapeHtml(emp.name.split(' ')[0])}</button>
              </div>
            </div>
          `;
        }).join("")}
      </div>
    `;
  } else if (taskActiveFilter === "my") {
    const empTasks = myEmp ? state.tasks.filter(t => t.employeeId === myEmp.id) : state.tasks;
    const doneTasks = empTasks.filter(t => t.status === "done").length;
    const pct = empTasks.length ? Math.round((doneTasks / empTasks.length) * 100) : 0;

    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h3>My Daily Tasks Checklist (${myEmp ? myEmp.name : 'Personal'})</h3>
          <div class="card-actions">
            <span class="badge badge-success">${doneTasks} / ${empTasks.length} Completed (${pct}%)</span>
            <button class="btn-sm teal" onclick="appOpenTaskModal()">+ Add Task</button>
          </div>
        </div>
        <div class="card-body">
          <div class="emp-progress-track" style="margin-bottom:14px;">
            <div class="emp-progress-fill" style="width:${pct}%;"></div>
          </div>
          <table>
            <thead>
              <tr>
                <th>Task Title</th>
                <th>Due Date</th>
                <th>Status</th>
                <th>Progress</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              ${empTasks.map(t => `
                <tr>
                  <td><strong>${escapeHtml(t.title)}</strong></td>
                  <td>${fmtDate(t.due)}</td>
                  <td><span class="badge ${t.status === 'done' ? 'badge-success' : t.status === 'in progress' ? 'badge-warning' : 'badge-info'}">${escapeHtml(t.status)}</span></td>
                  <td>${t.progress}%</td>
                  <td style="display:flex;gap:4px;">
                    <button class="btn-sm teal" style="padding:3px 6px;font-size:0.72rem;" onclick="appToggleTask('${t.id}')">
                      ${t.status === 'done' ? 'Mark Pending' : t.status === 'in progress' ? 'Mark Done' : 'Start Task'}
                    </button>
                    <button class="btn-sm" style="padding:3px 6px;font-size:0.72rem;color:var(--error);" onclick="appDeleteTask('${t.id}')">Delete</button>
                  </td>
                </tr>
              `).join("") || `<tr><td colspan="5" style="text-align:center;color:var(--ink-dim);padding:18px;">No tasks assigned to you today.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
  } else if (taskActiveFilter === "all") {
    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h3>All Staff Tasks Register</h3>
        </div>
        <div class="card-body">
          <table>
            <thead><tr><th>Task</th><th>Assigned To</th><th>Status</th><th>Due</th><th>Progress</th><th>Action</th></tr></thead>
            <tbody>
              ${state.tasks.map(task => {
                const emp = state.employees.find(e => e.id === task.employeeId);
                return `<tr>
                  <td>${escapeHtml(task.title)}</td>
                  <td><strong>${escapeHtml(emp ? emp.name : "Staff")}</strong></td>
                  <td><span class="badge ${task.status==='done'?'badge-success':task.status==='in progress'?'badge-warning':'badge-info'}">${escapeHtml(task.status)}</span></td>
                  <td>${fmtDate(task.due)}</td>
                  <td>${task.progress}%</td>
                  <td style="display:flex;gap:4px;">
                    <button class="btn-sm" style="padding:3px 6px;font-size:0.72rem;" onclick="appToggleTask('${task.id}')">Toggle Status</button>
                    <button class="btn-sm" style="padding:3px 6px;font-size:0.72rem;color:var(--error);" onclick="appDeleteTask('${task.id}')">Delete</button>
                  </td>
                </tr>`;
              }).join("") || `<tr><td colspan="6" style="text-align:center;color:var(--ink-dim);padding:18px;">No tasks</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }
}

function appToggleTask(id) {
  const t = state.tasks.find(x => x.id === id);
  if (!t) return;
  const order = ["pending", "in progress", "done"];
  let i = order.indexOf(t.status);
  i = (i + 1) % order.length;
  t.status = order[i];
  t.progress = t.status === "done" ? 100 : (t.status === "in progress" ? 50 : 0);
  audit("task_toggled", t.title, `now ${t.status} (${t.progress}%)`);
  persist();
  renderTasksContent();
}

function appOpenTaskModalForEmp(empId) {
  appOpenTaskModal(empId);
}

function appOpenTaskModal(preSelectedEmpId) {
  const assignOthers = isAdmin() || isManager() || isSupervisor();
  const ownEmployee = currentUser ? employeeByEmail(currentUser.email) : null;
  const taskEmployees = !assignOthers && ownEmployee ? [ownEmployee] : state.employees;
  const selectedEmployeeId = preSelectedEmpId || (ownEmployee && !assignOthers ? ownEmployee.id : "");
  const mod = document.createElement("div");
  mod.className = "modal-overlay";
  mod.innerHTML = `
    <div class="modal" style="max-width:500px;">
      <div class="modal-header"><h3>Add Staff Task</h3><button class="btn-close" onclick="this.closest('.modal-overlay').remove()">&times;</button></div>
      <div class="modal-body">
        <div class="form-grid">
          <div class="field">
            <label>Assign To Staff</label>
            <select id="taskEmp">
              ${taskEmployees.map(e => `<option value="${e.id}" ${selectedEmployeeId === e.id ? 'selected' : ''}>${escapeHtml(e.name)} (${escapeHtml(e.designation || e.type)})</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label>Task Title / Deliverable</label>
            <input type="text" id="taskTitle" placeholder="e.g. Prepare monthly voucher report">
          </div>
          <div class="field">
            <label>Due Date</label>
            <input type="date" id="taskDue" value="${new Date().toISOString().split('T')[0]}">
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn-sm" onclick="this.closest('.modal-overlay').remove()">Cancel</button>
        <button class="btn-sm teal" onclick="appSaveTask()">Add Task</button>
      </div>
    </div>
  `;
  $q("#modals").appendChild(mod);
}

function appSaveTask() {
  const emp = $q("#taskEmp").value;
  const title = $q("#taskTitle").value.trim();
  const due = $q("#taskDue").value;
  if (!title || !due) { alert("Fill title and due date"); return; }
  const assignedEmp = state.employees.find(e => e.id === emp);
  state.tasks.unshift({
    id: "t" + Date.now(), employeeId: emp, title, status: "pending", due, progress: 0, createdAt: nowIso()
  });
  audit("task_created", title, `assigned to ${assignedEmp ? assignedEmp.name : 'Staff'}`);
  persist();
  const mod = $q(".modal-overlay");
  if (mod) mod.remove();
  renderTasksContent();
}

function appDeleteTask(id) {
  if (!confirm("Delete this task?")) return;
  state.tasks = state.tasks.filter(x => x.id !== id);
  audit("task_deleted", id, "Task deleted");
  persist();
  renderTasksContent();
}

/* ==========================================================================
   MODULE: OVERTIME / OFFSET
   ========================================================================== */
function renderOvertime(el) {
  el.innerHTML = `
    <div class="module-header">
      <div>
        <h2>Overtime / Offset Request</h2>
        <div class="sub">Request OT hours or offset (time-off in lieu).</div>
      </div>
      <div class="card-actions">
        <button class="btn-sm teal" onclick="appOpenOTModal()">+ Request</button>
        <button class="btn-sm" onclick="appNavigateBack()">Back</button>
      </div>
    </div>

    <div class="card">
      <div class="card-header"><h3>OT / Offset Requests</h3></div>
      <div class="card-body">
        <table>
          <thead><tr><th>Employee</th><th>Date</th><th>Hours</th><th>Type</th><th>Reason</th><th>Status</th><th>Filed</th><th>Action</th></tr></thead>
          <tbody id="otList"></tbody>
        </table>
      </div>
    </div>
  `;
  const t = $q("#otList");
  t.innerHTML = state.overtime.map(o => {
    const emp = state.employees.find(e => e.id === o.employeeId);
    const action = o.status === "pending" && (isAdmin() || isSuperAdmin())
      ? `<button class="btn-sm teal" style="padding:3px 6px;font-size:0.72rem;" onclick="appOTAction('${o.id}','approved')">Approve</button>
         <button class="btn-sm" style="padding:3px 6px;font-size:0.72rem;color:var(--error);" onclick="appOTAction('${o.id}','rejected')">Reject</button>`
      : `<span style="font-size:0.75rem;color:var(--ink-dim);">${escapeHtml(o.approvedBy || '-')}</span>`;
    return `<tr>
      <td>${escapeHtml(emp ? emp.name : "Staff")}</td>
      <td>${fmtDate(o.date)}</td>
      <td>${o.hours}h</td>
      <td><span class="badge badge-bg">${escapeHtml(o.type ? o.type.toUpperCase() : 'OT')}</span></td>
      <td>${escapeHtml(o.reason)}</td>
      <td><span class="badge ${o.status==='approved'?'badge-success':o.status==='pending'?'badge-warning':'badge-error'}">${escapeHtml(o.status)}</span></td>
      <td>${fmtDate(o.createdAt)}</td>
      <td>${action}</td>
    </tr>`;
  }).join("") || `<tr><td colspan="8" style="text-align:center;color:var(--ink-dim);padding:18px;">No requests</td></tr>`;
}

function appOpenOTModal() {
  const mod = document.createElement("div");
  mod.className = "modal-overlay";
  mod.innerHTML = `
    <div class="modal" style="max-width:480px;">
      <div class="modal-header"><h3>OT / Offset Request</h3><button class="btn-close" onclick="this.closest('.modal-overlay').remove()">&times;</button></div>
      <div class="modal-body">
        <div class="form-grid">
          <div class="field">
            <label>Date</label>
            <input type="date" id="otDate" value="${new Date().toISOString().split('T')[0]}">
          </div>
          <div class="field">
            <label>Hours</label>
            <input type="number" id="otHours" step="0.5" min="0" value="1">
          </div>
          <div class="field">
            <label>Type</label>
            <select id="otType"><option>Overtime</option><option>Offset</option></select>
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label>Reason</label>
            <textarea id="otReason" placeholder="Purpose or details of OT / offset"></textarea>
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn-sm" onclick="this.closest('.modal-overlay').remove()">Cancel</button>
        <button class="btn-sm teal" onclick="appSubmitOT()">Submit</button>
      </div>
    </div>
  `;
  $q("#modals").appendChild(mod);
}

function appSubmitOT() {
  const date = $q("#otDate").value;
  const hours = $q("#otHours").value;
  const type = $q("#otType").value;
  const reason = $q("#otReason").value.trim();
  if (!date || !hours || !reason) { alert("Fill all fields"); return; }
  const myEmp = (currentUser ? employeeByEmail(currentUser.email) : null) || state.employees[0];
  state.overtime.unshift({
    id: "ot" + Date.now(), employeeId: myEmp.id, date, hours: Number(hours),
    type: type === "Overtime" ? "ot" : "offset", reason, status: "pending", createdAt: nowIso()
  });
  audit("ot_request", `${type} ${hours}h on ${date}`, `by ${myEmp.name}`);
  persist();
  const mod = $q(".modal-overlay");
  if (mod) mod.remove();
  renderOvertime($q("#appContent"));
  notif(currentUser ? currentUser.id : "all", `${type} request submitted (${hours} hrs)`, "overtime");
}

function appOTAction(id, status) {
  const o = state.overtime.find(x => x.id === id);
  if (!o) return;
  o.status = status;
  o.approvedBy = currentUser ? currentUser.email : ADMIN_EMAIL;
  audit("ot_" + status, o.id, `${o.type.toUpperCase()} ${o.hours}h for employee`);
  persist();
  renderOvertime($q("#appContent"));
  notif(currentUser ? currentUser.id : "all", `OT request ${status}: ${o.hours} hrs`, "overtime");
}

/* ==========================================================================
   MODULE: AUDIT LOGS
   ========================================================================== */
function renderAudit(el) {
  el.innerHTML = `
    <div class="module-header">
      <div>
        <h2>Audit Logs</h2>
        <div class="sub">Every action is recorded: who did what and when.</div>
      </div>
      <div class="card-actions">
        <button class="btn-sm" onclick="appClearAudit()">Clear Logs</button>
        <button class="btn-sm" onclick="appNavigateBack()">Back</button>
      </div>
    </div>

    <div class="card">
      <div class="card-header"><h3>Activity Trail</h3></div>
      <div class="card-body">
        <table>
          <thead><tr><th>Time</th><th>User</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
          <tbody id="auditList"></tbody>
        </table>
      </div>
    </div>
  `;
  const t = $q("#auditList");
  t.innerHTML = state.audit.map(a => `
    <tr>
      <td>${fmtDate(a.at)}</td>
      <td>${escapeHtml(a.email)}</td>
      <td>${escapeHtml(a.action)}</td>
      <td>${escapeHtml(a.target)}</td>
      <td style="font-size:0.75rem;color:var(--ink-dim);">${escapeHtml(a.meta)}</td>
    </tr>
  `).join("") || `<tr><td colspan="5" style="text-align:center;color:var(--ink-dim);padding:18px;">No logs</td></tr>`;
}

function appClearAudit() {
  if (!confirm("Clear all audit logs? This cannot be undone.")) return;
  state.audit = [];
  persist();
  renderAudit($q("#appContent"));
}

/* ==========================================================================
   MODULE: ADMINS & MENU CONTROLS (ROLE-BASED ACCESS)
   ========================================================================== */
function renderAdmin(el) {
  if (!isAdmin()) { el.innerHTML = "<div class='empty-state'><div class='empty-icon'>🔒</div><h3>Admin access required</h3><p>Only authorized super admins can manage admins.</p></div>"; return; }
  el.innerHTML = `
    <div class="module-header">
      <div>
        <h2>Admin Controls &amp; Menu Permissions</h2>
        <div class="sub">Configure menu access checkboxes per admin. Super Admins always retain full unblockable access.</div>
      </div>
      <div class="card-actions">
        <button class="btn-sm teal" onclick="appOpenAdminModal()">+ Add Admin</button>
        <button class="btn-sm" onclick="appNavigateBack()">Back</button>
      </div>
    </div>

    <div class="card">
      <div class="card-header"><h3>Registered Admins &amp; Assigned Permissions</h3></div>
      <div class="card-body table-scroll">
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>Status</th><th>Joined</th><th>Role</th><th>Allowed Menus</th><th>Actions</th></tr></thead>
          <tbody id="adminList"></tbody>
        </table>
      </div>
    </div>
  `;
  const t = $q("#adminList");
  const listed = (state.admins && state.admins.length) ? state.admins : state.users.filter(u => u.role === "admin");
  // One row per e-mail address, whatever the records say
  const seen = new Set();
  const admins = listed.filter(a => {
    const key = String(a.email || "").trim().toLowerCase() || String(a.id);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  t.innerHTML = admins.map(a => {
    const isSuper = SUPER_ADMINS.includes(a.email.toLowerCase());
    const blocked = a.status === "blocked";
    const permSummary = isSuper ? "All Menus (Full Access)" : (a.permissions && a.permissions.length ? a.permissions.map(k => (k === "staff" ? "leave" : k)).join(", ") : "All Menus");

    return `<tr>
      <td>${escapeHtml(a.name)}</td>
      <td>${escapeHtml(a.email)}</td>
      <td><span class="badge ${blocked ? 'badge-error' : 'badge-bg'}" style="text-transform:none;">${blocked ? "Blocked" : (a.status === 'active' ? "Active" : a.status || "Active")}</span></td>
      <td>${fmtDate(a.createdAt)}</td>
      <td>${isSuper ? "Super Admin" : "Staff Admin"}</td>
      <td><span style="font-size:0.75rem;color:#475569;">${escapeHtml(permSummary)}</span></td>
      <td class="admin-actions">
        ${isSuper ? "<span style='font-size:0.75rem;color:var(--ink-dim);'>Owner</span>" : `
          <div class="admin-actions-row">
            <button class="btn-sm" onclick="appBlockAdmin('${a.id}', ${!blocked})" style="padding:3px 6px;font-size:0.72rem;">${blocked ? "Unblock" : "Block"}</button>
            <button class="btn-sm" onclick="appEditAdminModal('${a.id}')" style="padding:3px 6px;font-size:0.72rem;">Edit Perms</button>
            <button class="btn-sm" onclick="appDeleteAdmin('${a.id}')" style="padding:3px 6px;font-size:0.72rem;color:var(--error);">Delete</button>
          </div>
        `}
      </td>
    </tr>`;
  }).join("");
}

/* One admin action at a time. A second click while the first is still being
   saved used to add the same admin twice. */
let adminBusy = false;

async function appBlockAdmin(id, blocked) {
  if (adminBusy) return;
  adminBusy = true;
  try {
    const admin = await api.blockAdmin(id, blocked);
    audit(admin.status === "blocked" ? "admin_blocked" : "admin_unblocked", admin.email, `${admin.name} ${blocked ? "blocked" : "unblocked"}`);
    notif(currentUser ? currentUser.id : "all", `Admin ${admin.name} ${blocked ? "blocked" : "unblocked"}`, "admin");
  } catch (errMsg) { alert(adminErrorText(errMsg)); return; }
  finally { adminBusy = false; }
  renderAdmin($q("#appContent"));
}

function adminErrorText(err) {
  return String((err && err.message) || err || "The action failed.");
}

/* "Select all" / "Deselect all" above the menu checkboxes. The two lists are
   the Add Admin window (admPerm) and the Edit Permissions window (editAdmPerm). */
const PERM_LISTS = ["admPerm", "editAdmPerm"];

function permToggleButtons(name) {
  return `
          <div class="perm-toggles">
            <button type="button" class="perm-toggle" onclick="appSetAllPerms('${name}', true)">Select all</button>
            <button type="button" class="perm-toggle" onclick="appSetAllPerms('${name}', false)">Deselect all</button>
          </div>`;
}

function appSetAllPerms(name, checked) {
  if (!PERM_LISTS.includes(name)) return;
  $all(`input[name="${name}"]`).forEach(cb => { cb.checked = !!checked; });
}

function appOpenAdminModal() {
  const mod = document.createElement("div");
  mod.className = "modal-overlay";
  mod.innerHTML = `
    <div class="modal" style="max-width:540px;">
      <div class="modal-header"><h3>Add Admin &amp; Assign Menu Controls</h3><button class="btn-close" onclick="this.closest('.modal-overlay').remove()">&times;</button></div>
      <div class="modal-body">
        <div class="form-grid">
          <div class="field">
            <label>Full Name</label>
            <input type="text" id="admName" placeholder="Full name">
          </div>
          <div class="field">
            <label>Email (Gmail)</label>
            <input type="email" id="admEmail" placeholder="admin@gmail.com">
          </div>
        </div>

        <div class="perm-header">
          <div class="acti-sheet-section-title">Allowed Menus / Module Access</div>${permToggleButtons("admPerm")}
        </div>
        <div class="permission-matrix">
          ${MODULES.map(m => `
            <label class="perm-check-item">
              <input type="checkbox" name="admPerm" value="${m.key}" checked>
              <span>${m.label}${m.prototype ? ' <em class="perm-prototype-tag">prototype</em>' : ""}</span>
            </label>
          `).join("")}
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn-sm" onclick="this.closest('.modal-overlay').remove()">Cancel</button>
        <button class="btn-sm teal" id="admSaveBtn" onclick="appSaveNewAdmin()">Add Admin</button>
      </div>
    </div>
  `;
  $q("#modals").appendChild(mod);
}

function appEditAdminModal(id) {
  const admin = (state.admins || []).find(a => a.id === id);
  if (!admin) return;
  // Staff Enrollment is now part of File Leave: an admin who had "staff" keeps the page
  const currentPerms = (admin.permissions || MODULES.map(m => m.key)).map(k => (k === "staff" ? "leave" : k));
  const isChecked = (key) => currentPerms.includes(key) || currentPerms.includes("*");

  const mod = document.createElement("div");
  mod.className = "modal-overlay";
  mod.innerHTML = `
    <div class="modal" style="max-width:540px;">
      <div class="modal-header"><h3>Edit Permissions — ${escapeHtml(admin.name)}</h3><button class="btn-close" onclick="this.closest('.modal-overlay').remove()">&times;</button></div>
      <div class="modal-body">
        <div class="form-grid">
          <div class="field">
            <label>Name</label>
            <input type="text" id="editAdmName" value="${escapeHtml(admin.name)}">
          </div>
          <div class="field">
            <label>Email</label>
            <input type="email" id="editAdmEmail" value="${escapeHtml(admin.email)}">
          </div>
        </div>

        <div class="perm-header">
          <div class="acti-sheet-section-title">Menu Access Checkboxes</div>${permToggleButtons("editAdmPerm")}
        </div>
        <div class="permission-matrix">
          ${MODULES.map(m => `
            <label class="perm-check-item">
              <input type="checkbox" name="editAdmPerm" value="${m.key}" ${isChecked(m.key) ? 'checked' : ''}>
              <span>${m.label}${m.prototype ? ' <em class="perm-prototype-tag">prototype</em>' : ""}</span>
            </label>
          `).join("")}
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn-sm" onclick="this.closest('.modal-overlay').remove()">Cancel</button>
        <button class="btn-sm teal" onclick="appSaveAdminPerms('${admin.id}')">Save Changes</button>
      </div>
    </div>
  `;
  $q("#modals").appendChild(mod);
}

async function appSaveNewAdmin() {
  if (adminBusy) return; // the first click is still being saved
  const name = $q("#admName").value.trim();
  const email = $q("#admEmail").value.trim();
  if (!name || !email) { alert("Fill name and email"); return; }
  const checkedBoxes = $all('input[name="admPerm"]:checked');
  const perms = checkedBoxes.map(cb => cb.value);

  const saveBtn = $q("#admSaveBtn");
  adminBusy = true;
  if (saveBtn) saveBtn.disabled = true;
  try {
    const admin = await api.addAdmin(email, name);
    admin.permissions = perms;
    try { await api.editAdmin(admin.id, { permissions: perms }); } catch (_) {}
    // The list is what the server holds, so the new admin is there at once
    try { state.admins = await api.listAdminsStrict(); }
    catch (_) {
      const existing = (state.admins || []).find(a => a.email.toLowerCase() === email.toLowerCase());
      if (existing) existing.permissions = perms;
      else (state.admins = state.admins || []).unshift(admin);
    }
    audit("admin_added", admin.email, `${admin.name} added with ${perms.length} menu permissions`);
    notif(currentUser ? currentUser.id : "all", `New admin added: ${admin.name}`, "admin");
    persist();
  } catch (errMsg) {
    alert(adminErrorText(errMsg));
    return;
  } finally {
    adminBusy = false;
    if (saveBtn) saveBtn.disabled = false;
  }
  const mod = $q(".modal-overlay");
  if (mod) mod.remove();
  renderAdmin($q("#appContent"));
  renderSidebar();
}

async function appSaveAdminPerms(id) {
  if (adminBusy) return;
  const admin = (state.admins || []).find(a => a.id === id);
  if (!admin) return;
  const name = $q("#editAdmName") ? $q("#editAdmName").value.trim() : admin.name;
  const email = $q("#editAdmEmail") ? $q("#editAdmEmail").value.trim() : admin.email;
  const checkedBoxes = $all('input[name="editAdmPerm"]:checked');
  const perms = checkedBoxes.map(cb => cb.value);

  // The server first: when it refuses (an e-mail already in use) nothing changes here
  adminBusy = true;
  try { await api.editAdmin(id, { name, email, permissions: perms }); }
  catch (errMsg) { alert(adminErrorText(errMsg)); return; }
  finally { adminBusy = false; }

  admin.name = name;
  admin.email = email;
  admin.permissions = perms;
  audit("admin_permissions_updated", admin.email, `Updated permissions: ${perms.join(", ")}`);
  persist();

  const mod = $q(".modal-overlay");
  if (mod) mod.remove();
  renderAdmin($q("#appContent"));
  renderSidebar();
}

async function appDeleteAdmin(id) {
  if (adminBusy) return;
  const admin = (state.admins || []).find(a => a.id === id) || state.users.find(u => u.id === id);
  if (!admin) { alert("Admin not found"); return; }
  if (SUPER_ADMINS.includes(admin.email.toLowerCase())) { alert("Cannot delete a super admin owner."); return; }
  if (!confirm(`Delete admin ${admin.name} (${admin.email})?`)) return;
  adminBusy = true;
  try {
    await api.deleteAdmin(id);
    // every record of the same e-mail: a duplicate left behind would come back as a row
    const email = String(admin.email || "").toLowerCase();
    state.admins = (state.admins || []).filter(a => a.id !== id && String(a.email || "").toLowerCase() !== email);
    state.users = (state.users || []).filter(u => String(u.email || "").toLowerCase() !== email);
    audit("admin_deleted", admin.email, `deleted admin ${admin.name}`);
    notif(currentUser ? currentUser.id : "all", `Admin deleted: ${admin.name}`, "admin");
    persist();
  } catch (errMsg) { alert(adminErrorText(errMsg)); return; }
  finally { adminBusy = false; }
  renderAdmin($q("#appContent"));
}

/* ==========================================================================
   STAFF ROSTER (a tab of File Leave)
   The staff list of ACTI. It is the roster the leave form, the approvals and
   the "Total Leave per Employee" are based on. Staff Enrollment is no longer
   a menu of its own: this tab is it.

   The two built-in admin accounts (ACTI Admin, Chamie D.) are not staff: they
   stay in Admins & Permissions and are left out of this list.
   ========================================================================== */

/* The staff list, in this order. Status: Regular or Probationary.
   Joined ACTI / Start of Contract is the date the staff member started. */
const STAFF_LIST = Array.isArray(window.ACTI_STAFF_ROSTER) ? window.ACTI_STAFF_ROSTER : [];
const STAFF_STATUSES = ["Regular", "Probationary"];

/* The demo staff of the old Staff Enrollment, as they were seeded. A row that
   still carries one of these names and e-mails is replaced by the staff list;
   a row the staff edited is left alone. */
const LEGACY_STAFF = {
  e1: { name: "Angelina A. Aquino", email: "actianj@gmail.com" },
  e2: { name: "Danica R. Tuliao", email: "actitrish0303@gmail.com" },
  e3: { name: "Charmaine Mallillin", email: "charmaine.mallillin@gmail.com" },
  e4: { name: "Maria Santos", email: "maria@office.local" },
  e5: { name: "John Reyes", email: "john@office.local" }
};

function emailOf(emp) { return String((emp && emp.email) || "").trim().toLowerCase(); }

function staffFields(person) {
  return {
    name: person.name,
    email: person.email,
    designation: person.designation,
    type: person.type,
    contactNumber: person.contactNumber,
    status: person.status,
    joinDate: person.joinDate,
    contractStartDate: person.joinDate,
    permanentDate: person.joinDate,
    annualEntitlement: LEAVE_DAYS_PER_YEAR,
    enrolled: true
  };
}

function staffEmployee(person) {
  return { id: person.id, ...staffFields(person), salary: 0, leaveBalance: 0 };
}

function builtInAdminEmployee(id, email, name) {
  return {
    id, name, email, designation: "Super Admin", type: "super_admin", builtInAdmin: true, status: "Active",
    joinDate: "2022-01-01", contractStartDate: "2022-01-01", permanentDate: "2022-01-01",
    contactNumber: "09171234567", salary: 50000, annualEntitlement: LEAVE_DAYS_PER_YEAR, leaveBalance: 0, enrolled: true
  };
}

function isBuiltInAdmin(emp) {
  return !!(emp && (emp.builtInAdmin === true || emp.type === "super_admin"));
}

function isLegacyStaffRow(emp) {
  const old = LEGACY_STAFF[emp.id];
  return !!old && emailOf(emp) === old.email && String(emp.name || "") === old.name;
}

/* Brings the roster in line with the staff list without touching what the
   staff edited: the demo rows of the old Staff Enrollment are removed (or
   become the matching person of the list), and whoever on the list is not
   enrolled yet is added. */
function removedStaffEmails() {
  return new Set((state.removedStaff || []).map(r => emailOf(r)));
}

function enrollStaffList() {
  const removed = removedStaffEmails();
  const listed = new Set(STAFF_LIST.map(p => p.email.toLowerCase()).filter(e => !removed.has(e)));
  state.employees = state.employees.filter(e => isBuiltInAdmin(e) || !isLegacyStaffRow(e) || listed.has(emailOf(e)));
  STAFF_LIST.forEach(person => {
    if (removed.has(person.email.toLowerCase())) return; // taken off the list with Delete
    const existing = state.employees.find(e => !isBuiltInAdmin(e) && emailOf(e) === person.email.toLowerCase());
    if (existing) {
      if (isLegacyStaffRow(existing)) Object.assign(existing, staffFields(person));
      return;
    }
    let id = person.id;
    if (state.employees.some(e => e.id === id)) id = "e" + Date.now() + Math.floor(Math.random() * 1000);
    state.employees.push(staffEmployee({ ...person, id }));
  });
}

/* The staff, in the order of the staff list; anyone enrolled later follows. */
function staffRoster() {
  const order = new Map(STAFF_LIST.map((p, i) => [p.email.toLowerCase(), i]));
  const rank = (e) => { const i = order.get(emailOf(e)); return i === undefined ? STAFF_LIST.length : i; };
  return state.employees
    .filter(e => !isBuiltInAdmin(e))
    .map((e, i) => ({ e, i }))
    .sort((a, b) => rank(a.e) - rank(b.e) || a.i - b.i)
    .map(x => x.e);
}

/* The employee record with this e-mail. A staff row wins over a built-in
   admin account that happens to share the address. */
function employeeByEmail(email) {
  const key = String(email || "").trim().toLowerCase();
  if (!key) return null;
  return state.employees.find(e => !isBuiltInAdmin(e) && emailOf(e) === key)
    || state.employees.find(e => emailOf(e) === key)
    || null;
}

/* "Edlene G. Lobendino" and "Edlene Lobendino" are the same person: middle
   initials and punctuation are ignored, and a title after the name
   ("Patricia Fae C. Ramel, CPA") does not make it somebody else. */
function nameKey(name) {
  return String(name || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(w => w.length > 1).join(" ");
}

function sameName(a, b) {
  const x = nameKey(a).split(" ").filter(Boolean);
  const y = nameKey(b).split(" ").filter(Boolean);
  const n = Math.min(x.length, y.length);
  if (n < 2) return false;
  for (let i = 0; i < n; i++) if (x[i] !== y[i]) return false;
  return true;
}

/* Whose leave balance a leave application belongs to */
function findEmployeeForLeave(l) {
  if (!l) return null;
  const byEmail = employeeByEmail(l.employeeEmail);
  if (byEmail) return byEmail;
  return staffRoster().find(e => sameName(e.name, l.employeeName)) || null;
}

/* "2022-08-01" -> "August 1, 2022" (the date itself, whatever the time zone) */
function fmtDay(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  if (!m) return String(iso || "");
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
    .toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

function staffStatusClass(status) {
  const s = String(status || "").trim().toLowerCase();
  if (s === "regular" || s === "active") return "badge-success";
  if (s === "probationary") return "badge-warning";
  return "badge-info";
}

function refreshStaffList() {
  if (currentModule !== "leave") return;
  if (leaveActiveTab === "staff") renderLeaveTabBody();
  else if (leaveActiveTab === "file") refreshPaperStaffPicker();
}

/* Only a Super Admin may open the window of an existing staff member. */
function appOpenStaffModal(empId) {
  if (empId && !isSuperAdmin()) { alert("Only a Super Admin can edit a staff member."); return; }
  const existing = empId ? state.employees.find(e => e.id === empId) : null;
  const today = new Date().toISOString().split("T")[0];
  const status = existing && STAFF_STATUSES.includes(existing.status) ? existing.status : "Regular";
  // A new staff member starts at 0 days; only a Super Admin may give a balance.
  const balanceLocked = !existing && !isSuperAdmin();
  const mod = document.createElement("div");
  mod.className = "modal-overlay";
  mod.innerHTML = `
    <div class="modal" style="max-width:500px;">
      <div class="modal-header"><h3>${existing ? "Edit Staff" : "Enroll Staff"}</h3><button class="btn-close" onclick="this.closest('.modal-overlay').remove()">&times;</button></div>
      <div class="modal-body">
        <div class="form-grid">
          <div class="field">
            <label>Full Name</label>
            <input type="text" id="staffName" value="${existing ? escapeHtml(existing.name) : ''}" placeholder="e.g. Angelina A. Aquino">
          </div>
          <div class="field">
            <label>Email</label>
            <input type="email" id="staffEmail" value="${existing ? escapeHtml(existing.email) : ''}" placeholder="email@gmail.com">
          </div>
          <div class="field">
            <label>Designation Title</label>
            <input type="text" id="staffDesignation" value="${existing ? escapeHtml(existing.designation || existing.type) : 'Admin Staff'}" placeholder="e.g. Supervisor, Admin Staff, Clerk">
          </div>
          <div class="field">
            <label>Contact Number</label>
            <input type="text" id="staffContact" value="${existing ? escapeHtml(existing.contactNumber || '') : ''}" placeholder="09xxxxxxxxx">
          </div>
          <div class="field">
            <label>Status</label>
            <select id="staffStatus">${STAFF_STATUSES.map(s => `<option ${s === status ? 'selected' : ''}>${s}</option>`).join("")}</select>
          </div>
          <div class="field">
            <label>Joined ACTI / Start of Contract</label>
            <input type="date" id="staffJoinDate" value="${existing ? escapeAttr(existing.joinDate || '') : today}">
          </div>
          <div class="field">
            <label>Staff Type</label>
            <select id="staffType">${['staff','supervisor','manager','regular','contractual','permanent'].map(t => `<option ${existing && existing.type === t ? 'selected' : ''}>${t}</option>`).join("")}</select>
          </div>
          <div class="field">
            <label>Leave Balance (days, starts at 0)</label>
            <input type="number" id="staffLeave" value="${balanceLocked ? 0 : leaveBalanceOf(existing)}" min="0" max="${LEAVE_DAYS_PER_YEAR}"${balanceLocked ? " disabled title=\"Only a Super Admin can give a leave balance\"" : ""}>
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn-sm" onclick="this.closest('.modal-overlay').remove()">Cancel</button>
        <button class="btn-sm teal" onclick="appSaveStaff('${existing ? existing.id : ''}')">Save Staff</button>
      </div>
    </div>
  `;
  $q("#modals").appendChild(mod);
}

async function appSaveStaff(empId) {
  // Editing a staff member is a Super Admin action, whoever calls the function.
  if (empId && !isSuperAdmin()) { alert("Only a Super Admin can edit a staff member."); return; }
  const name = $q("#staffName").value.trim();
  const email = $q("#staffEmail").value.trim();
  const designation = ($q("#staffDesignation") ? $q("#staffDesignation").value.trim() : "") || "Admin Staff";
  const contactNumber = $q("#staffContact") ? $q("#staffContact").value.trim() : "";
  const type = $q("#staffType").value;
  const statusEl = $q("#staffStatus");
  const status = statusEl && STAFF_STATUSES.includes(statusEl.value) ? statusEl.value : "Regular";
  const joinEl = $q("#staffJoinDate");
  const joinDate = (joinEl && joinEl.value) || new Date().toISOString().split("T")[0];
  const leaveTyped = Number($q("#staffLeave").value);
  // Only a Super Admin may give a leave balance; for anyone else it stays 0.
  const leaveBalance = isSuperAdmin() && Number.isFinite(leaveTyped) && leaveTyped > 0 ? leaveTyped : 0;
  if (!name || !email) { alert("Fill name and email"); return; }
  // The built-in admin accounts are not staff, so a staff row may carry the
  // address of one of them (Charmaine M. Mallillin uses actinst.admin@gmail.com).
  const clash = state.employees.find(e => !isBuiltInAdmin(e) && e.id !== empId && emailOf(e) === email.toLowerCase());
  if (clash) { alert(`That email is already used by ${clash.name}.`); return; }
  try {
    const key = email.toLowerCase();
    const offList = (state.removedStaff || []).filter(r => emailOf(r) !== key);
    if (empId) {
      const idx = state.employees.findIndex(e => e.id === empId);
      if (idx !== -1) {
        const before = state.employees[idx];
        const fields = {
          name, email, designation, contactNumber, type, status, joinDate,
          contractStartDate: joinDate, permanentDate: before.permanentDate || joinDate,
          leaveBalance, annualEntitlement: LEAVE_DAYS_PER_YEAR
        };
        state.employees[idx] = { ...before, ...fields };
        state.removedStaff = offList;
        try { await api.update("employees", empId, fields); } catch (_) {}
      }
    } else {
      const newStaff = {
        id: "e" + Date.now(),
        name,
        email,
        designation,
        contactNumber,
        type,
        status,
        joinDate,
        contractStartDate: joinDate,
        permanentDate: joinDate,
        salary: 0,
        annualEntitlement: LEAVE_DAYS_PER_YEAR,
        leaveBalance,
        enrolled: true
      };
      state.employees.unshift(newStaff);
      state.removedStaff = offList;
      try { await api.create("employees", newStaff); } catch (_) {}
    }
    audit("staff_" + (empId ? "edited" : "enrolled"), email, `${name} (${designation})`);
    notif(currentUser ? currentUser.id : "all", `Staff ${empId ? 'updated' : 'enrolled'}: ${name}`, "staff");
    persist();
  } catch (errMsg) { alert(errMsg); return; }
  const mod = $all(".modal-overlay").pop();
  if (mod) mod.remove();
  refreshStaffList();
}

async function appEditStaff(id) {
  if (!isSuperAdmin()) { alert("Only a Super Admin can edit a staff member."); return; }
  appOpenStaffModal(id);
}

async function appDeleteStaff(id) {
  if (!isSuperAdmin()) { alert("Only a Super Admin can delete a staff member."); return; }
  const emp = state.employees.find(e => e.id === id);
  if (!emp) { alert("Staff not found"); return; }
  if (isBuiltInAdmin(emp)) { alert("The built-in admin accounts cannot be removed here."); return; }
  if (!confirm(`Remove staff ${emp.name}?`)) return;
  try {
    // Someone on the built-in staff list stays removed: the address is kept on
    // the removed list, or the next load would enroll them again.
    const key = emailOf(emp);
    if (STAFF_LIST.some(p => p.email.toLowerCase() === key) && !(state.removedStaff || []).some(r => emailOf(r) === key)) {
      state.removedStaff = [...(state.removedStaff || []), { id: key, email: key, removedAt: nowIso() }];
    }
    state.employees = state.employees.filter(e => e.id !== id);
    try { await api.remove("employees", id); } catch (_) {}
    audit("staff_removed", emp.email, `removed staff ${emp.name}`);
    notif(currentUser ? currentUser.id : "all", `Staff removed: ${emp.name}`, "staff");
    persist();
  } catch (errMsg) { alert(errMsg); return; }
  refreshStaffList();
}

/* ==========================================================================
   MODULE: CONTROLS CHECKLIST (DAILY, WEEKLY, MONTHLY BREAKDOWN)
   ========================================================================== */
function renderControls(el) {
  el.innerHTML = `
    <div class="module-header">
      <div>
        <h2>Controls Checklist</h2>
        <div class="sub">Structured daily, weekly, and monthly management checkpoints for ACTI operations.</div>
      </div>
      <div class="card-actions">
        <button class="btn-sm" onclick="appResetControls()">Reset All Checkboxes</button>
        <button class="btn-sm" onclick="appNavigateBack()">Back</button>
      </div>
    </div>

    <!-- Daily Controls Card -->
    <div class="card">
      <div class="card-header">
        <h3>1. Daily Office Operations Controls</h3>
        <span class="badge badge-info" id="ctrlDailyBadge">Daily</span>
      </div>
      <div class="card-body">
        <div class="form-grid">
          <div class="field" style="flex-direction:row;align-items:center;gap:10px;">
            <input type="checkbox" id="ctrl_d1" onchange="appToggleControl('ctrl_d1')">
            <label for="ctrl_d1" style="margin:0;font-weight:500;">Daily cash count balanced &amp; petty cash log verified</label>
          </div>
          <div class="field" style="flex-direction:row;align-items:center;gap:10px;">
            <input type="checkbox" id="ctrl_d2" onchange="appToggleControl('ctrl_d2')">
            <label for="ctrl_d2" style="margin:0;font-weight:500;">Disbursement &amp; Receipt vouchers reviewed and posted to register</label>
          </div>
          <div class="field" style="flex-direction:row;align-items:center;gap:10px;">
            <input type="checkbox" id="ctrl_d3" onchange="appToggleControl('ctrl_d3')">
            <label for="ctrl_d3" style="margin:0;font-weight:500;">Student invoice &amp; refund requests verified with Proof of Payment (POP)</label>
          </div>
          <div class="field" style="flex-direction:row;align-items:center;gap:10px;">
            <input type="checkbox" id="ctrl_d4" onchange="appToggleControl('ctrl_d4')">
            <label for="ctrl_d4" style="margin:0;font-weight:500;">Staff daily task monitoring cards updated</label>
          </div>
        </div>
      </div>
    </div>

    <!-- Weekly Controls Card -->
    <div class="card" style="margin-top:16px;">
      <div class="card-header">
        <h3>2. Weekly Accounting &amp; Compliance Controls</h3>
        <span class="badge badge-warning" id="ctrlWeeklyBadge">Weekly</span>
      </div>
      <div class="card-body">
        <div class="form-grid">
          <div class="field" style="flex-direction:row;align-items:center;gap:10px;">
            <input type="checkbox" id="ctrl_w1" onchange="appToggleControl('ctrl_w1')">
            <label for="ctrl_w1" style="margin:0;font-weight:500;">Statement of Account (SOA) PDF uploaded to Cash Flow module</label>
          </div>
          <div class="field" style="flex-direction:row;align-items:center;gap:10px;">
            <input type="checkbox" id="ctrl_w2" onchange="appToggleControl('ctrl_w2')">
            <label for="ctrl_w2" style="margin:0;font-weight:500;">Overtime &amp; Offset claims audited and approved</label>
          </div>
          <div class="field" style="flex-direction:row;align-items:center;gap:10px;">
            <input type="checkbox" id="ctrl_w3" onchange="appToggleControl('ctrl_w3')">
            <label for="ctrl_w3" style="margin:0;font-weight:500;">Employee leave balances reviewed against approved requests (5-day policy)</label>
          </div>
          <div class="field" style="flex-direction:row;align-items:center;gap:10px;">
            <input type="checkbox" id="ctrl_w4" onchange="appToggleControl('ctrl_w4')">
            <label for="ctrl_w4" style="margin:0;font-weight:500;">Bank / GCash deposit slips reconciled with Cash Flow inflows</label>
          </div>
        </div>
      </div>
    </div>

    <!-- Monthly Controls Card -->
    <div class="card" style="margin-top:16px;">
      <div class="card-header">
        <h3>3. Monthly Executive &amp; Audit Controls</h3>
        <span class="badge badge-success" id="ctrlMonthlyBadge">Monthly</span>
      </div>
      <div class="card-body">
        <div class="form-grid">
          <div class="field" style="flex-direction:row;align-items:center;gap:10px;">
            <input type="checkbox" id="ctrl_m1" onchange="appToggleControl('ctrl_m1')">
            <label for="ctrl_m1" style="margin:0;font-weight:500;">Bi-weekly &amp; Monthly Auto Payroll net pay verified</label>
          </div>
          <div class="field" style="flex-direction:row;align-items:center;gap:10px;">
            <input type="checkbox" id="ctrl_m2" onchange="appToggleControl('ctrl_m2')">
            <label for="ctrl_m2" style="margin:0;font-weight:500;">Monthly Inflow vs Outflow Cash Flow surplus/deficit reviewed</label>
          </div>
          <div class="field" style="flex-direction:row;align-items:center;gap:10px;">
            <input type="checkbox" id="ctrl_m3" onchange="appToggleControl('ctrl_m3')">
            <label for="ctrl_m3" style="margin:0;font-weight:500;">Audit log trail reviewed for administrative security</label>
          </div>
          <div class="field" style="flex-direction:row;align-items:center;gap:10px;">
            <input type="checkbox" id="ctrl_m4" onchange="appToggleControl('ctrl_m4')">
            <label for="ctrl_m4" style="margin:0;font-weight:500;">Staff roster contracts &amp; permanent tenure dates audited</label>
          </div>
        </div>
      </div>
    </div>

    <div class="card" style="margin-top:16px;">
      <div class="card-header"><h3>Overall Control Completion</h3></div>
      <div class="card-body">
        <div id="controlsStatus" style="text-align:center;font-size:1.1rem;font-weight:600;color:var(--teal-dark);">0 / 12 controls completed</div>
      </div>
    </div>
  `;
  updateControlsStatus();
}

function appToggleControl(id) {
  const el = $q("#" + id);
  if (!el) return;
  const saved = lsLoad("controls_checklist", {});
  saved[id] = el.checked;
  lsSave("controls_checklist", saved);
  updateControlsStatus();
  audit("control_toggled", id, el.checked ? "checked" : "unchecked");
}

function updateControlsStatus() {
  const saved = lsLoad("controls_checklist", {});
  const ids = ["ctrl_d1","ctrl_d2","ctrl_d3","ctrl_d4","ctrl_w1","ctrl_w2","ctrl_w3","ctrl_w4","ctrl_m1","ctrl_m2","ctrl_m3","ctrl_m4"];
  const done = ids.filter(i => saved[i] === true).length;
  const el = $q("#controlsStatus");
  if (el) el.textContent = `${done} / ${ids.length} controls completed (${Math.round((done / ids.length) * 100)}%)`;
  ids.forEach(i => {
    const cb = $q("#" + i);
    if (cb) cb.checked = saved[i] === true;
  });
}

function appResetControls() {
  if (!confirm("Reset all control checkboxes?")) return;
  lsSave("controls_checklist", {});
  updateControlsStatus();
}

/* ==========================================================================
   NOTIFICATIONS MODAL
   ========================================================================== */
function appOpenNotificationsModal() {
  const mod = document.createElement("div");
  mod.className = "modal-overlay";
  mod.innerHTML = `
    <div class="modal" style="max-width:500px;">
      <div class="modal-header">
        <h3>Notifications</h3>
        <button class="btn-close" onclick="this.closest('.modal-overlay').remove()">&times;</button>
      </div>
      <div class="modal-body" style="max-height:380px;overflow-y:auto;padding:14px;">
        ${state.notifications.length === 0 ? '<div style="text-align:center;color:var(--ink-dim);padding:24px;">No notifications yet</div>' : `
          <div style="display:flex;justify-content:flex-end;margin-bottom:8px;">
            <button class="btn-sm" onclick="appMarkAllNotificationsRead()">Mark all as read</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${state.notifications.map(n => `
              <div style="padding:8px 12px;border-radius:8px;background:${n.read ? 'var(--surface-2)' : '#e0f2f1'};border:1px solid ${n.read ? 'var(--line)' : '#b2dfdb'};display:flex;justify-content:space-between;align-items:center;">
                <div>
                  <div style="font-size:0.82rem;font-weight:${n.read ? '400' : '600'};color:var(--ink);">${escapeHtml(n.text)}</div>
                  <div style="font-size:0.72rem;color:var(--ink-dim);">${fmtDate(n.at)}</div>
                </div>
                ${n.link ? `<button class="btn-sm teal" style="padding:3px 6px;font-size:0.72rem;" onclick="appNavigate('${n.link}');document.querySelector('.modal-overlay').remove();">View</button>` : ''}
              </div>
            `).join('')}
          </div>
        `}
      </div>
      <div class="modal-footer">
        <button class="btn-sm" onclick="appClearNotifications()">Clear All</button>
        <button class="btn-sm teal" onclick="this.closest('.modal-overlay').remove()">Close</button>
      </div>
    </div>
  `;
  $q("#modals").appendChild(mod);
}

function appMarkAllNotificationsRead() {
  state.notifications.forEach(n => { n.read = true; });
  persist();
  renderNotifBadge();
  const mod = $q(".modal-overlay");
  if (mod) mod.remove();
  appOpenNotificationsModal();
}

function appClearNotifications() {
  state.notifications = [];
  persist();
  renderNotifBadge();
  const mod = $q(".modal-overlay");
  if (mod) mod.remove();
}

/* ==========================================================================
   STUDENT CONCERNS — dashboard fed by /api/concerns
   (open + resolved tickets and weekly / monthly / yearly KPI, straight from
   the Google Sheet). Staff can also update a ticket from here: On-Process,
   Needs More Proof/Details (e-mail with an upload link) and Resolve (e-mail,
   optional picture). The sheet stays the record of every change.
   ========================================================================== */
let concernsTab = "open";        // 'open' | 'resolved' | 'week' | 'month' | 'year' | 'all' | 'form' | 'templates'
let concernsData = null;
let concernsError = "";
let concernsLoading = false;
let concernsSearch = "";
let concernsFilters = { program: "", category: "", attachment: "" }; // Program / Batch, Concern Category, Attachment
let concernsRequestId = 0;
let concernsBusy = false;        // a staff action is running
let concernsNotice = null;       // { text, error } shown after an action
let concernsReportRange = null;  // { from, to } of the Report tab: this month until changed

const CONCERNS_TABS = [
  ["open", "Open Concerns"],
  ["resolved", "Resolved"],
  ["week", "KPI: This Week"],
  ["month", "KPI: This Month"],
  ["year", "KPI: This Year"],
  ["all", "KPI: All-Time"],
  ["report", "Report"],
  ["form", "Submit a Concern"],
  ["templates", "E-mail Templates"]
];
const CONCERNS_EMBED_TABS = ["form"];

const CONCERNS_KPI_TITLES = {
  week: "KPI — This Week",
  month: "KPI — This Month",
  year: "KPI — This Year",
  all: "KPI — All-Time"
};

function escapeAttr(value) {
  return String(value === null || value === undefined ? "" : value)
    .replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")
    .replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function concernsStatusClass(status) {
  if (status === "Pending") return "badge-warning";
  if (status === "Needs More Proof/Details") return "badge-needs";
  if (status === "On-Process") return "badge-info";
  if (status === "Resolved") return "badge-success";
  return "badge-info";
}

function concernsWhen(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso);
  return d.toLocaleString("en-PH", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

function concernsOpenTickets() {
  return concernsData ? concernsData.tickets.filter(t => t.status !== "Resolved") : [];
}

function concernsResolvedTickets() {
  return concernsData ? concernsData.tickets.filter(t => t.status === "Resolved") : [];
}

async function renderConcerns(el) {
  el.innerHTML = `
    <div class="module-header">
      <div>
        <h2>Student Concern Dashboard</h2>
        <div class="sub">Live from the Google Sheet. Manage a ticket to update it and e-mail the student.</div>
      </div>
      <div class="card-actions">
        <button class="btn-sm teal" id="concernsRefreshBtn" onclick="appRefreshConcerns()">Refresh</button>
        <button class="btn-sm" onclick="appNavigateBack()">Back</button>
      </div>
    </div>
    <div class="module-tabs" id="concernsTabs"></div>
    <div id="concernsContent"></div>
  `;
  emailTplMounted = false;
  await loadConcerns(false);
}

async function loadConcerns(refresh) {
  const requestId = ++concernsRequestId;
  concernsLoading = true;
  concernsError = "";
  paintConcerns();
  const before = $q("#concernsRefreshBtn");
  if (before) before.disabled = true;
  let signedOut = false;
  try {
    const res = await api.concerns(refresh);
    if (requestId !== concernsRequestId) return; // a newer request took over
    concernsData = res.data;
  } catch (e) {
    if (requestId !== concernsRequestId) return;
    concernsError = (e && e.message) || "Could not load the concerns.";
    signedOut = /Not signed in/i.test(concernsError); // the session ended while the page was open
  }
  concernsLoading = false;
  const after = $q("#concernsRefreshBtn");
  if (after) after.disabled = false;
  paintConcerns();
  if (signedOut) goSignIn();
}

/* The sheet's shorthand "24 hours" reads as "within 24 hours", as in the e-mails */
function concernsProcessingLabel(value) {
  const m = /^\s*(\d+)\s*hours?\s*$/i.exec(String(value || ""));
  return m ? `within ${m[1]} ${m[1] === "1" ? "hour" : "hours"}` : String(value || "");
}

/* The urgency the system gives a ticket, and why (js/concernsReport.js) */
function concernsUrgencyText(r) {
  const R = window.ConcernsReport;
  if (!R || !R.urgencyOf) return "";
  const u = R.urgencyOf(r);
  return `${u.level} = ${u.points} pt${u.points === 1 ? "" : "s"} — ${R.urgencyReason(u)}`;
}

function paintConcerns() {
  const tabs = $q("#concernsTabs");
  const content = $q("#concernsContent");
  if (!content) return; // the user moved to another module

  const d = concernsData;
  if (tabs) {
    const counts = d ? { open: concernsOpenTickets().length, resolved: concernsResolvedTickets().length } : {};
    tabs.innerHTML = CONCERNS_TABS.map(([key, label]) => {
      const text = counts[key] !== undefined ? `${label} (${counts[key]})` : label;
      return `<button class="tab-btn ${concernsTab === key ? "active" : ""}" onclick="appSwitchConcernsTab('${key}')">${text}</button>`;
    }).join("");
  }

  // The e-mail templates do not come from the sheet: the editor stays on
  // screen whatever happens to the concerns data, and is mounted only once.
  const refreshBtn = $q("#concernsRefreshBtn");
  if (refreshBtn) refreshBtn.style.display = concernsTab === "templates" ? "none" : "";
  if (concernsTab === "templates") {
    if (!emailTplMounted) {
      emailTplMounted = true;
      renderEmailTemplates(content);
    }
    return;
  }
  emailTplMounted = false;

  if (concernsLoading) {
    content.innerHTML = `<div class="empty-state"><p>Loading concerns from Google Sheets…</p></div>`;
    return;
  }
  if (concernsError) {
    content.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">⚠️</div>
        <h3>Could not load the concerns</h3>
        <p>${escapeHtml(concernsError)}</p>
        <button class="btn-sm teal" style="margin-top:14px;" onclick="appRefreshConcerns()">Try again</button>
      </div>`;
    return;
  }
  if (!d) {
    content.innerHTML = `<div class="empty-state"><p>No data yet.</p></div>`;
    return;
  }

  const s = d.summary;
  const cards = [
    ["Total tickets", s.total, ""],
    ["Pending", s.pending, ""],
    ["Needs proof", s.needsInfo, ""],
    ["On-process", s.onProcess, ""],
    ["Resolved", s.resolved, ""],
    ["Overdue", s.overdue, s.overdue > 0 ? "alert" : ""],
    ...(s.flagged > 0 ? [["Flagged", s.flagged, "alert"]] : [])
  ];
  const notes = [];
  if (d.staffSource === "default") notes.push("staff list");
  if (d.handlersSource === "default") notes.push("handlers");
  const embedTab = CONCERNS_EMBED_TABS.includes(concernsTab);
  const cfg = d.config || {};
  const mode = cfg.actions
    ? (cfg.email ? `E-mail is sent from ${cfg.sender}` : "E-mail is not connected (GOOGLE_SENDER_EMAIL is missing)")
    : "View only — connect the Google service account to update tickets from here";
  const staffNotices = d.staffEmails > 0
    ? "New-ticket notices to assigned staff: on"
    : "New-ticket notices to assigned staff: off (the Staff tab has no Email column)";
  const problems = d.processing && Array.isArray(d.processing.errors) ? d.processing.errors : [];
  const notice = concernsNotice
    ? `<div class="concerns-notice ${concernsNotice.error ? "error" : ""}">${escapeHtml(concernsNotice.text)}</div>`
    : "";
  const body = concernsTab === "open" ? concernsOpenCard()
    : concernsTab === "resolved" ? concernsResolvedCard()
    : concernsTab === "report" ? concernsReportCard()
    : concernsTab === "form" ? concernsFormCard()
    : concernsKpiCard(concernsTab);
  content.innerHTML = `
    ${notice}
    ${embedTab || concernsTab === "report" ? "" : `
    <div class="kpi-row">
      ${cards.map(([label, value, cls]) => `
        <div class="kpi ${cls ? "kpi-" + cls : ""}">
          <div class="kpi-label">${label}</div>
          <div class="kpi-value">${value}</div>
        </div>`).join("")}
    </div>`}
    ${body}
    ${problems.length ? `<p class="hint concerns-meta concerns-problem">Could not e-mail ${problems.length} ticket(s): ${escapeHtml(problems.map(p => `${p.ticketId} (${p.error})`).join("; "))}</p>` : ""}
    <p class="hint concerns-meta">Source: Google Sheet, tab “${escapeHtml(d.responseSheet || "")}” · Last updated ${escapeHtml(concernsWhen(d.fetchedAt))} · ${escapeHtml(mode)} · ${escapeHtml(staffNotices)}${notes.length ? ` · Default ${notes.join(" and ")} (the sheet's Staff / Concern Categories tabs could not be read)` : ""}</p>
  `;
}

function concernsEmbedCard(title, src, openUrl, openLabel, note) {
  return `
    <div class="card">
      <div class="card-header">
        <h3>${escapeHtml(title)}</h3>
        <div class="card-actions">
          <a class="btn-sm" href="${escapeAttr(openUrl)}" target="_blank" rel="noopener noreferrer" title="Opens in a new tab">${escapeHtml(openLabel)}</a>
        </div>
      </div>
      <div class="card-body">
        ${note ? `<p class="hint" style="margin-bottom:10px;">${escapeHtml(note)}</p>` : ""}
        <iframe class="concerns-embed" src="${escapeAttr(src)}" loading="lazy" title="${escapeAttr(title)}" allow="fullscreen"></iframe>
      </div>
    </div>`;
}

function concernsFormCard() {
  const d = concernsData || {};
  const form = d.form || {};
  const viewUrl = form.viewUrl || STUDENT_CONCERNS.formUrl;
  if (form.public && form.embedUrl) {
    return concernsEmbedCard(
      "Submit a Concern",
      form.embedUrl,
      viewUrl,
      "Open in new tab",
      "Answers go straight to the Google Sheet and show up in this dashboard."
    );
  }
  return `
    <div class="card">
      <div class="card-header">
        <h3>Submit a Concern</h3>
        <div class="card-actions">
          <a class="btn-sm teal" href="${escapeAttr(viewUrl)}" target="_blank" rel="noopener noreferrer" title="Opens in a new tab">Open the form</a>
        </div>
      </div>
      <div class="card-body">
        <p class="hint">The Google Form asks for a Google sign-in, so it cannot be shown inside the system yet.</p>
        <ol class="concerns-steps">
          <li>Open the form in Google Forms (Edit).</li>
          <li>Set it to “Anyone with the link can respond” and remove the sign-in requirement.</li>
          <li>Press Refresh here — the form will appear inside this tab.</li>
        </ol>
        <p class="hint">Answers still go to the Google Sheet, and this dashboard reads them from there.</p>
      </div>
    </div>`;
}

function concernsSearchBox() {
  return `<input type="search" class="concerns-search" id="concernsSearch" placeholder="Search ticket, student, concern…" value="${escapeAttr(concernsSearch)}" oninput="appConcernsSearch(this.value)">`;
}

/* ---------- the three filters of the lists: Program / Batch, Concern Category, Attachment ---------- */

/* The value of the "Program / Batch" cell: "CFAS · Batch 11" */
function concernsProgramBatch(r) {
  const code = concernsProgramCode(r.program);
  const batch = String(r.batch || "").trim();
  return [code, batch ? "Batch " + batch : ""].filter(Boolean).join(" · ");
}

/* A ticket can name more than one category ("LMS, Certificate") */
function concernsCategories(r) {
  return String(r.concerns || "").split(",").map(v => v.trim()).filter(Boolean);
}

function concernsHasAttachment(r) {
  return !!(r.attachments && r.attachments.length);
}

function concernsFiltersActive() {
  return !!(concernsFilters.program || concernsFilters.category || concernsFilters.attachment);
}

/* What the three lists offer: every program (all its batches, then each
   batch), every category, and the attachment yes / no. Taken from all the
   tickets, so the choices are the same on the Open and the Resolved tab. */
function concernsFilterChoices() {
  const tickets = (concernsData && concernsData.tickets) || [];
  const programs = new Map(); // code -> Set of batches
  const categories = new Set();
  tickets.forEach(r => {
    const code = concernsProgramCode(r.program);
    const batch = String(r.batch || "").trim();
    if (code) {
      if (!programs.has(code)) programs.set(code, new Set());
      if (batch) programs.get(code).add(batch);
    }
    concernsCategories(r).forEach(c => categories.add(c));
  });
  return { programs, categories: Array.from(categories).sort((a, b) => a.localeCompare(b)) };
}

function concernsMatchesFilters(r) {
  const f = concernsFilters;
  if (f.program) {
    const code = concernsProgramCode(r.program);
    const batch = String(r.batch || "").trim();
    if (f.program.indexOf("pb:") === 0) {
      const rest = f.program.slice(3);
      const cut = rest.indexOf("|");
      if (code !== rest.slice(0, cut) || batch !== rest.slice(cut + 1)) return false;
    } else if (code !== f.program.slice(2)) return false;
  }
  if (f.category && concernsCategories(r).indexOf(f.category) === -1) return false;
  if (f.attachment === "with" && !concernsHasAttachment(r)) return false;
  if (f.attachment === "without" && concernsHasAttachment(r)) return false;
  return true;
}

function concernsFilterBar() {
  const { programs, categories } = concernsFilterChoices();
  const f = concernsFilters;
  const programOptions = [];
  programs.forEach((batches, code) => {
    const all = "p:" + code;
    programOptions.push(`<option value="${escapeAttr(all)}"${f.program === all ? " selected" : ""}>${escapeHtml(code)} (all batches)</option>`);
    Array.from(batches).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).forEach(batch => {
      const value = `pb:${code}|${batch}`;
      programOptions.push(`<option value="${escapeAttr(value)}"${f.program === value ? " selected" : ""}>${escapeHtml(code + " · Batch " + batch)}</option>`);
    });
  });
  const option = (value, label) => `<option value="${escapeAttr(value)}"${f.attachment === value ? " selected" : ""}>${label}</option>`;
  return `
    <div class="concerns-filters">
      <select class="concerns-select" id="concernsFilterProgram" aria-label="Filter by program or batch" onchange="appConcernsFilter('program', this.value)">
        <option value="">Program / Batch: all</option>
        ${programOptions.join("")}
      </select>
      <select class="concerns-select" id="concernsFilterCategory" aria-label="Filter by concern category" onchange="appConcernsFilter('category', this.value)">
        <option value="">Concern Category: all</option>
        ${categories.map(c => `<option value="${escapeAttr(c)}"${f.category === c ? " selected" : ""}>${escapeHtml(c)}</option>`).join("")}
      </select>
      <select class="concerns-select" id="concernsFilterAttachment" aria-label="Filter by attachment" onchange="appConcernsFilter('attachment', this.value)">
        <option value="">Attachment: all</option>
        ${option("with", "With attachment")}
        ${option("without", "Without attachment")}
      </select>
      ${concernsFiltersActive() ? `<button type="button" class="btn-sm" onclick="appConcernsClearFilters()">Clear filters</button>` : ""}
    </div>`;
}

function concernsFiltered(list) {
  const q = concernsSearch.trim().toLowerCase();
  return list.filter(r => {
    if (!concernsMatchesFilters(r)) return false;
    if (!q) return true;
    return [r.ticketId, r.student, r.email, r.phone, r.program, r.batch, r.concerns, r.description, r.handlers, r.status, r.resolvedBy]
      .concat(concernsSubCategories(r), (r.answers || []).map(a => `${a && a.label ? a.label : ""} ${a && a.value ? a.value : ""}`))
      .some(v => String(v || "").toLowerCase().includes(q));
  });
}

/* "Showing 3 of 12 open concerns." — only when a filter or the search narrows the list */
function concernsCountNote(rows, all, label) {
  return rows.length < all.length ? `<p class="hint concerns-count">Showing ${rows.length} of ${all.length} ${label}.</p>` : "";
}

/* What the student ticked under the category ("Cannot access quiz") */
function concernsSubCategories(r) {
  return (r.subCategories || []).map(v => String(v || "").trim()).filter(Boolean);
}

/* The other questions of the form that were answered: [{ label, value }] */
function concernsAnswers(r) {
  return (r.answers || []).filter(a => a && String(a.value || "").trim());
}

function concernsAnswerValue(value) {
  const v = String(value || "").trim();
  return /^https?:\/\/\S+$/i.test(v)
    ? `<a href="${escapeAttr(v)}" target="_blank" rel="noopener noreferrer">${escapeHtml(v)}</a>`
    : escapeHtml(v);
}

function concernsAnswersHtml(r) {
  return concernsAnswers(r)
    .map(a => `<div class="concerns-sub">${escapeHtml(a.label || "")}: ${concernsAnswerValue(a.value)}</div>`)
    .join("");
}

/* The same answers in two columns, for the ticket window */
function concernsAnswersGridHtml(r) {
  const list = concernsAnswers(r);
  if (!list.length) return "";
  return `<div class="concerns-answers">${list.map(a =>
    `<div class="concerns-answer"><span class="concerns-answer-label">${escapeHtml(a.label || "")}</span><span class="concerns-answer-value">${concernsAnswerValue(a.value)}</span></div>`
  ).join("")}</div>`;
}

/* "CFAS - CERTIFIED FUNDAMENTAL ACCOUNTING SPECIALIST" -> "CFAS" (the whole
   text when the program has no code) */
function concernsProgramCode(program) {
  const value = String(program || "").trim();
  const m = /^([A-Za-z0-9][A-Za-z0-9-]*)\s+-\s+\S/.exec(value);
  return m ? m[1] : value;
}

/* "2026-12-04 14:48" -> "Dec 4, 14:48" for the list */
function concernsShortWhen(value) {
  const text = String(value || "").trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2}))?/.exec(text);
  if (!m) return text;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[Number(m[2]) - 1]} ${Number(m[3])}${m[4] ? ", " + m[4] : ""}`;
}

function concernsCategoryCell(r) {
  const subs = concernsSubCategories(r);
  return `<strong>${escapeHtml(r.concerns || "—")}</strong>` +
    subs.map(s => `<div class="concerns-subcat">› ${escapeHtml(s)}</div>`).join("");
}

/* What the student wrote, or a clear note when the form was submitted without
   a description, followed by the other questions they answered */
/* The newest thing the student wrote on the proof page, without its timestamp */
function concernsLastStudentReply(value) {
  const lines = String(value || "").split("\n");
  const last = lines.filter(line => /^\[\d{4}-\d{2}-\d{2} /.test(line)).pop() || "";
  const body = last.replace(/^\[[^\]]*\]\s*/, "").trim();
  return body.length > 140 ? body.slice(0, 140) + "…" : body;
}

function concernsDescriptionCell(r) {
  const description = String(r.description || "").trim();
  const reply = concernsLastStudentReply(r.studentReply);
  return (description
    ? escapeHtml(description)
    : `<span class="concerns-none">No description given</span>`) + concernsAnswersHtml(r) +
    (reply ? `<div class="concerns-sub"><strong>Student message:</strong> ${escapeHtml(reply)}</div>` : "");
}

/* The button at the end of every row: opens the ticket window, where the
   staff actions are */
function concernsOpenButton(r) {
  return `<button type="button" class="btn-sm" onclick="appConcernsDetail('${escapeAttr(r.ticketId)}')">Manage</button>`;
}

function concernsOpenCard() {
  return `
    <div class="card">
      <div class="card-header">
        <h3>Open Concerns</h3>
        <div class="card-actions">${concernsSearchBox()}</div>
      </div>
      <div class="card-body concerns-table-wrap">
        <div id="concernsFilters">${concernsFilterBar()}</div>
        <div id="concernsList">${concernsOpenTable()}</div>
      </div>
    </div>`;
}

function concernsResolvedCard() {
  return `
    <div class="card">
      <div class="card-header">
        <h3>Resolved Concerns</h3>
        <div class="card-actions">${concernsSearchBox()}</div>
      </div>
      <div class="card-body concerns-table-wrap">
        <div id="concernsFilters">${concernsFilterBar()}</div>
        <div id="concernsList">${concernsResolvedTable()}</div>
      </div>
    </div>`;
}

/* inWindow: "View" first tries to show the file inside the ticket window
   (appConcernsPreview); what cannot be shown there opens in a new tab. */
function concernsLinks(list, inWindow) {
  const safe = (list || []).filter(u => /^https?:\/\//i.test(String(u || "")));
  if (!safe.length) return `<span class="concerns-sub">None</span>`;
  const click = inWindow ? ` onclick="return !appConcernsPreview(this.href)"` : "";
  return safe.map((u, i) =>
    `<a href="${escapeAttr(u)}" target="_blank" rel="noopener noreferrer"${click}>View${safe.length > 1 ? " " + (i + 1) : ""}</a>`
  ).join("<br>");
}

/* The id of a Google Drive file, from the kinds of link the form and the
   proof page produce (…/file/d/<id>/view, …?id=<id>) */
function concernsDriveFileId(url) {
  const m = /\/file\/d\/([A-Za-z0-9_-]{10,})/.exec(String(url || "")) || /[?&]id=([A-Za-z0-9_-]{10,})/.exec(String(url || ""));
  return m ? m[1] : "";
}

/* Shows an attachment inside the ticket window: Drive files through Drive's
   own preview, a direct picture link as it is. Returns false (and shows
   nothing) for a link that cannot be shown here, so it opens in a new tab. */
function appConcernsPreview(url) {
  const box = $q("#concernsPreview");
  const link = String(url || "");
  if (!box || !/^https?:\/\//i.test(link)) return false;
  const id = concernsDriveFileId(link);
  const picture = !id && /\.(png|jpe?g|gif|webp|bmp|svg)(?:[?#]|$)/i.test(link);
  if (!id && !picture) return false;
  const src = id ? `https://drive.google.com/file/d/${id}/preview` : link;
  box.innerHTML = `
    <div class="concerns-preview-head">
      <span>Attachment preview</span>
      <a href="${escapeAttr(link)}" target="_blank" rel="noopener noreferrer">Open in a new tab</a>
      <button type="button" class="btn-sm" onclick="appConcernsClosePreview()">Close</button>
    </div>
    ${picture
      ? `<img src="${escapeAttr(src)}" alt="Attachment">`
      : `<iframe src="${escapeAttr(src)}" title="Attachment preview" loading="lazy" allowfullscreen></iframe>`}
    <p class="hint">If the preview stays blank, the file is not shared with the link. Use "Open in a new tab".</p>`;
  box.hidden = false;
  if (box.scrollIntoView) box.scrollIntoView({ block: "nearest" });
  return true;
}

function appConcernsClosePreview() {
  const box = $q("#concernsPreview");
  if (!box) return;
  box.hidden = true;
  box.innerHTML = "";
}

/* A short message that pops up at the top of the page and goes away by itself */
function showToast(text, kind) {
  let host = $q("#toastHost");
  if (!host) {
    host = document.createElement("div");
    host.id = "toastHost";
    host.className = "toast-host";
    document.body.appendChild(host);
  }
  const item = document.createElement("div");
  item.className = "toast" + (kind === "error" ? " error" : "");
  item.setAttribute("role", "status");
  item.textContent = String(text || "");
  const close = document.createElement("button");
  close.type = "button";
  close.className = "toast-close";
  close.textContent = "\u00d7";
  close.onclick = () => { if (item.remove) item.remove(); };
  item.appendChild(close);
  host.appendChild(item);
  setTimeout(() => { if (item.remove) item.remove(); }, kind === "error" ? 12000 : 7000);
}

function concernsTicketButton(r) {
  return `<button type="button" class="concerns-link" onclick="appConcernsDetail('${escapeAttr(r.ticketId)}')">${escapeHtml(r.ticketId)}</button>`;
}

/* What the system noticed when the ticket was created: the same concern sent
   again by the same e-mail address, or a flood of tickets from it. */
function concernsFlagHtml(r) {
  const flag = r && r.duplicateCheck ? String(r.duplicateCheck) : "";
  if (!flag) return "";
  return `<div class="concerns-flag${/^possible spam/i.test(flag) ? " spam" : ""}">${escapeHtml(flag)}</div>`;
}

function concernsOpenTable() {
  const all = concernsOpenTickets();
  const rows = concernsFiltered(all);
  if (!rows.length) {
    return `<p class="hint">${all.length ? (concernsFiltersActive() ? "No open concern matches the filters." : "No open concern matches the search.") : "No open concerns."}</p>`;
  }
  return `
    ${concernsCountNote(rows, all, "open concerns")}
    <table class="concerns-table">
      <thead><tr>
        <th>Ticket</th><th>Student &amp; Contact</th><th>Program / Batch</th><th>Concern Category</th>
        <th>Description</th><th>Attachment</th><th>Target Date</th><th>Status</th><th>Can be handled by</th><th>Action</th>
      </tr></thead>
      <tbody>
        ${rows.map(r => `
          <tr>
            <td class="concerns-nowrap"><strong>${concernsTicketButton(r)}</strong><div class="concerns-sub">${escapeHtml(concernsShortWhen(r.submitted) || "—")}</div>${concernsFlagHtml(r)}</td>
            <td><strong>${escapeHtml(r.student || "—")}</strong>${r.phone ? `<div class="concerns-sub">${escapeHtml(r.phone)}</div>` : ""}${r.email ? `<div class="concerns-sub">${escapeHtml(r.email)}</div>` : ""}</td>
            <td class="concerns-nowrap" title="${escapeAttr(r.program || "")}">${escapeHtml(concernsProgramCode(r.program) || "—")}${r.batch ? `<div class="concerns-sub">Batch ${escapeHtml(r.batch)}</div>` : ""}</td>
            <td>${concernsCategoryCell(r)}</td>
            <td class="concerns-desc">${concernsDescriptionCell(r)}</td>
            <td>${concernsLinks(r.attachments)}</td>
            <td class="concerns-nowrap ${r.overdue ? "concerns-overdue" : ""}">${escapeHtml(concernsShortWhen(r.targetDate) || "—")}${r.overdue ? " (overdue)" : ""}${r.processingTime ? `<div class="concerns-sub">${escapeHtml(concernsProcessingLabel(r.processingTime))}</div>` : ""}</td>
            <td><span class="badge ${concernsStatusClass(r.status)}">${escapeHtml(r.status)}</span></td>
            <td>${escapeHtml(r.handlers || "—")}</td>
            <td class="concerns-nowrap">${concernsOpenButton(r)}</td>
          </tr>`).join("")}
      </tbody>
    </table>`;
}

function concernsResolvedTable() {
  const all = concernsResolvedTickets();
  const rows = concernsFiltered(all);
  if (!rows.length) {
    return `<p class="hint">${all.length ? (concernsFiltersActive() ? "No resolved concern matches the filters." : "No resolved concern matches the search.") : "No resolved concerns yet."}</p>`;
  }
  return `
    ${concernsCountNote(rows, all, "resolved concerns")}
    <table class="concerns-table">
      <thead><tr>
        <th>Ticket</th><th>Student</th><th>Concern Category</th><th>Resolved By</th>
        <th>Resolved At</th><th>Complexity</th><th>On time</th><th>Days</th><th>Action</th>
      </tr></thead>
      <tbody>
        ${rows.map(r => `
          <tr>
            <td class="concerns-nowrap"><strong>${concernsTicketButton(r)}</strong><div class="concerns-sub">${escapeHtml(concernsShortWhen(r.submitted) || "—")}</div>${concernsFlagHtml(r)}</td>
            <td><strong>${escapeHtml(r.student || "—")}</strong>${r.email ? `<div class="concerns-sub">${escapeHtml(r.email)}</div>` : ""}</td>
            <td>${concernsCategoryCell(r)}</td>
            <td>${escapeHtml(r.resolvedBy || "—")}</td>
            <td class="concerns-nowrap">${escapeHtml(concernsShortWhen(r.resolvedAt) || "—")}</td>
            <td>${escapeHtml(r.complexity || "—")}</td>
            <td>${r.onTime === null ? "—" : r.onTime ? "Yes" : "No"}</td>
            <td>${r.daysToResolve === null ? "—" : escapeHtml(r.daysToResolve)}</td>
            <td class="concerns-nowrap">${concernsOpenButton(r)}</td>
          </tr>`).join("")}
      </tbody>
    </table>`;
}

function concernsKpiCard(tab) {
  const d = concernsData;
  const rows = (d && d.kpi && d.kpi[tab === "all" ? "allTime" : tab]) || [];
  const period = d && d.periods ? d.periods[tab] : "";
  return `
    <div class="card">
      <div class="card-header">
        <h3>${CONCERNS_KPI_TITLES[tab] || "KPI"}${period ? `<span class="concerns-period">${escapeHtml(period)}</span>` : ""}</h3>
      </div>
      <div class="card-body concerns-table-wrap">
        ${rows.length ? `
        <table>
          <thead><tr><th>Staff</th><th>Resolved</th><th>Shared</th><th>Low</th><th>Medium</th><th>High</th><th>Complexity pts</th><th>On time</th><th>Avg. days</th></tr></thead>
          <tbody>
            ${rows.map(r => `<tr><td><strong>${escapeHtml(r[0])}</strong></td>${r.slice(1).map(c => `<td>${escapeHtml(c === "" || c === null ? "—" : c)}</td>`).join("")}</tr>`).join("")}
          </tbody>
        </table>` : `<p class="hint">No staff listed yet.</p>`}
        <p class="hint" style="margin-top:10px;">Complexity points: Low = 1, Medium = 2, High = 3. A ticket counts in the period when it was resolved. A ticket resolved by several staff is counted for each of them (Shared), and its complexity points are divided equally. For urgency points and a date range, open the Report tab.</p>
      </div>
    </div>`;
}

/* ---------- Report: the KPI per staff and a PDF summary for a chosen period ----------
   The numbers come from js/concernsReport.js, which also writes the PDF
   (js/pdf.js). A resolved ticket counts in the period when it was resolved;
   an open ticket when it was submitted. */

function concernsReportRangeNow() {
  if (!concernsReportRange) concernsReportRange = window.ConcernsReport.monthRange(new Date());
  return concernsReportRange;
}

function concernsReportRangeValid() {
  const r = concernsReportRangeNow();
  return !(r.from && r.to && r.from > r.to);
}

function concernsReportModel() {
  const d = concernsData || {};
  return window.ConcernsReport.build(d.tickets || [], d.staff || [], concernsReportRangeNow());
}

function concernsReportFileName(range) {
  const part = [range.from, range.to].filter(Boolean).join("_to_") || "all-dates";
  return `ACTI-Student-Concerns-Report_${part}.pdf`;
}

function concernsReportCard() {
  const r = concernsReportRangeNow();
  const R = window.ConcernsReport;
  return `
    <div class="card">
      <div class="card-header">
        <h3>Summary Report<span class="concerns-period" id="concernsReportPeriod">${escapeHtml(R.rangeLabel(r.from, r.to))}</span></h3>
        <div class="card-actions concerns-report-range">
          <label class="concerns-range-label" for="concernsReportFrom">From</label>
          <input type="date" class="concerns-date" id="concernsReportFrom" value="${escapeAttr(r.from)}" onchange="appConcernsReportRange('from', this.value)">
          <label class="concerns-range-label" for="concernsReportTo">To</label>
          <input type="date" class="concerns-date" id="concernsReportTo" value="${escapeAttr(r.to)}" onchange="appConcernsReportRange('to', this.value)">
          <button type="button" class="btn-sm" onclick="appConcernsReportMonth()">This month</button>
          <button type="button" class="btn-sm teal" id="concernsReportPdf" onclick="appConcernsDownloadReport()"${concernsReportRangeValid() ? "" : " disabled"}>Download PDF</button>
        </div>
      </div>
      <div class="card-body concerns-table-wrap" id="concernsReportBody">${concernsReportBodyHtml()}</div>
    </div>`;
}

function concernsReportBodyHtml() {
  if (!concernsReportRangeValid()) {
    return `<p class="hint">The start date is after the end date. Choose the dates again.</p>`;
  }
  const R = window.ConcernsReport;
  const report = concernsReportModel();
  const c = report.counts;
  const tiles = [
    ["Resolved", c.resolved], ["On-Process", c.onProcess], ["Needs proof", c.needsInfo], ["Pending", c.pending], ["Total", c.total]
  ];
  const openTable = rows => !rows.length ? `<p class="hint">None.</p>` : `
    <table class="concerns-table">
      <thead><tr><th>Ticket</th><th>Submitted</th><th>Student</th><th>Concern Category</th><th>Admin (can be handled by)</th></tr></thead>
      <tbody>
        ${rows.map(r => `
          <tr>
            <td class="concerns-nowrap"><strong>${concernsTicketButton(r)}</strong></td>
            <td class="concerns-nowrap">${escapeHtml(R.shortDate(r.submitted, true) || "—")}</td>
            <td><strong>${escapeHtml(r.student || "—")}</strong></td>
            <td>${escapeHtml(r.category || "—")}</td>
            <td>${escapeHtml(r.admin || "Not set")}</td>
          </tr>`).join("")}
      </tbody>
    </table>`;
  const section = (title, html) => `<h4 class="concerns-report-section">${escapeHtml(title)}</h4>${html}`;
  const resolved = report.groups.resolved;
  return `
    <div class="kpi-row">
      ${tiles.map(([label, value]) => `
        <div class="kpi">
          <div class="kpi-label">${label}</div>
          <div class="kpi-value">${value}</div>
        </div>`).join("")}
    </div>
    ${section("KPI per staff", `
    <table class="concerns-table">
      <thead><tr><th>Staff</th><th>Demands</th><th>Shared</th><th>Complexity pts</th><th>Urgency pts</th><th>KPI indicator</th></tr></thead>
      <tbody>
        ${report.kpi.map(r => `
          <tr>
            <td><strong>${escapeHtml(r.name)}</strong></td>
            <td>${r.resolved}</td><td>${r.shared}</td><td>${r.complexity}</td><td>${r.urgency}</td><td><strong>${r.indicator}</strong></td>
          </tr>`).join("")}
        <tr class="concerns-report-total">
          <td><strong>Total</strong></td>
          <td>${report.totals.resolved}</td><td>${report.totals.shared}</td><td>${report.totals.complexity}</td><td>${report.totals.urgency}</td><td><strong>${report.totals.indicator}</strong></td>
        </tr>
      </tbody>
    </table>
    ${R.methodLines(report).map(line => `<p class="hint concerns-report-note">${escapeHtml(line)}</p>`).join("")}`)}
    ${section("By concern category", !report.categories.length ? `<p class="hint">No concern was resolved in this period.</p>` : `
    <table class="concerns-table">
      <thead><tr><th>Concern category</th><th>Resolved</th><th>On time</th><th>Avg. days</th><th>Pts</th><th>High-yield</th><th>Resolved by</th></tr></thead>
      <tbody>
        ${report.categories.map(c => `
          <tr>
            <td><strong>${escapeHtml(c.category)}</strong></td>
            <td>${c.resolved}</td><td>${c.onTime}</td><td>${c.avgDays === "" ? "—" : c.avgDays}</td><td><strong>${c.points}</strong></td>
            <td>${c.highYield ? "Yes" : "—"}</td>
            <td>${escapeHtml(c.staff || "—")}</td>
          </tr>`).join("")}
      </tbody>
    </table>
    <p class="hint concerns-report-note">High-yield categories (LMS, exams, enrollment, certificate, IDs) are the ones that demand urgency and immediate action; they are usually resolved by more than one staff.</p>`)}
    ${section(`Resolved concerns (${c.resolved})`, !resolved.length ? `<p class="hint">No concern was resolved in this period.</p>` : `
    <table class="concerns-table">
      <thead><tr><th>Ticket</th><th>Resolved</th><th>Student</th><th>Concern Category</th><th>Complexity</th><th>Urgency</th><th>Admin</th><th>Pts</th></tr></thead>
      <tbody>
        ${resolved.map(r => `
          <tr>
            <td class="concerns-nowrap"><strong>${concernsTicketButton(r)}</strong></td>
            <td class="concerns-nowrap">${escapeHtml(R.shortDate(r.resolvedAt, true) || "—")}</td>
            <td><strong>${escapeHtml(r.student || "—")}</strong></td>
            <td>${escapeHtml(r.category || "—")}</td>
            <td>${escapeHtml(r.complexity)} = ${r.complexityPoints}</td>
            <td>${escapeHtml(R.urgencyLabel(r))}<div class="concerns-sub">${escapeHtml(R.urgencyReason(r))}</div></td>
            <td>${escapeHtml(r.resolvedBy || R.NOT_RECORDED)}</td>
            <td><strong>${r.points}</strong></td>
          </tr>`).join("")}
      </tbody>
    </table>`)}
    ${section(`On-Process concerns (${c.onProcess})`, openTable(report.groups.onProcess))}
    ${section(`Needs More Proof / Details (${c.needsInfo})`, openTable(report.groups.needsInfo))}
    ${section(`Pending concerns (${c.pending})`, openTable(report.groups.pending))}
    ${c.otherOpen ? section(`Open concerns submitted outside this period (${c.otherOpen})`, openTable(report.groups.otherOpen)) : ""}
    <p class="hint concerns-meta">A resolved concern counts in the period when it was resolved; an open concern when it was submitted. The admin of an open concern is the category's “Can be handled by”.</p>`;
}

/* Only the tables are redrawn: the date boxes keep the keyboard focus */
function repaintConcernsReport() {
  const R = window.ConcernsReport;
  const r = concernsReportRangeNow();
  const body = $q("#concernsReportBody");
  if (body) body.innerHTML = concernsReportBodyHtml();
  const label = $q("#concernsReportPeriod");
  if (label) label.textContent = R.rangeLabel(r.from, r.to);
  const btn = $q("#concernsReportPdf");
  if (btn) btn.disabled = !concernsReportRangeValid();
}

function appConcernsReportRange(which, value) {
  if (which !== "from" && which !== "to") return;
  concernsReportRangeNow()[which] = /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) ? String(value) : "";
  repaintConcernsReport();
}

function appConcernsReportMonth() {
  concernsReportRange = window.ConcernsReport.monthRange(new Date());
  const from = $q("#concernsReportFrom");
  const to = $q("#concernsReportTo");
  if (from) from.value = concernsReportRange.from;
  if (to) to.value = concernsReportRange.to;
  repaintConcernsReport();
}

function appConcernsDownloadReport() {
  if (!concernsReportRangeValid()) return;
  try {
    const report = concernsReportModel();
    const who = currentUser && currentUser.name ? currentUser.name : "";
    const bytes = window.ConcernsReport.toPdf(report, window.MiniPDF, { preparedBy: who });
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    const name = concernsReportFileName(report.range);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    concernsNotice = { text: `Report downloaded: ${name}`, error: false };
  } catch (e) {
    concernsNotice = { text: `Could not create the PDF: ${(e && e.message) || e}`, error: true };
  }
  paintConcerns();
}

/* ---------- files on a ticket: upload, replace, remove ---------- */

function concernsAttachmentItems(r) {
  const items = [];
  const add = (list, kind) => (Array.isArray(list) ? list : []).forEach(url => {
    if (/^https?:\/\//i.test(String(url || ""))) items.push({ url: String(url), kind });
  });
  add(r.attachments, "From the form");
  add(r.additionalProof, "Proof from the student");
  add(r.resolutionAttachment ? [r.resolutionAttachment] : [], "Attached when resolved");
  add(r.staffAttachments, "Uploaded by staff");
  return items;
}

function concernsAttachmentsHtml(r, d) {
  const cfg = (d && d.config) || {};
  if (!cfg.actions) return "";
  const id = escapeAttr(r.ticketId);
  const items = concernsAttachmentItems(r);
  const row = item => `
          <div class="concerns-att-row">
            <span class="concerns-att-kind">${escapeHtml(item.kind)}</span>
            <a href="${escapeAttr(item.url)}" target="_blank" rel="noopener noreferrer" onclick="return !appConcernsPreview(this.href)">View</a>
            <button type="button" class="btn-sm" data-ticket="${id}" data-url="${escapeAttr(item.url)}" onclick="appConcernsAttachPick(this.dataset.ticket, this.dataset.url)">Replace</button>
            <button type="button" class="btn-sm" data-ticket="${id}" data-url="${escapeAttr(item.url)}" onclick="appConcernsAttachRemove(this.dataset.ticket, this.dataset.url)">Remove</button>
          </div>`;
  return `
        <div class="concerns-attachments" id="concernsAttachments">
          <h4>Files on this ticket</h4>
          ${items.length ? items.map(row).join("") : `<p class="hint">No file yet.</p>`}
          <div class="concerns-att-actions">
            <input type="file" id="concernsAttachFile" accept="${CONCERNS_UPLOAD_ACCEPT}" hidden onchange="appConcernsAttachUpload()">
            <button type="button" class="btn-sm teal" data-ticket="${id}" onclick="appConcernsAttachPick(this.dataset.ticket, '')">Upload a file</button>
            <span class="hint">Up to 25 MB: ${CONCERNS_UPLOAD_TYPES}. A file you upload is kept with the ticket; it is not e-mailed to the student.</span>
          </div>
          <div class="concerns-action-status" id="concernsAttachStatus"></div>
        </div>`;
}

/* What the file that is being picked is for: a new file, or a replacement */
let concernsAttachTarget = { ticketId: "", replaceUrl: "" };

function appConcernsAttachPick(ticketId, replaceUrl) {
  if (concernsBusy) return;
  concernsAttachTarget = { ticketId: String(ticketId || ""), replaceUrl: String(replaceUrl || "") };
  const input = $q("#concernsAttachFile");
  const status = $q("#concernsAttachStatus");
  if (status) { status.textContent = ""; status.className = "concerns-action-status"; }
  if (!input) return;
  input.value = "";
  if (input.click) input.click();
}

async function appConcernsAttachUpload() {
  const input = $q("#concernsAttachFile");
  const file = input && input.files ? input.files[0] : null;
  if (!file || concernsBusy) return;
  const target = concernsAttachTarget || { ticketId: "", replaceUrl: "" };
  const status = $q("#concernsAttachStatus");
  const setStatus = (message, isError) => {
    if (!status) return;
    status.textContent = message;
    status.className = "concerns-action-status" + (isError ? " error" : "");
  };
  if (file.size > CONCERNS_UPLOAD_MAX_BYTES) { setStatus("The file is larger than 25 MB. Choose a smaller one.", true); return; }
  concernsBusy = true;
  setStatus("Uploading…");
  try {
    const res = await concernsUploadFile(target.ticketId, file, { slot: "staff", replaceUrl: target.replaceUrl },
      pct => setStatus(`Uploading… ${pct}%`));
    concernsBusy = false;
    await loadConcerns(true);
    const overlay = $q(".modal-overlay");
    if (overlay) overlay.remove();
    appConcernsDetail(target.ticketId);
    showToast(res && res.replaced ? "The file was replaced." : "The file was uploaded.", "ok");
  } catch (e) {
    concernsBusy = false;
    setStatus((e && e.message) || "The file could not be uploaded.", true);
  }
}

async function appConcernsAttachRemove(ticketId, url) {
  if (concernsBusy) return;
  const status = $q("#concernsAttachStatus");
  const setStatus = (message, isError) => {
    if (!status) return;
    status.textContent = message;
    status.className = "concerns-action-status" + (isError ? " error" : "");
  };
  if (!confirm("Remove this file from the ticket? This cannot be undone.")) return;
  concernsBusy = true;
  setStatus("Removing…");
  try {
    const res = await api.concernsAction({ action: "attach_remove", ticketId, url });
    concernsBusy = false;
    await loadConcerns(true);
    const overlay = $q(".modal-overlay");
    if (overlay) overlay.remove();
    appConcernsDetail(ticketId);
    showToast(res && res.driveDeleted
      ? "The file was removed."
      : "The file was removed from the ticket. It could not be deleted from Drive: " + ((res && res.driveError) || "no permission"),
    res && res.driveDeleted ? "ok" : "error");
  } catch (e) {
    concernsBusy = false;
    setStatus((e && e.message) || "The file could not be removed.", true);
  }
}

function appConcernsDetail(ticketId) {
  const d = concernsData;
  const r = d && d.tickets.find(t => t.ticketId === ticketId);
  if (!r) return;
  const row = (label, value, wide) => value ? `<div class="field${wide ? " wide" : ""}"><label>${label}</label><div class="concerns-detail-value">${value}</div></div>` : "";
  const mod = document.createElement("div");
  mod.className = "modal-overlay";
  mod.innerHTML = `
    <div class="modal concerns-modal">
      <div class="modal-header">
        <div class="concerns-modal-title"><h3>${escapeHtml(r.ticketId)}</h3><span class="badge ${concernsStatusClass(r.status)}">${escapeHtml(r.status)}</span></div>
        <button class="btn-close" onclick="this.closest('.modal-overlay').remove()">&times;</button>
      </div>
      <div class="modal-body">
        ${r.duplicateCheck ? `<div class="concerns-flag-note${/^possible spam/i.test(r.duplicateCheck) ? " spam" : ""}">${escapeHtml(r.duplicateCheck)}</div>` : ""}
        <div class="concerns-detail-grid">
          ${row("Concern Category", escapeHtml(r.concerns || "—"))}
          ${row("Sub-category", escapeHtml(concernsSubCategories(r).join(" · ")))}
          ${row("Description", escapeHtml(r.description || "—"), true)}
          ${row("Other details from the form", concernsAnswersGridHtml(r), true)}
          ${row("Attachment", concernsLinks(r.attachments, true))}
          ${row("Can be handled by", escapeHtml(r.handlers || "—"))}
          ${row("Student", escapeHtml(r.student || "—"))}
          ${row("Email", escapeHtml(r.email || "—"))}
          ${row("Phone", escapeHtml(r.phone || "—"))}
          ${row("Program / Batch", escapeHtml([r.program, r.batch ? "Batch " + r.batch : ""].filter(Boolean).join(" · ") || "—"))}
          ${row("Submitted", escapeHtml(r.submitted || "—"))}
          ${row("Target Date", escapeHtml((r.targetDate || "—") + (r.overdue ? " (overdue)" : "")))}
          ${row("Processing Time", escapeHtml(r.processingTime ? concernsProcessingLabel(r.processingTime) : "—"))}
          ${row("Urgency (system)", escapeHtml(concernsUrgencyText(r)))}
          ${row("Status Updated", r.statusUpdated ? escapeHtml(r.statusUpdated) : "")}
          ${row("Last Email Sent", r.lastEmailSent ? escapeHtml(r.lastEmailSent) : "")}
          ${row("Overdue Notice Sent", r.overdueNotified ? escapeHtml(r.overdueNotified) : "")}
          ${row("Duplicate Check", r.duplicateCheck ? escapeHtml(r.duplicateCheck) : "")}
          ${row("Message to Student", r.message ? escapeHtml(r.message) : "", true)}
          ${row("Message from Student", r.studentReply ? escapeHtml(r.studentReply) : "", true)}
          ${row("Additional Proof", r.additionalProof && r.additionalProof.length ? concernsLinks(r.additionalProof, true) : "")}
          ${row("Proof Received", r.proofReceived ? escapeHtml(r.proofReceived) : "")}
          ${row("Resolved By", r.resolvedBy ? escapeHtml(r.resolvedBy) : "")}
          ${row("Resolved At", r.resolvedAt ? escapeHtml(r.resolvedAt) : "")}
          ${row("Complexity", r.complexity ? escapeHtml(r.complexity) : "")}
          ${row("On time", r.onTime === null ? "" : r.onTime ? "Yes" : "No")}
          ${row("Days to resolve", r.daysToResolve === null ? "" : escapeHtml(r.daysToResolve))}
        </div>
        <div class="concerns-preview" id="concernsPreview" hidden></div>
        ${concernsAttachmentsHtml(r, d)}
        ${concernsActionsHtml(r, d)}
      </div>
      <div class="modal-footer">
        <button class="btn-sm teal" onclick="this.closest('.modal-overlay').remove()">Close</button>
      </div>
    </div>
  `;
  $q("#modals").appendChild(mod);
}

/* ---------- staff actions ---------- */

function concernsDefaultResolver(r, staff) {
  const names = staff || [];
  const find = (value) => names.find(n => String(n).toLowerCase() === String(value || "").toLowerCase()) || "";
  const mine = typeof currentUser !== "undefined" && currentUser ? currentUser.name : "";
  return find(r.resolvedBy) || find(mine);
}

/* Files: up to 25 MB. A file of up to 3 MB is sent in the request itself; a
   bigger one is opened as an upload and sent in parts. */
const CONCERNS_UPLOAD_MAX_BYTES = 25 * 1024 * 1024;
const CONCERNS_UPLOAD_INLINE_BYTES = 3 * 1024 * 1024;
const CONCERNS_UPLOAD_CHUNK_BYTES = 2 * 1024 * 1024;
const CONCERNS_UPLOAD_ACCEPT = "image/*,video/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx";
const CONCERNS_UPLOAD_TYPES = "photos, videos, PDF, Word, Excel or PowerPoint";

/* Who is ticked as a resolver of the ticket that is open. Several people can
   share a resolution; the KPI points are divided equally among them. */
let concernsResolverPicked = [];

function appConcernsResolverToggle(name, checked) {
  const value = String(name || "").trim();
  if (!value) return;
  const at = concernsResolverPicked.findIndex(n => n.toLowerCase() === value.toLowerCase());
  if (checked && at === -1) concernsResolverPicked.push(value);
  if (!checked && at !== -1) concernsResolverPicked.splice(at, 1);
}

function concernsActionsHtml(r, d) {
  const cfg = (d && d.config) || {};
  if (!cfg.actions) {
    return `<p class="hint" style="margin-top:12px;">View only. Update this ticket in the Google Sheet, or connect the Google service account to resolve tickets and e-mail students from here.</p>`;
  }
  const id = escapeAttr(r.ticketId); // only ever placed in an HTML attribute
  const call = (action) => `appConcernsAction(this.dataset.ticket,'${action}')`;
  const resolved = r.status === "Resolved";
  const staff = (d && d.staff) || [];
  const picked = concernsDefaultResolver(r, staff);
  concernsResolverPicked = picked ? [picked] : [];
  const resolvers = staff.map(name =>
    `<label class="concerns-check"><input type="checkbox" value="${escapeAttr(name)}"${name === picked ? " checked" : ""} onchange="appConcernsResolverToggle(this.value, this.checked)"> ${escapeHtml(name)}</label>`
  ).join("");
  return `
    <div class="concerns-actions" id="concernsActions">
      <div class="concerns-action-buttons">
        ${resolved ? "" : `
        <button class="btn-sm" onclick="appConcernsConfirm('on_process')">On-Process</button>
        <button class="btn-sm" onclick="appConcernsConfirm('needs_more')">Needs More Proof</button>
        <button class="btn-sm teal" onclick="appConcernsConfirm('resolve')">Resolve</button>`}
      </div>
      ${resolved ? "" : `
      <div class="concerns-confirm" id="concernsConfirm" hidden>
        <p class="concerns-confirm-text"><strong>Are you sure?</strong> <span id="concernsConfirmText"></span></p>
        <div class="concerns-action-buttons">
          <button class="btn-sm teal" onclick="appConcernsConfirmAnswer(true)">Yes</button>
          <button class="btn-sm" onclick="appConcernsConfirmAnswer(false)">No</button>
        </div>
      </div>
      <div class="concerns-action-form" id="concernsFormOnProcess" hidden>
        <div class="field">
          <label>Message to the student (optional)</label>
          <textarea id="concernsOnProcessMessage" placeholder="e.g. Your LMS access is fixed. The certificate request is still in progress."></textarea>
        </div>
        <p class="hint">The student gets an “On-Process” e-mail with this message. Leave it empty to send the update without one.</p>
        <div class="concerns-action-buttons">
          <button class="btn-sm teal" data-ticket="${id}" onclick="${call("on_process")}">Mark On-Process and send e-mail</button>
        </div>
      </div>
      <div class="concerns-action-form" id="concernsFormNeeds" hidden>
        <div class="field">
          <label>What does the student need to send?</label>
          <textarea id="concernsNeedsMessage" placeholder="e.g. Please upload a photo of your receipt and a photo of your ID."></textarea>
        </div>
        <p class="hint">The student gets an e-mail with this message and a private link where they can upload a photo, video or PDF. The ticket waits for their reply.</p>
        <div class="concerns-action-buttons">
          <button class="btn-sm teal" data-ticket="${id}" onclick="${call("needs_more")}">Send e-mail with upload link</button>
        </div>
      </div>
      <div class="concerns-action-form" id="concernsFormResolve" hidden>
        <div class="form-grid">
          <div class="field">
            <label>Resolved by</label>
            <div class="concerns-resolvers" id="concernsResolvedBy">${resolvers}</div>
            <input type="text" id="concernsResolvedByOther" placeholder="Other staff (separate names with commas)" style="margin-top:6px;">
            <p class="hint">Tick everyone who helped. The KPI points are divided equally among them.</p>
          </div>
          <div class="field">
            <label>Complexity</label>
            <select id="concernsComplexity">
              <option>Low</option><option selected>Medium</option><option>High</option>
            </select>
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label>Message to the student (optional)</label>
            <textarea id="concernsResolveMessage" placeholder="e.g. Your certificate has been released."></textarea>
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label>File to attach to the e-mail (optional, up to 25 MB)</label>
            <input type="file" id="concernsResolvePicture" accept="${CONCERNS_UPLOAD_ACCEPT}" onchange="appConcernsResolveFile(this)">
            <div class="concerns-file-info" id="concernsResolveFileInfo" hidden>
              <span id="concernsResolveFileName"></span>
              <button type="button" class="btn-sm" onclick="appConcernsResolveFileClear()">Remove the chosen file</button>
            </div>
          </div>
        </div>
        <p class="hint">The student gets a “Resolved” e-mail. A file of up to 3 MB is attached to that e-mail; a bigger file is kept in the Drive proofs folder and sent as a link. Photos, videos, PDF, Word, Excel and PowerPoint are accepted.</p>
        <div class="concerns-action-buttons">
          <button class="btn-sm teal" data-ticket="${id}" onclick="${call("resolve")}">Resolve and send e-mail</button>
        </div>
      </div>`}
      <div class="concerns-action-status" id="concernsActionStatus"></div>
    </div>`;
}

/* The three status buttons ask first: "Are you sure?" Yes / No.
   "Yes" opens the form for that status, "No" closes everything again.
   Nothing reaches the server until the form's own button is clicked. */
const CONCERNS_ACTION_NAMES = { on_process: "On-Process", needs_more: "Needs More Proof", resolve: "Resolve" };
let concernsPendingAction = "";

function appConcernsConfirm(which) {
  if (concernsBusy || !CONCERNS_ACTION_NAMES[which]) return;
  const box = $q("#concernsConfirm");
  if (!box) return;
  concernsPendingAction = which;
  const text = $q("#concernsConfirmText");
  if (text) text.textContent = `This ticket will be set to “${CONCERNS_ACTION_NAMES[which]}” and the student will be e-mailed.`;
  box.hidden = false;
  appConcernsShowForm(""); // the forms wait for "Yes"
}

function appConcernsConfirmAnswer(yes) {
  const which = concernsPendingAction;
  concernsPendingAction = "";
  const box = $q("#concernsConfirm");
  if (box) box.hidden = true;
  appConcernsShowForm(yes ? which : "");
}

function appConcernsShowForm(which) {
  const onProcess = $q("#concernsFormOnProcess");
  const needs = $q("#concernsFormNeeds");
  const resolve = $q("#concernsFormResolve");
  const status = $q("#concernsActionStatus");
  if (status) status.textContent = "";
  if (onProcess) onProcess.hidden = which !== "on_process";
  if (needs) needs.hidden = which !== "needs_more";
  if (resolve) resolve.hidden = which !== "resolve";
}

/* The file chosen in the Resolve form: its name and size, and a way to clear it */
function appConcernsResolveFile(input) {
  const info = $q("#concernsResolveFileInfo");
  const name = $q("#concernsResolveFileName");
  const status = $q("#concernsActionStatus");
  const file = input && input.files ? input.files[0] : null;
  if (!file) { if (info) info.hidden = true; return; }
  if (file.size > CONCERNS_UPLOAD_MAX_BYTES) {
    input.value = "";
    if (info) info.hidden = true;
    if (status) { status.textContent = "The file is larger than 25 MB. Choose a smaller one."; status.className = "concerns-action-status error"; }
    return;
  }
  if (name) name.textContent = `${file.name} (${concernsFileSize(file.size)})`;
  if (info) info.hidden = false;
  if (status) { status.textContent = ""; status.className = "concerns-action-status"; }
}

function appConcernsResolveFileClear() {
  const input = $q("#concernsResolvePicture");
  const info = $q("#concernsResolveFileInfo");
  if (input) input.value = "";
  if (info) info.hidden = true;
}

function concernsFileSize(bytes) {
  const size = Number(bytes) || 0;
  return size >= 1024 * 1024 ? `${(size / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`;
}

function concernsReadFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, type: file.type, data: String(reader.result || "") });
    reader.onerror = () => reject(new Error("The file could not be read."));
    reader.readAsDataURL(file);
  });
}

function concernsReadPart(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || "").replace(/^data:[^;]*;base64,/, ""));
    reader.onerror = () => reject(new Error("The file could not be read."));
    reader.readAsDataURL(blob);
  });
}

/* Uploads a file of any size in parts and returns the server's last answer:
   { file: { id, url, name }, fileToken } (with pending: the sheet is not
   written) or { ok, done, replaced, driveDeleted, driveError } (the file was
   added to the ticket, or replaced another one). */
async function concernsUploadFile(ticketId, file, options, onProgress) {
  const opts = options || {};
  const started = await api.concernsAction({
    action: "attach_start",
    ticketId,
    slot: opts.slot || "staff",
    replaceUrl: opts.replaceUrl || "",
    pending: !!opts.pending,
    name: file.name,
    type: file.type,
    size: file.size
  });
  const step = started.chunkSize || CONCERNS_UPLOAD_CHUNK_BYTES;
  const total = file.size;
  let result = null;
  for (let at = 0; at < total; at += step) {
    const end = Math.min(total, at + step);
    const data = await concernsReadPart(file.slice(at, end));
    result = await api.concernsAction({
      action: "attach_chunk",
      ticketId,
      slot: opts.slot || "staff",
      replaceUrl: opts.replaceUrl || "",
      pending: !!opts.pending,
      uploadUri: started.uploadUri,
      data,
      start: at,
      total
    });
    if (onProgress) onProgress(Math.round((end / total) * 100));
  }
  return result;
}

async function appConcernsAction(ticketId, action) {
  if (concernsBusy) return;
  const status = $q("#concernsActionStatus");
  const setStatus = (message, isError) => {
    if (!status) return;
    status.textContent = message;
    status.className = "concerns-action-status" + (isError ? " error" : "");
  };
  const value = (sel) => { const node = $q(sel); return node ? node.value : ""; };

  const payload = { action, ticketId };
  if (action === "on_process") {
    payload.message = value("#concernsOnProcessMessage").trim(); // optional
  }
  if (action === "needs_more") {
    payload.message = value("#concernsNeedsMessage").trim();
    if (!payload.message) { setStatus("Write what the student needs to send.", true); return; }
  }
  if (action === "resolve") {
    const other = value("#concernsResolvedByOther").split(",").map(name => name.trim()).filter(Boolean);
    const names = concernsResolverPicked.concat(other.filter(name =>
      !concernsResolverPicked.some(picked => picked.toLowerCase() === name.toLowerCase())));
    payload.resolvedBy = names.join(", ");
    if (!names.length) { setStatus("Choose who resolved this ticket.", true); return; }
    payload.complexity = value("#concernsComplexity") || "Medium";
    const message = value("#concernsResolveMessage").trim();
    if (message) payload.message = message;
    const picker = $q("#concernsResolvePicture");
    const file = picker && picker.files ? picker.files[0] : null;
    if (file) {
      if (file.size > CONCERNS_UPLOAD_MAX_BYTES) { setStatus("The file is larger than 25 MB. Choose a smaller one.", true); return; }
      if (file.size <= CONCERNS_UPLOAD_INLINE_BYTES) {
        try { payload.attachment = await concernsReadFile(file); }
        catch (e) { setStatus("The file could not be read.", true); return; }
      } else {
        // too big for the e-mail's request: uploaded first, sent as a link
        setStatus("Uploading the file…");
        try {
          const uploaded = await concernsUploadFile(ticketId, file, { slot: "resolution", pending: true },
            pct => setStatus(`Uploading the file… ${pct}%`));
          payload.attachmentUrl = uploaded.file.url;
          payload.fileToken = uploaded.fileToken;
        } catch (e) {
          setStatus((e && e.message) || "The file could not be uploaded.", true);
          return;
        }
      }
    }
  }

  concernsBusy = true;
  setStatus("Updating the sheet and sending the e-mail…");
  document.querySelectorAll("#concernsActions button").forEach(b => { b.disabled = true; });
  try {
    const res = await api.concernsAction(payload);
    concernsBusy = false;
    const mail = res.email || {};
    const note = mail.sent ? "E-mail sent to the student."
      : mail.error ? "Saved in the sheet, but the e-mail failed: " + mail.error
      : mail.skipped ? "No e-mail is sent for this status." : "";
    const overlay = $q(".modal-overlay");
    if (overlay) overlay.remove();
    await loadConcerns(true);
    concernsNotice = { text: `${ticketId} is now ${res.status}.${note ? " " + note : ""}`, error: !!(mail.error) };
    paintConcerns();
    showToast(concernsNotice.text, mail.error ? "error" : "ok"); // "E-mail sent to the student."
  } catch (e) {
    concernsBusy = false;
    document.querySelectorAll("#concernsActions button").forEach(b => { b.disabled = false; });
    setStatus((e && e.message) || "The action failed.", true);
  }
}

function appSwitchConcernsTab(tab) {
  if (tab === concernsTab) return;
  if (concernsTab === "templates" && emailTplDirty && !confirm("Discard the unsaved changes to this e-mail template?")) return;
  concernsTab = tab;
  concernsNotice = null;
  paintConcerns();
}
function appRefreshConcerns() { loadConcerns(true); }

/* The rows of the list on screen. The filter lists are redrawn only when a
   filter changes: typing in the search box must not take the focus away. */
function repaintConcernsList(withFilters) {
  if (withFilters) {
    const bar = $q("#concernsFilters");
    if (bar) bar.innerHTML = concernsFilterBar();
  }
  const box = $q("#concernsList");
  if (box) box.innerHTML = concernsTab === "resolved" ? concernsResolvedTable() : concernsOpenTable();
}
function appConcernsSearch(value) {
  concernsSearch = value;
  repaintConcernsList(false);
}
function appConcernsFilter(key, value) {
  if (!Object.prototype.hasOwnProperty.call(concernsFilters, key)) return;
  concernsFilters[key] = value;
  repaintConcernsList(true);
}
function appConcernsClearFilters() {
  concernsFilters = { program: "", category: "", attachment: "" };
  repaintConcernsList(true);
}

/* ==========================================================================
   EMAIL TEMPLATES — the words of the three automatic Student Concerns e-mails
   (the "E-mail Templates" tab of Student Concerns)
   Saved on the server (/api/concerns/templates) and used for every e-mail sent
   after saving. The layout stays in api/_mailer.js; only text is edited here.
   ========================================================================== */
let emailTplList = [];
let emailTplPlaceholders = [];
let emailTplStorage = "";       // "supabase" when the text is kept in the database
let emailTplActive = "acknowledgment";
let emailTplDraft = null;          // the text in the form
let emailTplDirty = false;         // unsaved edits
let emailTplLoading = false;
let emailTplError = "";
let emailTplNotice = null;         // { text, error }
let emailTplBusy = false;
let emailTplLastField = "body";
let emailTplPreviewTimer = null;
let emailTplPreviewSeq = 0;
let emailTplMounted = false;     // the editor is on screen (Student Concerns tab)

/* [field, label, kind, only for this template] — used only when the server
   does not send the fields of a template (entry.fields) */
const EMAIL_TPL_FIELDS = [
  ["subject", "Subject", "input"],
  ["greeting", "Greeting", "input"],
  ["body", "Message", "textarea"],
  ["buttonLabel", "Button label", "input", "needs_more"],
  ["hint", "Note under the button", "input", "needs_more"],
  ["attachmentNote", "Note when a picture is attached", "input", "resolved"],
  ["closing", "Closing line", "input"],
  ["footer", "Footer", "input"]
];

function emailTplEntry() { return emailTplList.find(t => t.id === emailTplActive) || null; }

/* The "E-mail Templates" tab of Student Concerns. */
async function renderEmailTemplates(el) {
  el.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3>E-mail templates</h3>
        <div class="card-actions">
          <button class="btn-sm teal" id="emailTplSaveBtn" onclick="appSaveEmailTemplate()">Save</button>
          <button class="btn-sm" id="emailTplResetBtn" onclick="appResetEmailTemplate()">Reset to default</button>
        </div>
      </div>
      <div class="card-body">
        <p class="hint">Text of the automatic e-mails to students and staff. Saving applies to every e-mail sent from then on. Fields marked * cannot be empty.</p>
      </div>
    </div>
    <div class="module-tabs" id="emailTplTabs"></div>
    <div id="emailTplContent"></div>
  `;
  await loadEmailTemplates();
}

async function loadEmailTemplates() {
  emailTplLoading = true;
  emailTplError = "";
  emailTplNotice = null;
  paintEmailTemplates();
  let signedOut = false;
  try {
    const res = await api.concernsTemplates();
    emailTplList = res.templates || [];
    emailTplPlaceholders = res.placeholders || [];
    emailTplStorage = res.storage || "";
    if (!emailTplList.find(t => t.id === emailTplActive)) {
      emailTplActive = emailTplList.length ? emailTplList[0].id : "acknowledgment";
    }
    const entry = emailTplEntry();
    emailTplDraft = entry ? { ...entry.template } : null;
    emailTplDirty = false;
  } catch (e) {
    emailTplError = (e && e.message) || "Could not load the e-mail templates.";
    signedOut = /Not signed in/i.test(emailTplError); // the session ended while the page was open
  }
  emailTplLoading = false;
  paintEmailTemplates();
  if (signedOut) goSignIn();
}

function emailTplButtons(disabled) {
  ["#emailTplSaveBtn", "#emailTplResetBtn"].forEach(sel => {
    const b = $q(sel);
    if (b) b.disabled = disabled;
  });
}

function paintEmailTemplates() {
  const tabs = $q("#emailTplTabs");
  const content = $q("#emailTplContent");
  if (!content) return; // the user moved to another module

  if (tabs) {
    tabs.innerHTML = emailTplList.map(t =>
      `<button class="tab-btn ${t.id === emailTplActive ? "active" : ""}" onclick="appSwitchEmailTemplate('${t.id}')">${escapeHtml(t.label)}${t.isDefault ? "" : " •"}</button>`
    ).join("");
  }
  if (emailTplLoading) {
    content.innerHTML = `<div class="empty-state"><p>Loading e-mail templates…</p></div>`;
    return;
  }
  if (emailTplError) {
    content.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">⚠️</div>
        <h3>Could not load the e-mail templates</h3>
        <p>${escapeHtml(emailTplError)}</p>
        <button class="btn-sm teal" style="margin-top:14px;" onclick="appReloadEmailTemplates()">Try again</button>
      </div>`;
    return;
  }
  const entry = emailTplEntry();
  if (!entry || !emailTplDraft) {
    content.innerHTML = `<div class="empty-state"><p>No templates found.</p></div>`;
    return;
  }

  const d = emailTplDraft;
  const notice = emailTplNotice
    ? `<div class="concerns-notice ${emailTplNotice.error ? "error" : ""}">${escapeHtml(emailTplNotice.text)}</div>`
    : "";
  const noDatabase = emailTplStorage && emailTplStorage !== "supabase"
    ? `<div class="concerns-notice error">No database is connected, so saved text is lost when the server restarts. Connect Supabase first.</div>`
    : "";
  const formFields = Array.isArray(entry.fields) && entry.fields.length
    ? entry.fields
    : EMAIL_TPL_FIELDS.filter(([, , , only]) => !only || only === entry.id).map(([key, label, kind]) => ({ key, label, kind, required: false }));
  const fields = formFields.filter(f => f.kind !== "checkbox").map(({ key, label, kind, required }) => `
          <div class="field">
            <label for="emailTpl_${key}">${escapeHtml(label)}${required ? " *" : ""}</label>
            ${kind === "textarea"
              ? `<textarea id="emailTpl_${key}" rows="${key === "body" ? 10 : key === "closing" ? 2 : key === "footer" ? 3 : 4}" onfocus="appEmailTemplateFocus('${key}')" oninput="appEmailTemplateInput('${key}', this.value)">${escapeHtml(d[key] || "")}</textarea>`
              : `<input type="text" id="emailTpl_${key}" value="${escapeAttr(d[key] || "")}" onfocus="appEmailTemplateFocus('${key}')" oninput="appEmailTemplateInput('${key}', this.value)">`}
          </div>`).join("");
  const saved = entry.isDefault
    ? ""
    : ` · Last saved ${escapeHtml(concernsWhen(entry.updatedAt))}${entry.updatedBy ? " by " + escapeHtml(entry.updatedBy) : ""}`;

  content.innerHTML = `
    ${notice}
    ${noDatabase}
    <div class="email-tpl-grid">
      <div class="card">
        <div class="card-header">
          <h3>${escapeHtml(entry.label)}</h3>
          <span class="badge ${entry.isDefault ? "badge-info" : "badge-warning"}">${entry.isDefault ? "Default text" : "Edited"}</span>
        </div>
        <div class="card-body">
          <p class="hint" style="margin-bottom:10px;">${escapeHtml(entry.description)}${saved}</p>
          <div class="form-grid">
            ${fields}
            <label class="perm-check-item">
              <input type="checkbox" id="emailTpl_showDetails" ${d.showDetails ? "checked" : ""} onchange="appEmailTemplateInput('showDetails', this.checked)">
              <span>Show the ticket details table (ticket number, dates, status)</span>
            </label>
          </div>
          <div class="email-tpl-placeholders">
            <div class="hint">Placeholders — click one to insert it into the field you last clicked:</div>
            <div class="email-tpl-chips">
              ${emailTplPlaceholders.map(([token, meaning]) => `<button type="button" class="email-chip" title="${escapeAttr(meaning)}" onclick="appInsertEmailPlaceholder('${token}')">${escapeHtml(token)}</button>`).join("")}
            </div>
          </div>
        </div>
      </div>
      <div class="card">
        <div class="card-header">
          <h3>Preview</h3>
          <span class="hint" id="emailTplPreviewState">Sample ticket</span>
        </div>
        <div class="card-body">
          <div class="email-tpl-meta"><strong>Subject:</strong> <span id="emailTplPreviewSubject">—</span></div>
          <iframe class="email-tpl-preview" id="emailTplPreview" sandbox title="E-mail preview"></iframe>
          <p class="hint" style="margin-top:8px;">The preview uses sample values. The real e-mail carries the student's details.</p>
        </div>
      </div>
    </div>
  `;
  emailTplButtons(emailTplBusy);
  refreshEmailTemplatePreview();
}

function appReloadEmailTemplates() { loadEmailTemplates(); }

function appSwitchEmailTemplate(id) {
  if (emailTplBusy || id === emailTplActive) return;
  if (emailTplDirty && !confirm("Discard the unsaved changes to this template?")) return;
  emailTplActive = id;
  const entry = emailTplEntry();
  emailTplDraft = entry ? { ...entry.template } : null;
  emailTplDirty = false;
  emailTplNotice = null;
  paintEmailTemplates();
}

function appEmailTemplateFocus(key) { emailTplLastField = key; }

function appEmailTemplateInput(key, value) {
  if (!emailTplDraft) return;
  emailTplDraft[key] = value;
  emailTplDirty = true;
  if (emailTplNotice && !emailTplNotice.error) emailTplNotice = null;
  const stateEl = $q("#emailTplPreviewState");
  if (stateEl) stateEl.textContent = "Updating…"; // the preview on screen is out of date
  clearTimeout(emailTplPreviewTimer);
  emailTplPreviewTimer = setTimeout(refreshEmailTemplatePreview, 400);
}

function appInsertEmailPlaceholder(token) {
  const key = emailTplLastField;
  const node = $q("#emailTpl_" + key);
  if (!node || node.type === "checkbox") return;
  const start = node.selectionStart == null ? node.value.length : node.selectionStart;
  const end = node.selectionEnd == null ? node.value.length : node.selectionEnd;
  node.value = node.value.slice(0, start) + token + node.value.slice(end);
  node.focus();
  const caret = start + token.length;
  try { node.setSelectionRange(caret, caret); } catch (_) { /* not every input supports it */ }
  appEmailTemplateInput(key, node.value);
}

/* The server renders the preview, so it is exactly the e-mail that would be sent. */
async function refreshEmailTemplatePreview() {
  const frame = $q("#emailTplPreview");
  const subjectEl = $q("#emailTplPreviewSubject");
  const stateEl = $q("#emailTplPreviewState");
  if (!frame || !emailTplDraft) return;
  const seq = ++emailTplPreviewSeq;
  if (stateEl) stateEl.textContent = "Updating…";
  try {
    const res = await api.previewConcernsTemplate(emailTplActive, emailTplDraft);
    if (seq !== emailTplPreviewSeq) return; // a newer edit is on its way
    const live = $q("#emailTplPreview");
    if (!live) return; // the user moved to another module
    live.srcdoc = res.preview.html;
    const subj = $q("#emailTplPreviewSubject");
    if (subj) subj.textContent = res.preview.subject;
    const st = $q("#emailTplPreviewState");
    if (st) st.textContent = "Sample ticket";
  } catch (e) {
    if (seq !== emailTplPreviewSeq) return;
    const st = $q("#emailTplPreviewState");
    if (st) st.textContent = (e && e.message) || "The preview failed.";
  }
}

async function appSaveEmailTemplate() {
  if (emailTplBusy || !emailTplDraft) return;
  emailTplBusy = true;
  emailTplNotice = null;
  emailTplButtons(true);
  try {
    const res = await api.saveConcernsTemplate(emailTplActive, emailTplDraft);
    const idx = emailTplList.findIndex(t => t.id === emailTplActive);
    if (idx >= 0) emailTplList[idx] = res.template;
    emailTplDraft = { ...res.template.template };
    emailTplDirty = false;
    emailTplNotice = { text: "Saved. E-mails sent from now on use this text." };
  } catch (e) {
    const message = (e && e.message) || "The template could not be saved.";
    emailTplNotice = { text: message, error: true };
    if (/Not signed in/i.test(message)) { emailTplBusy = false; goSignIn(); return; }
  }
  emailTplBusy = false;
  paintEmailTemplates();
}

async function appResetEmailTemplate() {
  if (emailTplBusy || !emailTplDraft) return;
  if (!confirm("Reset this e-mail to the default text? Your edits will be removed.")) return;
  emailTplBusy = true;
  emailTplNotice = null;
  emailTplButtons(true);
  try {
    const res = await api.resetConcernsTemplate(emailTplActive);
    const idx = emailTplList.findIndex(t => t.id === emailTplActive);
    if (idx >= 0) emailTplList[idx] = res.template;
    emailTplDraft = { ...res.template.template };
    emailTplDirty = false;
    emailTplNotice = { text: "Back to the default text." };
  } catch (e) {
    const message = (e && e.message) || "The template could not be reset.";
    emailTplNotice = { text: message, error: true };
    if (/Not signed in/i.test(message)) { emailTplBusy = false; goSignIn(); return; }
  }
  emailTplBusy = false;
  paintEmailTemplates();
}

/* ==========================================================================
   GLOBAL ROUTER / INIT
   ========================================================================== */
const HASH_TO_MODULE = {
  "#/dashboard": "dashboard",
  "#/autovoucher": "voucher",
  "#/cashflow": "cashflow",
  "#/autopayroll": "payroll",
  "#/blogger": "blogger",
  "#/blogger-v2": "bloggerv2",
  "#/examapplications": "examapplications",
  "#/membershipapplications": "membershipapplications",
  "#/makecanvaposter": "makecanvaposter",
  "#/onlineleavefiling": "leave",
  "#/filealeave": "leave",
  "#/overtime": "overtime",
  "#/invoice": "invoice",
  "#/studentrefund": "invoice",
  "#/studentconcerns": "studentconcerns",
  "#/tasks": "tasks",
  "#/controls": "controls",
  "#/audit": "audit",
  "#/admin": "admin"
};
const MODULE_TO_HASH = {
  "dashboard": "#/dashboard",
  "voucher": "#/autovoucher",
  "cashflow": "#/cashflow",
  "payroll": "#/autopayroll",
  "blogger": "#/blogger",
  "bloggerv2": "#/blogger-v2",
  "examapplications": "#/examapplications",
  "membershipapplications": "#/membershipapplications",
  "makecanvaposter": "#/makecanvaposter",
  "leave": "#/onlineleavefiling",
  "overtime": "#/overtime",
  "invoice": "#/invoice",
  "studentconcerns": "#/studentconcerns",
  "tasks": "#/tasks",
  "controls": "#/controls",
  "audit": "#/audit",
  "admin": "#/admin"
};

function hashToModule(hash) {
  if (hash === "#/filealeave") {
    leaveActiveTab = "file";
    return "leave";
  }
  if (hash === "#/staff") {
    leaveActiveTab = "staff";
    return "leave";
  }
  if (hash === "#/studentrefund") {
    billingTab = "refund";
    return "invoice";
  }
  return HASH_TO_MODULE[hash] || "dashboard";
}

function moduleToHash(key) {
  return MODULE_TO_HASH[key] || "#/dashboard";
}

function appNavigate(key) {
  if (key === "staff") { leaveActiveTab = "staff"; key = "leave"; }
  if (key !== currentModule) { previousModule = currentModule; }
  currentModule = key;
  window.location.hash = moduleToHash(key);
  renderModule(key);
  closeSidebar();
}

function appNavigateBack() {
  if (previousModule) {
    const prev = previousModule;
    previousModule = null;
    currentModule = prev;
    window.location.hash = moduleToHash(prev);
    renderModule(prev);
    closeSidebar();
  } else {
    appNavigate('dashboard');
  }
}

function handleHashChange() {
  const key = hashToModule(window.location.hash);
  if (key !== currentModule) {
    currentModule = key;
    renderModule(key);
    closeSidebar();
  } else if (key === "leave" && window.location.hash === "#/filealeave") {
    leaveActiveTab = "file";
    renderLeave($q("#appContent"));
  } else if (key === "leave" && window.location.hash === "#/staff") {
    leaveActiveTab = "staff";
    renderLeave($q("#appContent"));
  } else if (key === "invoice" && window.location.hash === "#/studentrefund") {
    billingTab = "refund";
    renderInvoice($q("#appContent"));
  }
}

window.addEventListener("hashchange", handleHashChange);

async function initApp() {
  await init();

  // Google OAuth sign-in — identity is verified on the server before a session is created.
  const googleForm = $q("#googleAuthForm");
  if (googleForm) {
    const params = new URLSearchParams(window.location.search);
    const requestedNext = params.get("next") || "/dashboard.html";
    const next = /^\/dashboard\.html(?:#\/[a-z0-9_-]+)?$/i.test(requestedNext) ? requestedNext : "/dashboard.html";
    const hp = $q("#hp");
    const btnGoogle = $q("#btnGoogleSignIn");
    const btnText = $q("#btnText");
    const authFeedback = $q("#authFeedback");
    const btnAltAccount = $q("#btnAltAccount");

    if (currentUser) {
      window.location.href = next;
      return;
    }

    const beginGoogleOAuth = () => {
      if (hp && hp.value.trim() !== "") return;
      if (btnGoogle) btnGoogle.disabled = true;
      if (btnText) btnText.textContent = "Opening Google…";
      if (authFeedback) {
        authFeedback.textContent = "Google will verify your account before access is granted.";
        authFeedback.className = "auth-feedback-status";
      }
      window.location.href = "/api/auth/google/start?next=" + encodeURIComponent(next);
    };

    googleForm.onsubmit = (e) => {
      e.preventDefault();
      beginGoogleOAuth();
    };
    if (btnAltAccount) btnAltAccount.onclick = beginGoogleOAuth;
    const authError = params.get("auth_error");
    if (authError && authFeedback) {
      authFeedback.textContent = authError === "denied"
        ? "Access denied. Use an authorized ACTI Google account."
        : "Google sign-in did not complete. Please try again.";
      authFeedback.className = "auth-feedback-status error";
    }
    return;
  }

  // Dashboard page setup — only runs on dashboard.html
  // The server has no session for this browser: sign in again.
  if (serverSignedOut) { goSignIn(); return; }

  if (!currentUser) {
    const stored = sessionStorage.getItem("cc_user") || localStorage.getItem("cc_user");
    if (stored) {
      currentUser = state.users.find(u => u.id === stored || u.email.toLowerCase() === stored.toLowerCase());
    }
    if (!currentUser) {
      currentUser = state.users.find(u => u.email.toLowerCase() === ADMIN_EMAIL.toLowerCase()) || {
        id: "u0",
        email: ADMIN_EMAIL,
        name: "ACTI Admin",
        role: "admin"
      };
      sessionStorage.setItem("cc_user", currentUser.id);
      localStorage.setItem("cc_user", currentUser.id);
    }
  }
  shellDashboard();

  // Cloud sync (Supabase) — starts once the user is on the dashboard
  syncEnabled = true;
  refreshSyncStatus();
  scheduleSync();
  window.addEventListener("pagehide", flushSync);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushSync(); });

  // Sidebar toggle
  const openSidebarBtn = $q("#openSidebar");
  if (openSidebarBtn) openSidebarBtn.onclick = openSidebar;
  const appShell = $q("#appShell");
  if (appShell) appShell.onclick = (e) => { if (e.target === appShell) closeSidebar(); };

  // Global search
  const globalSearch = $q("#globalSearch");
  if (globalSearch) {
    globalSearch.addEventListener("input", (e) => {
      const q = e.target.value.toLowerCase();
      const cards = $all(".card, .employee-task-box, .acti-paper-wrapper");
      cards.forEach(c => {
        const text = c.textContent.toLowerCase();
        c.style.display = text.includes(q) ? "" : "none";
      });
    });
  }

  // Topbar Notification bell
  const bellBtn = $q("#bellBtn");
  if (bellBtn) {
    bellBtn.onclick = appOpenNotificationsModal;
  }

  // Quick add button
  const quickAddBtn = $q("#quickAddBtn");
  if (quickAddBtn) {
    quickAddBtn.onclick = () => {
      const m = ($q("#pageTitle") ? $q("#pageTitle").textContent : "").toLowerCase();
      if (m.includes("voucher")) appAutoSaveVoucher();
      else if (m.includes("cash")) appAddCashFlowModal();
      else if (m.includes("payroll")) appRunPayroll();
      else if (m.includes("blogger")) appOpenBlogModal();
      else if (m.includes("leave")) appSwitchLeaveTab("file");
      else if (m.includes("overtime")) appOpenOTModal();
      else if (m.includes("invoice") || m.includes("refund")) appBillingNewRecord(billingTab);
      else if (m.includes("task")) appOpenTaskModal();
      else if (m.includes("admin")) appOpenAdminModal();
      else appNavigate("voucher");
    };
  }
}

// Expose all action handlers on window
Object.assign(window, {
  appNavigate,
  appNavigateBack,
  appAutoSaveVoucher,
  appSaveVoucherDraft,
  appClearVoucher,
  appPostVoucher,
  appPrintVoucher,
  appPrintDraftVoucher,
  appSwitchVoucherTab,
  appSchedAdd,
  appSchedAction,
  appExportVoucherList,
  appVoucherLineEdit,
  appVoucherLineAdd,
  voucherNet,
  appEditVoucher,
  appUpdateVoucher,
  appSaveVoucherTemplate,
  appResetVoucherTemplate,
  appDeleteVoucher,
  appSyncVouchersToCashFlow,
  appExportCashFlowList,
  appOpenSOAUpload,
  appSaveSOA,
  appDownloadSOA,
  appDeleteSOA,
  appAddCashFlow,
  appAddCashFlowModal,
  appSaveCashFlowEntry,
  appDeleteCashFlow,
  appRunPayroll,
  appOpenBlogModal,
  appSaveBlog,
  appViewQR,
  appDownloadQR,
  appViewBlog,
  appSwitchLeaveTab,
  appOnPaperEmpSelect,
  appPaperToggleType,
  appResetPaperLeaveForm,
  appSubmitPaperLeave,
  appLoadLeaveToForm,
  appLeaveAction,
  appDisapproveLeaveModal,
  appAdjustLeaveBalanceSuperAdmin,
  appProposeLeaveBalanceSupervisor,
  appApproveBalanceAdjustment,
  appRejectBalanceAdjustment,
  appPrintOfficialLeaveForm,
  appPrintLeave,
  appAutoComputeLeaveDays,
  appHandleSigUpload,
  appStampDigitalSignature,
  appClearSignature,
  appOnRecCheck,
  appOnAppCheck,
  appOpenOTModal,
  appSubmitOT,
  appOTAction,
  appSwitchBillingTab,
  appSwitchBillingView,
  appRefreshBilling,
  appBillingSearch,
  appBillingStatusFilter,
  appBillingOpenRequest,
  appBillingOpenRecord,
  appBillingEncode,
  appBillingNewRecord,
  appBillingSetStatus,
  appBillingSaveRecord,
  appBillingCompute,
  appSwitchConcernsTab,
  appRefreshConcerns,
  appConcernsSearch,
  appConcernsFilter,
  appConcernsClearFilters,
  appConcernsReportRange,
  appConcernsReportMonth,
  appConcernsDownloadReport,
  appReloadEmailTemplates,
  appSwitchEmailTemplate,
  appEmailTemplateFocus,
  appEmailTemplateInput,
  appInsertEmailPlaceholder,
  appSaveEmailTemplate,
  appResetEmailTemplate,
  appConcernsDetail,
  appConcernsAction,
  appConcernsConfirm,
  appConcernsConfirmAnswer,
  appConcernsPreview,
  appConcernsClosePreview,
  showToast,
  appConcernsShowForm,
  appConcernsResolverToggle,
  appConcernsResolveFile,
  appConcernsResolveFileClear,
  appConcernsAttachPick,
  appConcernsAttachUpload,
  appConcernsAttachRemove,
  appSwitchTaskFilter,
  appOpenTaskModal,
  appOpenTaskModalForEmp,
  appSaveTask,
  appToggleTask,
  appDeleteTask,
  appClearAudit,
  appOpenAdminModal,
  appEditAdminModal,
  appSetAllPerms,
  appSaveNewAdmin,
  appSaveAdminPerms,
  appBlockAdmin,
  appDeleteAdmin,
  appOpenStaffModal,
  appSaveStaff,
  appEditStaff,
  appDeleteStaff,
  appToggleControl,
  appResetControls,
  appOpenNotificationsModal,
  appMarkAllNotificationsRead,
  appClearNotifications
});

initApp().catch(e => { console.error("initApp error", e); shellLogin(); });
