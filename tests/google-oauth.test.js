/* Gmail OAuth sending and the one-time connect flow.
   Run with:  node --test tests/*.test.js

   A local HTTP server stands in for Google (token endpoint, Gmail send and
   profile), so the real code paths run end to end without any credentials. */

const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const http = require("node:http");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const FILES = ["api/_google.js", "api/_mailer.js", "api/google.js", "api/auth.js"].map(p => path.join(ROOT, p));
const ENV_KEYS = [
  "GOOGLE_SERVICE_ACCOUNT_JSON", "GOOGLE_SERVICE_ACCOUNT_EMAIL", "GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY",
  "GOOGLE_SENDER_EMAIL", "GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET",
  "GOOGLE_OAUTH_REFRESH_TOKEN", "GOOGLE_OAUTH_REDIRECT_URI", "CRON_SECRET", "CONCERNS_CRON_SECRET",
  "GOOGLE_TOKEN_URL", "GOOGLE_API_BASE", "CONCERNS_FROM_NAME", "CONCERNS_REPLY_TO",
  "BLOGGER_OAUTH_CLIENT_ID", "BLOGGER_OAUTH_CLIENT_SECRET", "BLOGGER_OAUTH_REFRESH_TOKEN",
  "VERCEL", "VERCEL_ENV", "STUDENT_SESSION_SECRET", "EXAM_MEMBERSHIP_API",
  "AUTH_CANONICAL_HOST", "AUTH_COOKIE_DOMAIN"
];

const SENDER = "management@actinst.com";
const OAUTH = {
  GOOGLE_OAUTH_CLIENT_ID: "client-id.apps.googleusercontent.com",
  GOOGLE_OAUTH_CLIENT_SECRET: "client-secret",
  GOOGLE_OAUTH_REFRESH_TOKEN: "1//refresh-token"
};
const MAIL = {
  to: "student@example.com",
  toName: "Student",
  subject: "We received your concern (TKT-2026-0001)",
  text: "Hello",
  html: "<p>Hello</p>"
};

const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const SA_JSON = JSON.stringify({
  type: "service_account",
  client_email: "control-center@automatic-vent-516723-r1.iam.gserviceaccount.com",
  private_key: privateKey.export({ type: "pkcs8", format: "pem" })
});

/* ---------- fake Google ---------- */

let server;
let base;
let calls;
let respond;

function googleDefault(req, entry) {
  if (req.url === "/token") {
    if (entry.form.grant_type === "refresh_token") return { body: { access_token: "user-token-1", expires_in: 3600, token_type: "Bearer" } };
    if (entry.form.grant_type === "authorization_code") return { body: { access_token: "fresh-access", refresh_token: "1//new-refresh", expires_in: 3600 } };
    if (entry.form.grant_type === "urn:ietf:params:oauth:grant-type:jwt-bearer") return { body: { access_token: "sa-token", expires_in: 3600 } };
  }
  if (req.url === "/gmail/v1/users/me/messages/send") return { body: { id: "msg-1", threadId: "th-1" } };
  if (req.url === "/gmail/v1/users/me/profile") return { body: { emailAddress: SENDER } };
  if (req.url === "/oauth2/v2/userinfo") return { body: { email: "actinst.admin@gmail.com", verified_email: true, name: "ACTI Admin" } };
  if (String(req.url).startsWith("/drive/v3/about")) return { body: { user: { emailAddress: SENDER, displayName: "ACTI Management" } } };
  return { status: 404, body: { error: { message: "not found" } } };
}

before(async () => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", chunk => { body += chunk; });
    req.on("end", () => {
      const entry = {
        method: req.method,
        url: req.url,
        auth: req.headers.authorization || "",
        form: Object.fromEntries(new URLSearchParams(body)),
        body
      };
      calls.push(entry);
      const reply = respond(req, entry);
      res.writeHead(reply.status || 200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(reply.body === undefined ? {} : reply.body));
    });
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());
beforeEach(() => { calls = []; respond = googleDefault; });

/* ---------- helpers ---------- */

/* Reloads the modules so they read the environment of this test */
function load(env) {
  for (const file of FILES) delete require.cache[require.resolve(file)];
  for (const key of ENV_KEYS) delete process.env[key];
  Object.assign(process.env, { GOOGLE_TOKEN_URL: `${base}/token`, GOOGLE_API_BASE: base }, env);
  return {
    google: require(path.join(ROOT, "api/_google.js")),
    mailer: require(path.join(ROOT, "api/_mailer.js")),
    route: require(path.join(ROOT, "api/google.js")),
    auth: require(path.join(ROOT, "api/auth.js"))
  };
}

function makeRes() {
  const res = { statusCode: 200, headers: {}, body: "", ended: false };
  res.setHeader = (name, value) => { res.headers[String(name).toLowerCase()] = value; };
  res.writeHead = (code, headers) => { res.statusCode = code; Object.assign(res.headers, headers || {}); };
  res.end = (chunk) => {
    if (chunk !== undefined && chunk !== null) res.body += Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
    res.ended = true;
  };
  return res;
}

async function get(route, url, headers = {}) {
  const req = {
    method: "GET",
    url,
    headers: { host: "controlcenter.acti.ph", "x-forwarded-host": "controlcenter.acti.ph", "x-forwarded-proto": "https", ...headers }
  };
  const res = makeRes();
  await route(req, res);
  return res;
}

const count = (text, needle) => String(text).split(needle).length - 1;
const tokenCalls = () => calls.filter(c => c.url === "/token");
const oauthCookie = nonce => `cc_oauth_state=${encodeURIComponent(nonce)}`;
const sendCalls = () => calls.filter(c => c.url === "/gmail/v1/users/me/messages/send");

async function captureLogs(fn) {
  const lines = [];
  const original = {};
  for (const level of ["log", "info", "warn", "error"]) {
    original[level] = console[level];
    console[level] = (...args) => { lines.push(args.map(a => String(a && a.stack ? a.stack : a)).join(" ")); };
  }
  try { return { result: await fn(), lines }; }
  finally { for (const level of Object.keys(original)) console[level] = original[level]; }
}

/* A state the callback accepts: built the way api/google.js builds it */
function signedState(secret, payload) {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${body}.${crypto.createHmac("sha256", secret).update(body).digest("base64url")}`;
}

const GOOGLE_ENV = { ...OAUTH, GOOGLE_SENDER_EMAIL: SENDER };

/* ---------- verified admin and staff sign-in ---------- */

test("the server's bootstrap roster is the same active roster shown in the app", async () => {
  const roster = require(path.join(ROOT, "js/staffRoster.js"));
  const store = require(path.join(ROOT, "api/_store.js"));
  const employees = await store.list("employees");
  assert.ok(roster.length > 0);
  for (const person of roster) {
    const employee = employees.find(item => item.id === person.id && item.email === person.email);
    assert.ok(employee, `server roster includes ${person.email}`);
    assert.ok(["regular", "probationary", "active"].includes(String(employee.status).toLowerCase()));
  }
});

test("Google sign-in start uses the registered callback, signed state, and a same-site return path", async () => {
  const { auth } = load({
    ...GOOGLE_ENV, CRON_SECRET: "signin-secret",
    GOOGLE_OAUTH_REDIRECT_URI: "https://controlcenter.acti.ph/api/google/callback"
  });
  const res = await get(auth, "/api/auth/google/start?next=%2Fdashboard.html%23%2Fblogger");
  assert.equal(res.statusCode, 302);
  const authUrl = new URL(res.headers.location);
  assert.equal(authUrl.origin, "https://accounts.google.com");
  assert.equal(authUrl.searchParams.get("client_id"), OAUTH.GOOGLE_OAUTH_CLIENT_ID);
  assert.equal(authUrl.searchParams.get("redirect_uri"), "https://controlcenter.acti.ph/api/google/callback");
  assert.equal(authUrl.searchParams.get("scope"), "openid email profile");
  assert.equal(authUrl.searchParams.get("prompt"), "select_account");
  const token = authUrl.searchParams.get("state").split(".")[0];
  const payload = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
  assert.equal(payload.purpose, "login");
  assert.equal(payload.r, "https://controlcenter.acti.ph/api/google/callback");
  assert.equal(payload.next, "/dashboard.html#/blogger");
  assert.equal(payload.origin, "controlcenter.acti.ph");
  const cookies = [].concat(res.headers["set-cookie"]);
  assert.ok(cookies.some(cookie => /^cc_oauth_state=.+Max-Age=900/.test(cookie)), "the nonce is set");
  assert.ok(cookies.some(cookie => /cc_oauth_state=.*Path=\/api\/google\/callback/.test(cookie)));
  assert.ok(cookies.some(cookie => /cc_oauth_state=.+HttpOnly; SameSite=Lax; Domain=\.acti\.ph; Secure/.test(cookie)),
    "the nonce is for the shared domain, so the callback on another ACTI address can read it");
  assert.ok(cookies.some(cookie => /^cc_oauth_state=; Path=\/api\/google\/callback; Max-Age=0/.test(cookie)),
    "a host-only nonce left by an older build is cleared");
});

test("Google callback creates a session only for an existing, verified super-admin; email-only login is rejected", async () => {
  const { auth, route } = load({
    ...GOOGLE_ENV, CRON_SECRET: "signin-secret", VERCEL: "1", VERCEL_ENV: "production",
    GOOGLE_OAUTH_REDIRECT_URI: "https://controlcenter.acti.ph/api/google/callback"
  });
  const store = require(path.join(ROOT, "api/_store.js"));
  const saved = { find: store.find, create: store.create, get: store.get, remove: store.remove };
  const rows = {
    users: [{ id: "u0", email: "actinst.admin@gmail.com", name: "ACTI Admin", role: "admin", status: "active" }],
    admins: [{ id: "a0", email: "actinst.admin@gmail.com", name: "ACTI Admin", role: "admin", status: "active" }],
    sessions: [], audit: []
  };
  store.find = async (name, predicate) => (rows[name] || []).find(predicate) || null;
  store.create = async (name, item) => { (rows[name] || (rows[name] = [])).push(item); return item; };
  store.get = async (name, id) => (rows[name] || []).find(item => String(item.id) === String(id)) || null;
  store.remove = async (name, id) => {
    const list = rows[name] || [];
    const i = list.findIndex(item => String(item.id) === String(id));
    return i < 0 ? null : list.splice(i, 1)[0];
  };
  try {
    const state = signedState("signin-secret", {
      n: "a".repeat(64), t: Date.now(),
      r: "https://controlcenter.acti.ph/api/google/callback",
      purpose: "login", next: "/dashboard.html#/blogger"
    });
    const res = await get(route, `/api/google/callback?code=AUTH-CODE&state=${encodeURIComponent(state)}`, { cookie: oauthCookie("a".repeat(64)) });
    assert.equal(res.statusCode, 302);
    assert.equal(res.headers.location, "/dashboard.html#/blogger");
    const setCookies = [].concat(res.headers["set-cookie"] || []);
    assert.ok(setCookies.some(cookie => /cc_sid=.*HttpOnly.*Secure/.test(cookie)));
    assert.ok(setCookies.some(cookie => /cc_oauth_state=.*Max-Age=0/.test(cookie)));
    assert.equal(rows.sessions.length, 1);
    assert.equal(rows.sessions[0].authMethod, "google-oauth");
    assert.equal(rows.sessions[0].email, "actinst.admin@gmail.com");
    assert.equal(rows.users.length, 1, "sign-in must not auto-create an admin account");
    assert.equal(rows.admins.length, 1, "sign-in must require an existing admin record");

    const sid = /cc_sid=([^;]+)/.exec(res.headers["set-cookie"])[1];
    const session = await get(auth, "/api/auth/session", { cookie: `cc_sid=${sid}` });
    assert.equal(session.statusCode, 200);
    assert.equal(JSON.parse(session.body).user.email, "actinst.admin@gmail.com");

    rows.sessions.push({ id: "legacy-email-only", userId: "u0", email: "actinst.admin@gmail.com" });
    const legacySession = await get(auth, "/api/auth/session", { cookie: "cc_sid=legacy-email-only" });
    assert.equal(legacySession.statusCode, 401, "pre-OAuth sessions are not accepted");

    const legacy = { ...makeRes() };
    await auth({ method: "POST", url: "/api/auth/login", headers: {}, body: { email: "actinst.admin@gmail.com" } }, legacy);
    assert.equal(legacy.statusCode, 410, "a claimed e-mail address is not authentication");

    rows.users.length = 0;
    rows.admins.length = 0;
    const missingAccountState = signedState("signin-secret", {
      n: "c".repeat(64), t: Date.now(),
      r: "https://controlcenter.acti.ph/api/google/callback",
      purpose: "login", next: "/dashboard.html"
    });
    const missingAccount = await get(route, `/api/google/callback?code=AUTH-CODE&state=${encodeURIComponent(missingAccountState)}`, { cookie: oauthCookie("c".repeat(64)) });
    assert.equal(missingAccount.statusCode, 403, "a Google identity must match an existing active super-admin account");
    assert.equal(rows.sessions.length, 2, "no additional session is issued when no application admin record exists");
  } finally {
    Object.assign(store, saved);
  }
});

test("Google OAuth refuses an unverified or non-admin identity", async () => {
  const { route } = load({
    ...GOOGLE_ENV, CRON_SECRET: "signin-secret",
    GOOGLE_OAUTH_REDIRECT_URI: "https://controlcenter.acti.ph/api/google/callback"
  });
  const state = signedState("signin-secret", {
    n: "b".repeat(64), t: Date.now(),
    r: "https://controlcenter.acti.ph/api/google/callback", purpose: "login", next: "/dashboard.html"
  });
  const crossBrowser = await get(route, `/api/google/callback?code=AUTH-CODE&state=${encodeURIComponent(state)}`);
  assert.equal(crossBrowser.statusCode, 400);
  assert.match(crossBrowser.body, /not started in this browser/i);
  assert.equal(tokenCalls().length, 0, "a copied callback URL must not exchange its authorization code");

  respond = (req, entry) => {
    if (req.url === "/oauth2/v2/userinfo") return { body: { email: "actinst.admin@gmail.com", verified_email: false } };
    return googleDefault(req, entry);
  };
  const unverifiedState = signedState("signin-secret", {
    n: "d".repeat(64), t: Date.now(),
    r: "https://controlcenter.acti.ph/api/google/callback", purpose: "login", next: "/dashboard.html"
  });
  const unverified = await get(route, `/api/google/callback?code=AUTH-CODE&state=${encodeURIComponent(unverifiedState)}`, { cookie: oauthCookie("d".repeat(64)) });
  assert.equal(unverified.statusCode, 401);
  assert.match(unverified.body, /could not be verified/i);

  respond = (req, entry) => {
    if (req.url === "/oauth2/v2/userinfo") return { body: { email: "other@gmail.com", verified_email: true } };
    return googleDefault(req, entry);
  };
  const denied = await get(route, `/api/google/callback?code=AUTH-CODE&state=${encodeURIComponent(state)}`, { cookie: oauthCookie("b".repeat(64)) });
  assert.equal(denied.statusCode, 403);
  assert.match(denied.body, /not authorized|active ACTI staff member/i);
  assert.equal(tokenCalls().length, 2);
});

test("an active staff-roster Google account receives staff scope, not admin/payroll data", async () => {
  const { route, auth } = load({
    ...GOOGLE_ENV, CRON_SECRET: "signin-secret", VERCEL: "1", VERCEL_ENV: "production",
    GOOGLE_OAUTH_REDIRECT_URI: "https://controlcenter.acti.ph/api/google/callback"
  });
  const store = require(path.join(ROOT, "api/_store.js"));
  const saved = { find: store.find, create: store.create, get: store.get, list: store.list, update: store.update, remove: store.remove, replace: store.replace };
  const rows = {
    users: [], admins: [], sessions: [], removedStaff: [], audit: [],
    employees: [
      { id: "e10", email: "actianj@gmail.com", name: "Angelina A. Aquino", designation: "Supervisor", type: "supervisor", status: "Regular", enrolled: true, salary: 50000 },
      { id: "e11", email: "colleague@gmail.com", name: "Colleague", type: "staff", status: "Regular", enrolled: true, salary: 30000 }
    ],
    leaves: [
      { id: "l1", employeeEmail: "actianj@gmail.com", employeeName: "Angelina", status: "pending" },
      { id: "l2", employeeEmail: "colleague@gmail.com", employeeName: "Colleague", status: "pending" }
    ],
    overtime: [{ id: "o1", employeeId: "e10" }, { id: "o2", employeeId: "e11" }],
    tasks: [{ id: "t1", employeeId: "e10" }, { id: "t2", employeeId: "e11" }],
    notifications: [], balanceAdjustments: [], payroll: [{ id: "p1", salary: 999999 }], cashflow: [{ id: "c1", amount: 777777 }],
    vouchers: [], blogs: [], soaUploads: []
  };
  store.find = async (name, predicate) => (rows[name] || []).find(predicate) || null;
  store.get = async (name, id) => (rows[name] || []).find(row => String(row.id) === String(id)) || null;
  store.list = async name => (rows[name] || []).map(row => ({ ...row }));
  store.create = async (name, row) => { (rows[name] || (rows[name] = [])).push(row); return row; };
  store.update = async (name, id, updates) => {
    const row = (rows[name] || []).find(item => String(item.id) === String(id));
    if (!row) return null;
    Object.assign(row, updates);
    return row;
  };
  store.remove = async (name, id) => {
    const list = rows[name] || [];
    const index = list.findIndex(row => String(row.id) === String(id));
    return index < 0 ? null : list.splice(index, 1)[0];
  };
  store.replace = async (name, values) => { rows[name] = values; return values.length; };
  try {
    let googleAccountEmail = "actianj@gmail.com";
    respond = (req, entry) => req.url === "/oauth2/v2/userinfo"
      ? { body: { email: googleAccountEmail, verified_email: true, name: "Verified ACTI Account" } }
      : googleDefault(req, entry);
    const state = signedState("signin-secret", {
      n: "f".repeat(64), t: Date.now(), r: "https://controlcenter.acti.ph/api/google/callback",
      purpose: "login", next: "/dashboard.html"
    });
    const callback = await get(route, `/api/google/callback?code=STAFF-CODE&state=${encodeURIComponent(state)}`, { cookie: oauthCookie("f".repeat(64)) });
    assert.equal(callback.statusCode, 302);
    assert.equal(rows.users.length, 1);
    assert.equal(rows.users[0].role, "staff");
    assert.equal(rows.sessions[0].accountRole, "staff");

    const sid = [].concat(callback.headers["set-cookie"]).map(value => /cc_sid=([^;]+)/.exec(value)).find(Boolean)[1];
    const bootstrap = require(path.join(ROOT, "api/data.js"));
    const data = require(path.join(ROOT, "api/data.js"));
    const boot = await get(bootstrap, "/api/bootstrap", { cookie: `cc_sid=${sid}` });
    const body = JSON.parse(boot.body);
    assert.equal(body.signedIn, true);
    assert.equal(body.user.role, "staff");
    assert.deepEqual(body.admins, []);
    assert.equal(body.collections.payroll.length, 0);
    assert.equal(body.collections.cashflow.length, 0);
    assert.equal(body.collections.leaves.length, 2, "supervisors can see leave approvals");
    assert.equal(body.collections.tasks.length, 2, "supervisors can see team tasks");
    assert.ok(body.collections.employees.every(employee => !Object.hasOwn(employee, "salary")));

    const payroll = await get(data, "/api/data/payroll", { cookie: `cc_sid=${sid}` });
    assert.equal(payroll.statusCode, 403);
    const tasks = await get(data, "/api/data/tasks", { cookie: `cc_sid=${sid}` });
    assert.deepEqual(JSON.parse(tasks.body).items.map(task => task.id), ["t1", "t2"]);

    rows.employees[0].type = "staff";
    rows.employees[0].designation = "Admin Staff";
    const standardStaffBoot = await get(bootstrap, "/api/bootstrap", { cookie: `cc_sid=${sid}` });
    const standardStaffData = JSON.parse(standardStaffBoot.body).collections;
    assert.deepEqual(standardStaffData.leaves.map(item => item.id), ["l1"]);
    assert.deepEqual(standardStaffData.tasks.map(item => item.id), ["t1"]);

    const sync = require(path.join(ROOT, "api/sync.js"));
    const syncRes = makeRes();
    await sync({
      method: "POST", url: "/api/sync", headers: { cookie: `cc_sid=${sid}` },
      body: { collections: {
        payroll: [{ id: "p1", salary: 1 }],
        tasks: [{ id: "t1", employeeId: "e10", title: "tampered" }, { id: "t2", employeeId: "e11" }]
      } }
    }, syncRes);
    assert.equal(syncRes.statusCode, 207);
    assert.equal(rows.payroll[0].salary, 999999, "staff sync cannot overwrite payroll");
    assert.equal(rows.tasks[0].title, undefined, "staff sync cannot write another employee's task");

    rows.users.push({ id: "u-admin", email: "billing.admin@gmail.com", name: "Billing Admin", role: "admin", status: "active" });
    rows.admins.push({ id: "a-admin", email: "billing.admin@gmail.com", name: "Billing Admin", role: "admin", status: "active", permissions: ["invoice"] });
    googleAccountEmail = "billing.admin@gmail.com";
    const adminState = signedState("signin-secret", {
      n: "g".repeat(64), t: Date.now(), r: "https://controlcenter.acti.ph/api/google/callback",
      purpose: "login", next: "/dashboard.html"
    });
    const adminCallback = await get(route, `/api/google/callback?code=ADMIN-CODE&state=${encodeURIComponent(adminState)}`, { cookie: oauthCookie("g".repeat(64)) });
    assert.equal(adminCallback.statusCode, 302);
    assert.equal(rows.sessions.at(-1).accountRole, "admin", "an active Admins & Permissions account can sign in too");
    const adminSid = [].concat(adminCallback.headers["set-cookie"]).map(value => /cc_sid=([^;]+)/.exec(value)).find(Boolean)[1];
    const adminBoot = JSON.parse((await get(bootstrap, "/api/bootstrap", { cookie: `cc_sid=${adminSid}` })).body);
    assert.deepEqual(adminBoot.admins, [{ id: "a-admin", email: "billing.admin@gmail.com", name: "Billing Admin", role: "admin", status: "active", permissions: ["invoice"] }]);
    assert.equal(adminBoot.collections.cashflow.length, 0, "module permissions also constrain server bootstrap data");
    const cashflowDenied = await get(data, "/api/data/cashflow", { cookie: `cc_sid=${adminSid}` });
    assert.equal(cashflowDenied.statusCode, 403);
    const adminsRoute = require(path.join(ROOT, "api/admins.js"));
    const adminsDenied = await get(adminsRoute, "/api/admins", { cookie: `cc_sid=${adminSid}` });
    assert.equal(adminsDenied.statusCode, 403);

    googleAccountEmail = "actianj@gmail.com";
    rows.employees[0].status = "Inactive";
    const expiredStaffSession = await get(auth, "/api/auth/session", { cookie: `cc_sid=${sid}` });
    assert.equal(expiredStaffSession.statusCode, 401, "removed or inactive roster users lose access on the next request");
  } finally {
    Object.assign(store, saved);
  }
});

/* ---------- which sender is used ---------- */

test("gmailMode: none, service-account (legacy) or oauth", () => {
  assert.equal(load({ GOOGLE_SENDER_EMAIL: SENDER }).google.gmailMode(), "none");
  assert.equal(load({ GOOGLE_SENDER_EMAIL: SENDER, GOOGLE_SERVICE_ACCOUNT_JSON: SA_JSON }).google.gmailMode(), "service-account");
  assert.equal(load(GOOGLE_ENV).google.gmailMode(), "oauth");
  // OAuth wins when both are configured
  assert.equal(load({ ...GOOGLE_ENV, GOOGLE_SERVICE_ACCOUNT_JSON: SA_JSON }).google.gmailMode(), "oauth");
  // three of three: a partial OAuth setup does not count
  assert.equal(load({ GOOGLE_SENDER_EMAIL: SENDER, GOOGLE_OAUTH_CLIENT_ID: OAUTH.GOOGLE_OAUTH_CLIENT_ID }).google.gmailMode(), "none");
});

test("sendMail: clear error when Gmail is not configured (no crash, no request)", async () => {
  let m = load({ GOOGLE_SENDER_EMAIL: SENDER });
  let sent = await m.mailer.sendMail(MAIL);
  assert.equal(sent.ok, false);
  assert.equal(sent.code, "gmail_not_configured");
  assert.match(sent.error, /GOOGLE_OAUTH_CLIENT_ID/);

  m = load({ ...OAUTH }); // GOOGLE_SENDER_EMAIL missing
  sent = await m.mailer.sendMail(MAIL);
  assert.equal(sent.ok, false);
  assert.equal(sent.code, "gmail_not_configured");
  assert.match(sent.error, /GOOGLE_SENDER_EMAIL/);
  assert.equal(calls.length, 0);
});

/* ---------- sending with the user's refresh token ---------- */

test("sendMail: OAuth sends as the authorized user and reuses the access token", async () => {
  const { mailer } = load(GOOGLE_ENV); // no service account at all
  const first = await mailer.sendMail(MAIL);
  const second = await mailer.sendMail(MAIL);
  assert.deepEqual([first.ok, first.id, second.ok, second.id], [true, "msg-1", true, "msg-1"]);

  assert.equal(tokenCalls().length, 1, "the access token is cached");
  assert.equal(tokenCalls()[0].method, "POST");
  assert.deepEqual(tokenCalls()[0].form, {
    grant_type: "refresh_token",
    client_id: OAUTH.GOOGLE_OAUTH_CLIENT_ID,
    client_secret: OAUTH.GOOGLE_OAUTH_CLIENT_SECRET,
    refresh_token: OAUTH.GOOGLE_OAUTH_REFRESH_TOKEN
  });
  assert.equal(sendCalls().length, 2);
  assert.equal(sendCalls()[0].auth, "Bearer user-token-1");

  const mime = Buffer.from(JSON.parse(sendCalls()[0].body).raw, "base64url").toString("utf8");
  assert.match(mime, /^From: .*<management@actinst\.com>/m);
  assert.match(mime, /^To: .*<student@example\.com>/m);
  assert.match(mime, /^Subject: We received your concern \(TKT-2026-0001\)/m);

  // the service account is never asked for a token
  assert.equal(tokenCalls().filter(c => c.form.grant_type.includes("jwt-bearer")).length, 0);
});

test("sendMail: revoked refresh token (invalid_grant) asks for a new connect", async () => {
  const { mailer } = load(GOOGLE_ENV);
  respond = (req, entry) => req.url === "/token"
    ? { status: 400, body: { error: "invalid_grant", error_description: "Token has been expired or revoked." } }
    : googleDefault(req, entry);
  const sent = await mailer.sendMail(MAIL);
  assert.equal(sent.ok, false);
  assert.equal(sent.code, "gmail_reauth_required");
  assert.match(sent.error, /\/api\/google\/connect/);
  assert.equal(sendCalls().length, 0);
});

test("sendMail: a wrong client secret is reported as a configuration problem", async () => {
  const { mailer } = load(GOOGLE_ENV);
  respond = (req, entry) => req.url === "/token"
    ? { status: 401, body: { error: "invalid_client", error_description: "The OAuth client was not found." } }
    : googleDefault(req, entry);
  const sent = await mailer.sendMail(MAIL);
  assert.equal(sent.ok, false);
  assert.equal(sent.code, undefined);
  assert.match(sent.error, /GOOGLE_OAUTH_CLIENT_SECRET/);
});

test("sendMail: an expired access token is refreshed once and the send is retried", async () => {
  const { mailer } = load(GOOGLE_ENV);
  let tokens = 0;
  let sends = 0;
  respond = (req, entry) => {
    if (req.url === "/token") { tokens += 1; return { body: { access_token: `user-token-${tokens}`, expires_in: 3600 } }; }
    if (req.url === "/gmail/v1/users/me/messages/send") {
      sends += 1;
      return sends === 1 ? { status: 401, body: { error: { code: 401, message: "Invalid Credentials" } } } : { body: { id: "msg-2" } };
    }
    return googleDefault(req, entry);
  };
  const sent = await mailer.sendMail(MAIL);
  assert.deepEqual([sent.ok, sent.id], [true, "msg-2"]);
  assert.equal(tokens, 2);
  assert.equal(sends, 2);
  assert.equal(sendCalls()[1].auth, "Bearer user-token-2");
});

test("sendMail: a second 401 means the grant is gone", async () => {
  const { mailer } = load(GOOGLE_ENV);
  respond = (req, entry) => {
    if (req.url === "/token") return { body: { access_token: "user-token", expires_in: 3600 } };
    if (req.url === "/gmail/v1/users/me/messages/send") return { status: 401, body: { error: { code: 401, message: "Invalid Credentials" } } };
    return googleDefault(req, entry);
  };
  const sent = await mailer.sendMail(MAIL);
  assert.equal(sent.ok, false);
  assert.equal(sent.code, "gmail_reauth_required");
  assert.equal(sendCalls().length, 2, "one retry, then it stops");
});

test("sendMail: warns when another mailbox consented, but still sends", async () => {
  const { mailer } = load(GOOGLE_ENV);
  respond = (req, entry) => req.url === "/gmail/v1/users/me/profile"
    ? { body: { emailAddress: "someone.else@actinst.com" } }
    : googleDefault(req, entry);
  const { result, lines } = await captureLogs(() => mailer.sendMail(MAIL));
  assert.equal(result.ok, true);
  assert.ok(lines.some(line => line.includes("someone.else@actinst.com") && line.includes("gmail")), "a warning names the other mailbox");
  assert.ok(!lines.some(line => line.includes(OAUTH.GOOGLE_OAUTH_CLIENT_SECRET) || line.includes(OAUTH.GOOGLE_OAUTH_REFRESH_TOKEN)), "no secret in the logs");
});

/* ---------- legacy fallback ---------- */

test("sendMail: without the OAuth token it falls back to the service account", async () => {
  const { google, mailer } = load({ GOOGLE_SENDER_EMAIL: SENDER, GOOGLE_SERVICE_ACCOUNT_JSON: SA_JSON });
  assert.equal(google.gmailMode(), "service-account");
  const sent = await mailer.sendMail(MAIL);
  assert.deepEqual([sent.ok, sent.id], [true, "msg-1"]);

  assert.equal(tokenCalls().length, 1);
  assert.equal(tokenCalls()[0].form.grant_type, "urn:ietf:params:oauth:grant-type:jwt-bearer");
  const claims = JSON.parse(Buffer.from(tokenCalls()[0].form.assertion.split(".")[1], "base64url").toString("utf8"));
  assert.equal(claims.sub, SENDER);
  assert.equal(claims.scope, "https://www.googleapis.com/auth/gmail.send");
  assert.equal(sendCalls()[0].auth, "Bearer sa-token");
});

/* ---------- one sign-in refused by Google ---------- */

const BOTH_ENV = { ...GOOGLE_ENV, GOOGLE_SERVICE_ACCOUNT_JSON: SA_JSON };
const REFUSED = {
  status: 400,
  body: {
    error: "unauthorized_client",
    error_description: "Client is unauthorized to retrieve access tokens using this method, or client not authorized for any of the scopes requested."
  }
};

test("sendMail: a service account that may not act as the mailbox is reported with the fix", async () => {
  const { mailer } = load({ GOOGLE_SENDER_EMAIL: SENDER, GOOGLE_SERVICE_ACCOUNT_JSON: SA_JSON });
  respond = (req, entry) => (req.url === "/token" ? REFUSED : googleDefault(req, entry));

  const sent = await mailer.sendMail(MAIL);
  assert.equal(sent.ok, false);
  assert.equal(sent.code, "gmail_unauthorized");
  assert.match(sent.error, /not allowed to send e-mail as management@actinst\.com/);
  assert.match(sent.error, /Domain-wide delegation/);
  assert.match(sent.error, /gmail\.send/);
  assert.match(sent.error, /Client is unauthorized/);
  assert.equal(sendCalls().length, 0);
  assert.equal(tokenCalls().length, 1, "no other sign-in is configured");
});

test("sendMail: an OAuth client Google refuses falls back to the service account", async () => {
  const { mailer } = load(BOTH_ENV);
  respond = (req, entry) => (req.url === "/token" && entry.form.grant_type === "refresh_token" ? REFUSED : googleDefault(req, entry));

  const sent = await mailer.sendMail(MAIL);
  assert.deepEqual([sent.ok, sent.id], [true, "msg-1"]);
  assert.deepEqual(tokenCalls().map(c => c.form.grant_type), ["refresh_token", "urn:ietf:params:oauth:grant-type:jwt-bearer"]);
  assert.equal(sendCalls().length, 1);
  assert.equal(sendCalls()[0].auth, "Bearer sa-token");
  const claims = JSON.parse(Buffer.from(tokenCalls()[1].form.assertion.split(".")[1], "base64url").toString("utf8"));
  assert.equal(claims.sub, SENDER);
});

test("sendMail: when both sign-ins are refused the error names both", async () => {
  const { mailer } = load(BOTH_ENV);
  respond = (req, entry) => (req.url === "/token" ? REFUSED : googleDefault(req, entry));

  const sent = await mailer.sendMail(MAIL);
  assert.equal(sent.ok, false);
  assert.equal(sent.code, "gmail_unauthorized");
  assert.match(sent.error, /does not allow this OAuth client/);
  assert.match(sent.error, /service-account sign-in was refused as well/);
  assert.equal(sendCalls().length, 0);
  assert.equal(tokenCalls().length, 2);
});

test("sendMail: a Gmail error is not retried through the service account", async () => {
  const { mailer } = load(BOTH_ENV);
  respond = (req, entry) => {
    if (req.url === "/gmail/v1/users/me/messages/send") return { status: 403, body: { error: { code: 403, message: "Insufficient Permission" } } };
    return googleDefault(req, entry);
  };

  const sent = await mailer.sendMail(MAIL);
  assert.equal(sent.ok, false);
  assert.equal(sent.code, undefined);
  assert.match(sent.error, /Insufficient Permission/);
  assert.equal(tokenCalls().length, 1);
  assert.equal(sendCalls().length, 1);
});

test("sendMail: a wrong client secret is not hidden by the service account", async () => {
  const { mailer } = load(BOTH_ENV);
  respond = (req, entry) => req.url === "/token" && entry.form.grant_type === "refresh_token"
    ? { status: 401, body: { error: "invalid_client", error_description: "The OAuth client was not found." } }
    : googleDefault(req, entry);

  const sent = await mailer.sendMail(MAIL);
  assert.equal(sent.ok, false);
  assert.match(sent.error, /GOOGLE_OAUTH_CLIENT_SECRET/);
  assert.equal(tokenCalls().length, 1);
  assert.equal(sendCalls().length, 0);
});

/* ---------- connect flow ---------- */

test("connect: hidden without CRON_SECRET, 401 with the wrong key", async () => {
  let { route } = load({ ...GOOGLE_ENV });
  let res = await get(route, "/api/google/connect?key=anything");
  assert.equal(res.statusCode, 404);

  ({ route } = load({ ...GOOGLE_ENV, CRON_SECRET: "s3cret" }));
  res = await get(route, "/api/google/connect?key=wrong");
  assert.equal(res.statusCode, 401);
  res = await get(route, "/api/google/connect");
  assert.equal(res.statusCode, 401);
  assert.equal(calls.length, 0);
});

test("connect: needs the OAuth client id and secret", async () => {
  const { route } = load({ CRON_SECRET: "s3cret", GOOGLE_SENDER_EMAIL: SENDER, GOOGLE_OAUTH_CLIENT_ID: OAUTH.GOOGLE_OAUTH_CLIENT_ID });
  const res = await get(route, "/api/google/connect?key=s3cret");
  assert.equal(res.statusCode, 503);
  assert.match(res.body, /GOOGLE_OAUTH_CLIENT_SECRET/);
});

test("connect: redirects to Google with offline access and a signed state", async () => {
  const { route } = load({ ...GOOGLE_ENV, CRON_SECRET: "s3cret" });
  const res = await get(route, "/api/google/connect?key=s3cret");
  assert.equal(res.statusCode, 302);
  assert.equal(res.headers["cache-control"], "no-store");

  const location = new URL(res.headers.location);
  assert.equal(location.origin + location.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  const q = location.searchParams;
  assert.equal(q.get("client_id"), OAUTH.GOOGLE_OAUTH_CLIENT_ID);
  assert.equal(q.get("redirect_uri"), "https://controlcenter.acti.ph/api/google/callback");
  assert.equal(q.get("response_type"), "code");
  assert.deepEqual(q.get("scope").split(" "), [
    "https://www.googleapis.com/auth/gmail.send",
    "https://www.googleapis.com/auth/blogger",
    "https://www.googleapis.com/auth/drive",
    "https://www.googleapis.com/auth/spreadsheets"
  ], "the token is asked for the four scopes the Control Center uses");
  assert.equal(q.get("access_type"), "offline");
  assert.equal(q.get("prompt"), "consent");
  assert.equal(q.get("client_secret"), null);

  const [body, signature] = q.get("state").split(".");
  const expected = crypto.createHmac("sha256", "s3cret").update(body).digest("base64url");
  assert.equal(signature, expected, "state is signed with CRON_SECRET");
  const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  assert.match(payload.n, /^[0-9a-f]{64}$/);
  assert.equal(payload.r, "https://controlcenter.acti.ph/api/google/callback");
});

test("connect: GOOGLE_OAUTH_REDIRECT_URI overrides the request host; dry=1 returns the link", async () => {
  const { route } = load({ ...GOOGLE_ENV, CRON_SECRET: "s3cret", GOOGLE_OAUTH_REDIRECT_URI: "https://controlcenter.acti.ph/api/google/callback" });
  const res = await get(route, "/api/google/connect?key=s3cret&dry=1", { "x-forwarded-host": "controlcenter-preview.vercel.app" });
  assert.equal(res.statusCode, 200);
  const data = JSON.parse(res.body);
  assert.equal(data.redirectUri, "https://controlcenter.acti.ph/api/google/callback");
  assert.equal(new URL(data.authUrl).searchParams.get("redirect_uri"), "https://controlcenter.acti.ph/api/google/callback");
});

/* ---------- callback ---------- */

const ALL_SCOPES = [
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/blogger",
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/spreadsheets"
];

async function stateFromConnect(route, key = "s3cret") {
  const res = await get(route, `/api/google/connect?key=${key}&dry=1`);
  return new URL(JSON.parse(res.body).authUrl).searchParams.get("state");
}

test("callback: exchanges the code and shows the refresh token once", async () => {
  const { route } = load({ ...GOOGLE_ENV, CRON_SECRET: "s3cret" });
  const state = await stateFromConnect(route);
  calls = [];

  const res = await get(route, `/api/google/callback?code=AUTH-CODE&state=${encodeURIComponent(state)}&scope=${encodeURIComponent(ALL_SCOPES.join(" "))}`);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers["cache-control"], "no-store");
  assert.match(res.headers["x-robots-tag"], /noindex/);
  assert.equal(res.headers["referrer-policy"], "no-referrer");
  assert.equal(count(res.body, "1//new-refresh"), 1, "the refresh token is shown exactly once");
  assert.match(res.body, /GOOGLE_OAUTH_REFRESH_TOKEN/);
  assert.ok(!res.body.includes("fresh-access"), "the access token is not shown");
  assert.ok(!res.body.includes(OAUTH.GOOGLE_OAUTH_CLIENT_SECRET), "the client secret is not shown");
  assert.ok(!res.body.includes("AUTH-CODE"), "the authorization code is not shown");
  assert.match(res.body, new RegExp(SENDER.replace(".", "\\.")), "names the mailbox that consented");
  assert.match(res.body, /Scopes: <code>gmail\.send<\/code>, <code>blogger<\/code>, <code>drive<\/code>, <code>spreadsheets<\/code>/);
  assert.doesNotMatch(res.body, /does <strong>not<\/strong> include/, "every scope was granted");

  assert.equal(tokenCalls().length, 1);
  assert.deepEqual(tokenCalls()[0].form, {
    grant_type: "authorization_code",
    code: "AUTH-CODE",
    client_id: OAUTH.GOOGLE_OAUTH_CLIENT_ID,
    client_secret: OAUTH.GOOGLE_OAUTH_CLIENT_SECRET,
    redirect_uri: "https://controlcenter.acti.ph/api/google/callback"
  });
});

test("callback: a token without the Blogger scopes is flagged before it is copied", async () => {
  const { route } = load({ ...GOOGLE_ENV, CRON_SECRET: "s3cret" });
  const state = await stateFromConnect(route);
  const res = await get(route, `/api/google/callback?code=AUTH-CODE&state=${encodeURIComponent(state)}&scope=${encodeURIComponent("https://www.googleapis.com/auth/gmail.send")}`);
  assert.equal(res.statusCode, 200);
  assert.match(res.body, /does <strong>not<\/strong> include <code>blogger<\/code>, <code>drive<\/code>, <code>spreadsheets<\/code>/);
  assert.match(res.body, /Blogger Automation needs it/);
});

test("callback: a tampered, foreign or expired state is refused before any token request", async () => {
  const { route } = load({ ...GOOGLE_ENV, CRON_SECRET: "s3cret" });
  const good = await stateFromConnect(route);
  const tampered = good.slice(0, -4) + "AAAA";
  const foreign = signedState("another-secret", { n: "a".repeat(64), t: Date.now(), r: "https://controlcenter.acti.ph/api/google/callback" });
  const expired = signedState("s3cret", { n: "b".repeat(64), t: Date.now() - 20 * 60 * 1000, r: "https://controlcenter.acti.ph/api/google/callback" });
  calls = [];

  for (const state of [tampered, foreign, expired, "", "not-a-state"]) {
    const res = await get(route, `/api/google/callback?code=AUTH-CODE&state=${encodeURIComponent(state)}`);
    assert.equal(res.statusCode, 400, `state: ${state.slice(0, 12)}`);
    assert.ok(!res.body.includes("AUTH-CODE"));
  }
  assert.equal(tokenCalls().length, 0);
});

test("callback: a refused consent screen ends cleanly", async () => {
  const { route } = load({ ...GOOGLE_ENV, CRON_SECRET: "s3cret" });
  const res = await get(route, "/api/google/callback?error=access_denied&state=whatever");
  assert.equal(res.statusCode, 400);
  assert.match(res.body, /access_denied/);
  assert.equal(tokenCalls().length, 0);
});

test("callback: explains when Google returns no refresh token", async () => {
  const { route } = load({ ...GOOGLE_ENV, CRON_SECRET: "s3cret" });
  respond = (req, entry) => req.url === "/token" ? { body: { access_token: "fresh-access", expires_in: 3600 } } : googleDefault(req, entry);
  const state = await stateFromConnect(route);
  const res = await get(route, `/api/google/callback?code=AUTH-CODE&state=${encodeURIComponent(state)}`);
  assert.equal(res.statusCode, 200);
  assert.match(res.body, /myaccount\.google\.com\/permissions/);
  assert.ok(!res.body.includes("fresh-access"));
});

test("callback: a rejected code reports Google's reason, without the code", async () => {
  const { route } = load({ ...GOOGLE_ENV, CRON_SECRET: "s3cret" });
  respond = (req, entry) => req.url === "/token"
    ? { status: 400, body: { error: "invalid_grant", error_description: "Bad Request" } }
    : googleDefault(req, entry);
  const state = await stateFromConnect(route);
  const res = await get(route, `/api/google/callback?code=AUTH-CODE&state=${encodeURIComponent(state)}`);
  assert.equal(res.statusCode, 502);
  assert.match(res.body, /Bad Request/);
  assert.ok(!res.body.includes("AUTH-CODE"));
});

test("callback: warns when another mailbox consented", async () => {
  /* The account behind the token is read from Drive now (gmail.send cannot
     read a mailbox), so that is where a wrong account must show up. */
  const { route } = load({ ...GOOGLE_ENV, CRON_SECRET: "s3cret" });
  respond = (req, entry) => String(req.url).startsWith("/drive/v3/about")
    ? { body: { user: { emailAddress: "someone.else@actinst.com" } } }
    : googleDefault(req, entry);
  const state = await stateFromConnect(route);
  const res = await get(route, `/api/google/callback?code=AUTH-CODE&state=${encodeURIComponent(state)}`);
  assert.equal(res.statusCode, 200);
  assert.match(res.body, /someone\.else@actinst\.com/);
  assert.match(res.body, /sign(ed)? in as management@actinst\.com/i);
});

test("the connect flow never writes secrets to the logs", async () => {
  const { route } = load({ ...GOOGLE_ENV, CRON_SECRET: "s3cret" });
  const { lines } = await captureLogs(async () => {
    const state = await stateFromConnect(route);
    await get(route, `/api/google/callback?code=AUTH-CODE&state=${encodeURIComponent(state)}`);
  });
  const secrets = [OAUTH.GOOGLE_OAUTH_CLIENT_SECRET, OAUTH.GOOGLE_OAUTH_REFRESH_TOKEN, "1//new-refresh", "fresh-access", "s3cret", "AUTH-CODE"];
  for (const line of lines) for (const value of secrets) assert.ok(!line.includes(value), `a log line leaked ${value}`);
});

test("callback: names the account from Drive, because gmail.send cannot read a mailbox", async () => {
  /* The four-scope token cannot call /gmail/v1/users/me/profile: gmail.send
     does not permit reading a mailbox. It CAN call drive's about endpoint,
     because auth/drive is one of the four scopes. The token page must not say
     "unknown" - it exists so the operator can see WHICH account consented. */
  const { route } = load({ ...GOOGLE_ENV, CRON_SECRET: "s3cret" });
  let profileAsked = false;
  respond = (req, entry) => {
    if (req.url === "/gmail/v1/users/me/profile") {
      profileAsked = true;
      return { status: 403, body: { error: { code: 403, message: "Request had insufficient authentication scopes.", errors: [{ reason: "insufficientPermissions" }] } } };
    }
    if (String(req.url).startsWith("/drive/v3/about")) {
      return { body: { user: { emailAddress: SENDER, displayName: "ACTI Management" } } };
    }
    return googleDefault(req, entry);
  };
  const state = await stateFromConnect(route);
  const res = await get(route, `/api/google/callback?code=AUTH-CODE&state=${encodeURIComponent(state)}`);
  assert.equal(res.statusCode, 200);
  assert.match(res.body, /Authorized account: <strong>management@actinst\.com<\/strong>/);
  assert.ok(!res.body.includes("unknown"), "the page must not answer 'unknown' for the account it just authorized");
  assert.equal(profileAsked, false, "Gmail's profile endpoint is not usable on a send-only token");
});

test("callback: falls back to the mailbox when Drive does not answer", async () => {
  const { route } = load({ ...GOOGLE_ENV, CRON_SECRET: "s3cret" });
  respond = (req, entry) => {
    if (String(req.url).startsWith("/drive/v3/about")) {
      return { status: 403, body: { error: { code: 403, message: "insufficient", errors: [{ reason: "insufficientPermissions" }] } } };
    }
    return googleDefault(req, entry);
  };
  const state = await stateFromConnect(route);
  const res = await get(route, `/api/google/callback?code=AUTH-CODE&state=${encodeURIComponent(state)}`);
  assert.equal(res.statusCode, 200);
  assert.match(res.body, /Authorized account: <strong>management@actinst\.com<\/strong>/);
});

test("a Blogger-owned OAuth client does not disturb the shared Student Concerns client", async () => {
  /* The whole point of BLOGGER_OAUTH_*: migrate Blogger Automation to another
     Cloud project while the Concerns notices keep running on the old one. If
     the two ever share state the change is worthless, so this pins the split:
       - oauthClient() must keep returning the SHARED trio
       - bloggerClient() must return the BLOGGER trio
       - sendMail() (Concerns) must keep using the shared one
  */
  const { google } = load({
    ...GOOGLE_ENV,
    BLOGGER_OAUTH_CLIENT_ID: "blogger-client-id.apps.googleusercontent.com",
    BLOGGER_OAUTH_CLIENT_SECRET: "blogger-secret",
    BLOGGER_OAUTH_REFRESH_TOKEN: "1//blogger-refresh"
  });
  assert.equal(google.oauthClient().clientId, OAUTH.GOOGLE_OAUTH_CLIENT_ID, "Concerns keeps the shared id");
  assert.equal(google.oauthClient().clientSecret, OAUTH.GOOGLE_OAUTH_CLIENT_SECRET);
  assert.equal(google.oauthClient().refreshToken, OAUTH.GOOGLE_OAUTH_REFRESH_TOKEN);
  assert.equal(google.bloggerClient().clientId, "blogger-client-id.apps.googleusercontent.com");
  assert.equal(google.bloggerClient().refreshToken, "1//blogger-refresh");
});

test("without BLOGGER_OAUTH_* the Blogger client falls back to the shared one", async () => {
  const { google } = load(GOOGLE_ENV);
  assert.deepEqual(google.bloggerClient(), google.oauthClient());
});

test("a half-configured BLOGGER_OAUTH_* trio is ignored rather than half-used", async () => {
  /* Two of three values is the dangerous shape: it looks configured but cannot
     mint a token. blogClient() must fall back to the working shared client. */
  const { google } = load({ ...GOOGLE_ENV, BLOGGER_OAUTH_CLIENT_ID: "only-an-id", BLOGGER_OAUTH_CLIENT_SECRET: "only-a-secret" });
  assert.deepEqual(google.bloggerClient(), google.oauthClient());
});

test("the connect link mints the token through the Blogger client when it exists", async () => {
  /* The consent screen names a client id, and the callback exchanges the code
     with that same client. When Blogger owns one, the token it hands out must
     belong to that client — otherwise the new token cannot be used by the
     module it was minted for. */
  const env = { ...GOOGLE_ENV, CRON_SECRET: "s3cret",
    BLOGGER_OAUTH_CLIENT_ID: "blogger-client-id.apps.googleusercontent.com",
    BLOGGER_OAUTH_CLIENT_SECRET: "blogger-secret",
    BLOGGER_OAUTH_REFRESH_TOKEN: "1//blogger-refresh" };
  const { route } = load(env);
  const res = await get(route, "/api/google/connect?key=s3cret&dry=1");
  assert.equal(res.statusCode, 200);
  const authUrl = new URL(JSON.parse(res.body).authUrl);
  assert.equal(authUrl.searchParams.get("client_id"), "blogger-client-id.apps.googleusercontent.com");
  assert.equal(authUrl.searchParams.get("client_id") === OAUTH.GOOGLE_OAUTH_CLIENT_ID, false,
    "the shared client must not be used for the Blogger token");
});

test("a broken Blogger client cannot stop a Student Concerns notice", async () => {
  /* The migration's safety property, stated as a test. Blogger moves to a new
     Cloud project; its refresh token is new and can be wrong, revoked or from
     another client. None of that may reach the Concerns mailer, which keeps
     sending through the old, working values. */
  const env = { ...GOOGLE_ENV,
    BLOGGER_OAUTH_CLIENT_ID: "blogger-client-id.apps.googleusercontent.com",
    BLOGGER_OAUTH_CLIENT_SECRET: "blogger-secret",
    BLOGGER_OAUTH_REFRESH_TOKEN: "1//blogger-refresh" };
  const { mailer } = load(env);
  respond = (req, entry) => {
    // The Blogger trio is bogus: Google rejects it outright.
    if (entry.form && entry.form.refresh_token === "1//blogger-refresh") {
      return { status: 400, body: { error: "invalid_grant", error_description: "Token has been expired or revoked." } };
    }
    return googleDefault(req, entry);
  };
  const sent = await mailer.sendMail(MAIL);
  assert.equal(sent.ok, true, "the Concerns notice must still go out");
  const used = tokenCalls().find(c => c.form && c.form.grant_type === "refresh_token");
  assert.equal(used.form.refresh_token, OAUTH.GOOGLE_OAUTH_REFRESH_TOKEN, "and through the shared token");
  assert.equal(used.form.client_id, OAUTH.GOOGLE_OAUTH_CLIENT_ID, "never the Blogger client");
});

test("with no Blogger client of its own, the connect link uses the shared one", async () => {
  const { route } = load({ ...GOOGLE_ENV, CRON_SECRET: "s3cret" });
  const res = await get(route, "/api/google/connect?key=s3cret&dry=1");
  assert.equal(res.statusCode, 200);
  const authUrl = new URL(JSON.parse(res.body).authUrl);
  assert.equal(authUrl.searchParams.get("client_id"), OAUTH.GOOGLE_OAUTH_CLIENT_ID);
});

test("other methods and paths are refused", async () => {
  const { route } = load({ ...GOOGLE_ENV, CRON_SECRET: "s3cret" });
  const res = makeRes();
  await route({ method: "POST", url: "/api/google/connect?key=s3cret", headers: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal((await get(route, "/api/google")).statusCode, 404);
  assert.equal((await get(route, "/api/google/other")).statusCode, 404);
});

test("a Preview branch host uses its own callback, and only a known host is accepted", async () => {
  const { auth } = load({ ...GOOGLE_ENV, CRON_SECRET: "signin-secret" });

  /* the preview branch keeps the cookie and the callback on the same host */
  const branchHost = "controlcenter-git-arena-515fd9af-controlcenter-iispookyii.vercel.app";
  const branch = await get(auth, "/api/auth/google/start", { "x-forwarded-host": branchHost });
  assert.equal(branch.statusCode, 302);
  const branchUrl = new URL(branch.headers.location);
  assert.equal(branchUrl.searchParams.get("redirect_uri"), `https://${branchHost}/api/google/callback`);

  /* production keeps its own address */
  const production = await get(auth, "/api/auth/google/start", { host: "controlcenter.acti.ph", "x-forwarded-host": "controlcenter.acti.ph" });
  assert.equal(new URL(production.headers.location).searchParams.get("redirect_uri"), "https://controlcenter.acti.ph/api/google/callback");

  /* an address nobody registered is refused instead of guessed */
  const stranger = await get(auth, "/api/auth/google/start", { "x-forwarded-host": "controlcenter-git-arena-deadbeef-controlcenter-iispookyii.vercel.app" });
  assert.equal(stranger.statusCode, 400);
  assert.match(stranger.body, /not configured for Google OAuth/);
});

test("a student signs in with Google only when an application already carries that e-mail", async () => {
  const { route } = load({
    ...GOOGLE_ENV, CRON_SECRET: "signin-secret",
    STUDENT_SESSION_SECRET: "student-secret-that-is-long-enough",
    EXAM_MEMBERSHIP_API: "on",
    GOOGLE_OAUTH_REDIRECT_URI: "https://controlcenter.acti.ph/api/google/callback"
  });
  const store = require(path.join(ROOT, "api/_store.js"));
  const saved = { list: store.list };
  const rows = {
    applications: [
      { id: "app_1", type: "exam", email: "maria@example.invalid", status: "submitted", program: "CFMA", batch: "CFMA BATCH 42" }
    ]
  };
  store.list = async name => (rows[name] || []);
  const studentState = nonce => signedState("signin-secret", {
    n: nonce, t: Date.now(), r: "https://controlcenter.acti.ph/api/google/callback",
    purpose: "student", next: "/student.html"
  });
  const asAccount = email => {
    respond = (req, entry) => (req.url === "/oauth2/v2/userinfo"
      ? { body: { email, verified_email: true, name: "Student" } }
      : googleDefault(req, entry));
  };

  try {
    /* 1. the start link: the registered callback, a signed state, and the
          identity scopes — never the Drive/Gmail ones */
    const start = await get(route, "/api/google/student?next=/student.html");
    assert.equal(start.statusCode, 302);
    const authUrl = new URL(start.headers.location);
    assert.equal(authUrl.origin, "https://accounts.google.com");
    assert.equal(authUrl.searchParams.get("client_id"), OAUTH.GOOGLE_OAUTH_CLIENT_ID);
    assert.equal(authUrl.searchParams.get("redirect_uri"), "https://controlcenter.acti.ph/api/google/callback");
    assert.equal(authUrl.searchParams.get("scope"), "openid email profile");
    assert.equal(authUrl.searchParams.get("prompt"), "select_account");
    const payload = JSON.parse(Buffer.from(authUrl.searchParams.get("state").split(".")[0], "base64url").toString("utf8"));
    assert.equal(payload.purpose, "student");
    assert.equal(payload.next, "/student.html");
    const startCookies = [].concat(start.headers["set-cookie"]);
    assert.ok(startCookies.some(cookie => /^cc_oauth_state=.+Max-Age=900/.test(cookie)));
    assert.ok(startCookies.some(cookie => /HttpOnly; SameSite=Lax; Domain=\.acti\.ph; Secure/.test(cookie)));

    /* 2. an address with no application is turned away, with a reason, and no
          token is handed out */
    asAccount("stranger@gmail.com");
    const refused = await get(route, `/api/google/callback?code=CODE&state=${encodeURIComponent(studentState("d".repeat(64)))}`, { cookie: oauthCookie("d".repeat(64)) });
    assert.equal(refused.statusCode, 302);
    assert.equal(refused.headers.location, "/student.html?auth_error=no_record");
    assert.doesNotMatch(refused.headers.location, /token/);

    /* 3. an address on a record gets a student session in the fragment */
    asAccount("maria@example.invalid");
    const accepted = await get(route, `/api/google/callback?code=CODE&state=${encodeURIComponent(studentState("e".repeat(64)))}`, { cookie: oauthCookie("e".repeat(64)) });
    assert.equal(accepted.statusCode, 302);
    assert.match(accepted.headers.location, /^\/student\.html#token=/);
    assert.equal(accepted.headers["referrer-policy"], "no-referrer");
    const token = decodeURIComponent(accepted.headers.location.split("#token=")[1]);
    assert.match(token, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);

    /* the token is the same one the claim code issues, so it reaches /me */
    const apps = require(path.join(ROOT, "api/applications.js"));
    const call = (url, headers) => {
      const req = { method: "GET", url, headers };
      const res = makeRes();
      return apps(req, res).then(() => res);
    };
    const mine = await call("/api/applications/me", { authorization: `Bearer ${token}` });
    assert.equal(mine.statusCode, 200);
    assert.equal(JSON.parse(mine.body).email, "maria@example.invalid");
    assert.equal(JSON.parse(mine.body).applications.length, 1);
    const anonymous = await call("/api/applications/me", {});
    assert.equal(anonymous.statusCode, 401);

    /* 4. a sign-in that did not start in this browser is refused */
    const stray = await get(route, `/api/google/callback?code=CODE&state=${encodeURIComponent(studentState("f".repeat(64)))}`);
    assert.equal(stray.statusCode, 302);
    assert.equal(stray.headers.location, "/student.html?auth_error=failed");

    /* 5. a Google account whose address is not confirmed is refused */
    respond = (req, entry) => (req.url === "/oauth2/v2/userinfo"
      ? { body: { email: "maria@example.invalid", verified_email: false } }
      : googleDefault(req, entry));
    const unverified = await get(route, `/api/google/callback?code=CODE&state=${encodeURIComponent(studentState("g".repeat(64)))}`, { cookie: oauthCookie("g".repeat(64)) });
    assert.equal(unverified.headers.location, "/student.html?auth_error=unverified");

    /* 6. cancelled on Google's screen is not an error page */
    const denied = await get(route, `/api/google/callback?error=access_denied&state=${encodeURIComponent(studentState("h".repeat(64)))}`, { cookie: oauthCookie("h".repeat(64)) });
    assert.equal(denied.statusCode, 302);
    assert.equal(denied.headers.location, "/student.html?auth_error=denied");
  } finally {
    Object.assign(store, saved);
  }
});

test("student Google sign-in says plainly when it is not configured", async () => {
  const { route } = load({ CRON_SECRET: "signin-secret" });
  const res = await get(route, "/api/google/student");
  assert.equal(res.statusCode, 503);
  assert.match(res.body, /GOOGLE_OAUTH_CLIENT_ID/);
  assert.match(res.body, /claim code/);
  /* and the callback cannot be used to mint a session either */
  const state = signedState("signin-secret", {
    n: "i".repeat(64), t: Date.now(), r: "https://controlcenter.acti.ph/api/google/callback",
    purpose: "student", next: "/student.html"
  });
  const cb = await get(route, `/api/google/callback?code=CODE&state=${encodeURIComponent(state)}`, { cookie: oauthCookie("i".repeat(64)) });
  assert.equal(cb.headers.location, "/student.html?auth_error=not_configured");
});

/* ---------- one OAuth client, one callback, every ACTI address ---------- */

const MEMBERSHIP = { host: "membership.acti.ph", "x-forwarded-host": "membership.acti.ph", "x-forwarded-proto": "https" };

test("membership.acti.ph signs in through the one registered callback and the shared domain cookie", async () => {
  const { auth, route } = load({
    ...GOOGLE_ENV, CRON_SECRET: "signin-secret",
    STUDENT_SESSION_SECRET: "student-secret-that-is-long-enough", EXAM_MEMBERSHIP_API: "on"
  });

  /* staff: no GOOGLE_OAUTH_REDIRECT_URI is set, which is exactly the state the
     real deployment is in — the address must still be served */
  const start = await get(auth, "/api/auth/google/start?next=%2Fdashboard.html", MEMBERSHIP);
  assert.equal(start.statusCode, 302);
  const authUrl = new URL(start.headers.location);
  assert.equal(authUrl.searchParams.get("redirect_uri"), "https://controlcenter.acti.ph/api/google/callback",
    "one registered callback serves every ACTI address");
  const payload = JSON.parse(Buffer.from(authUrl.searchParams.get("state").split(".")[0], "base64url").toString("utf8"));
  assert.equal(payload.origin, "membership.acti.ph", "the address the visitor came from is remembered in the signed state");
  const cookies = [].concat(start.headers["set-cookie"]);
  assert.ok(cookies.some(cookie => /cc_oauth_state=.+Domain=\.acti\.ph/.test(cookie)),
    "the nonce must survive the trip to the callback host");

  /* a student on the same address: the token comes back in the fragment, so it
     only needs to come back to the same address */
  const student = await get(route, "/api/google/student?next=/student.html", MEMBERSHIP);
  assert.equal(student.statusCode, 302, "student sign-in is offered on the same address");
  assert.equal(new URL(student.headers.location).searchParams.get("redirect_uri"), "https://controlcenter.acti.ph/api/google/callback");
  const studentPayload = JSON.parse(Buffer.from(new URL(student.headers.location).searchParams.get("state").split(".")[0], "base64url").toString("utf8"));
  assert.equal(studentPayload.origin, "membership.acti.ph");

  /* an address that is not ACTI at all is still refused, not guessed */
  const stranger = await get(auth, "/api/auth/google/start", { host: "evil.example", "x-forwarded-host": "evil.example" });
  assert.equal(stranger.statusCode, 400);
});

test("a sign-in that finishes on the callback host hands the visitor back to their own address, signed in", async () => {
  const { route } = load({ ...GOOGLE_ENV, CRON_SECRET: "signin-secret", VERCEL: "1", VERCEL_ENV: "production" });
  const store = require(path.join(ROOT, "api/_store.js"));
  const saved = { find: store.find, create: store.create, get: store.get, remove: store.remove };
  const rows = {
    users: [{ id: "u0", email: "actinst.admin@gmail.com", name: "ACTI Admin", role: "admin", status: "active" }],
    admins: [{ id: "a0", email: "actinst.admin@gmail.com", name: "ACTI Admin", role: "admin", status: "active" }],
    sessions: [], audit: []
  };
  store.find = async (name, predicate) => (rows[name] || []).find(predicate) || null;
  store.create = async (name, item) => { (rows[name] || (rows[name] = [])).push(item); return item; };
  store.get = async (name, id) => (rows[name] || []).find(item => String(item.id) === String(id)) || null;
  store.remove = async (name, id) => {
    const list = rows[name] || [];
    const i = list.findIndex(item => String(item.id) === String(id));
    return i < 0 ? null : list.splice(i, 1)[0];
  };
  try {
    const nonce = "b".repeat(64);
    const state = signedState("signin-secret", {
      n: nonce, t: Date.now(), r: "https://controlcenter.acti.ph/api/google/callback",
      purpose: "login", origin: "membership.acti.ph", next: "/dashboard.html#/membershipApps"
    });
    const res = await get(route, `/api/google/callback?code=CODE&state=${encodeURIComponent(state)}`, { cookie: oauthCookie(nonce) });
    assert.equal(res.statusCode, 302);
    assert.equal(res.headers.location, "https://membership.acti.ph/dashboard.html#/membershipApps",
      "the visitor is handed back to the address they started from");
    const cookies = [].concat(res.headers["set-cookie"]);
    const session = cookies.find(cookie => /^cc_sid=[^;]/.test(cookie));
    assert.ok(session, "a session cookie is issued");
    assert.match(session, /Domain=\.acti\.ph/, "the session is readable on every ACTI address");
    assert.ok(cookies.some(cookie => /^cc_sid=; Path=\/; Max-Age=0/.test(cookie)),
      "a host-only cookie from an older build is cleared so one name answers to one session");
    assert.ok(rows.sessions.length === 1);

    /* the same session is accepted on the address that started the sign-in */
    const sid = /^cc_sid=([^;]+)/.exec(session)[1];
    const auth = require(path.join(ROOT, "api/auth.js"));
    const session1 = await get(auth, "/api/auth/session", { ...MEMBERSHIP, cookie: `cc_sid=${sid}` });
    assert.equal(session1.statusCode, 200);
    assert.equal(JSON.parse(session1.body).user.email, "actinst.admin@gmail.com");

    /* a preview branch host is not inside .acti.ph, so it keeps its own host */
    const foreign = signedState("signin-secret", {
      n: "e".repeat(64), t: Date.now(), r: "https://controlcenter.acti.ph/api/google/callback",
      purpose: "login", origin: "controlcenter-git-arena-515fd9af-controlcenter-iispookyii.vercel.app", next: "/dashboard.html"
    });
    const foreignRes = await get(route, `/api/google/callback?code=CODE&state=${encodeURIComponent(foreign)}`, { cookie: oauthCookie("e".repeat(64)) });
    assert.equal(foreignRes.headers.location, "/dashboard.html",
      "a host whose cookie cannot follow the visitor stays on the callback host");
  } finally {
    Object.assign(store, saved);
  }
});

test("signing out on any ACTI address clears the shared session cookie", async () => {
  const { auth } = load({ ...GOOGLE_ENV, CRON_SECRET: "signin-secret", VERCEL: "1" });
  const store = require(path.join(ROOT, "api/_store.js"));
  const saved = { remove: store.remove };
  const removed = [];
  store.remove = async (name, id) => { removed.push(`${name}:${id}`); return null; };
  try {
    const res = makeRes();
    await auth({ method: "POST", url: "/api/auth/logout", headers: { ...MEMBERSHIP, cookie: "cc_sid=abc" } }, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(removed, ["sessions:abc"]);
    const cookies = [].concat(res.headers["set-cookie"]);
    assert.equal(cookies.length, 2, "the host-only cookie and the shared one are both expired");
    assert.ok(cookies.some(cookie => /Domain=\.acti\.ph/.test(cookie) && /Max-Age=0/.test(cookie)));
  } finally {
    Object.assign(store, saved);
  }
});
