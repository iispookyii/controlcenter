/* Blogger Auto V2: the page asks an Apps Script to do one thing; this route is
   the door. It must be gated like every other module, must never print the
   token, and must say plainly when no script is wired.

   Run with:  node --test tests/*.test.js */

const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { Readable } = require("node:stream");

const ROOT = path.join(__dirname, "..");
const WORK_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cc-blogger-v2-test-"));
process.chdir(WORK_DIR);

const FILES = ["api/_supabase.js", "api/_store.js", "api/_lib.js", "api/blogger-v2.js"].map(p => path.join(ROOT, p));
const ENV_KEYS = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_TABLE", "VERCEL_ENV", "APPS_SCRIPT_URL", "APPS_SCRIPT_TOKEN"];

const OWNER = "s0";     // super admin
const BLOGGER = "s1";   // admin with this module only
const NOBODY = "s2";    // admin without it
const STAFF = "s3";     // plain staff

function load() {
  for (const file of FILES) delete require.cache[require.resolve(file)];
  for (const key of ENV_KEYS) delete process.env[key];
  return {
    store: require(path.join(ROOT, "api/_store.js")),
    handler: require(path.join(ROOT, "api/blogger-v2.js"))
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

async function call(handler, method, url, sid, body) {
  const payload = body === undefined ? "" : JSON.stringify(body);
  const req = Readable.from([Buffer.from(payload, "utf8")]);
  req.method = method;
  req.url = url;
  req.headers = { cookie: sid ? `cc_sid=${sid}` : "", "content-type": "application/json" };
  const res = makeRes();
  await handler(req, res);
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
}

async function setup({ url, token } = {}) {
  const m = load();
  if (url) process.env.APPS_SCRIPT_URL = url;
  if (token) process.env.APPS_SCRIPT_TOKEN = token;

  await m.store.create("users", { id: "u0", email: "actinst.admin@gmail.com", name: "ACTI Admin", role: "admin", status: "active" });
  await m.store.create("admins", { id: "a0", email: "actinst.admin@gmail.com", name: "ACTI Admin", role: "admin", status: "active", permissions: ["*"] });
  await m.store.create("sessions", { id: OWNER, userId: "u0", email: "actinst.admin@gmail.com", authMethod: "google-oauth" });

  await m.store.create("users", { id: "u1", email: "blogger.only@acti.ph", name: "Blogger Only", role: "admin", status: "active" });
  await m.store.create("admins", { id: "a1", email: "blogger.only@acti.ph", name: "Blogger Only", role: "admin", status: "active", permissions: ["blogger2"] });
  await m.store.create("sessions", { id: BLOGGER, userId: "u1", email: "blogger.only@acti.ph", authMethod: "google-oauth" });

  await m.store.create("users", { id: "u2", email: "voucher.only@acti.ph", name: "Voucher Only", role: "admin", status: "active" });
  await m.store.create("admins", { id: "a2", email: "voucher.only@acti.ph", name: "Voucher Only", role: "admin", status: "active", permissions: ["voucher"] });
  await m.store.create("sessions", { id: NOBODY, userId: "u2", email: "voucher.only@acti.ph", authMethod: "google-oauth" });

  await m.store.create("users", { id: "u3", email: "staff@acti.ph", name: "Staff", role: "staff", status: "active" });
  await m.store.create("employees", { id: "e3", email: "staff@acti.ph", name: "Staff", type: "regular", status: "Active", enrolled: true, joinDate: "2024-01-01" });
  await m.store.create("sessions", { id: STAFF, userId: "u3", email: "staff@acti.ph", authMethod: "google-oauth" });

  return m;
}

/* A stand-in for the Apps Script: records what it was asked and answers what the
   test says. */
function fakeScript(answer, options = {}) {
  const calls = [];
  const original = global.fetch;
  global.fetch = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    if (options.throws) throw options.throws;
    const text = typeof answer === "string" ? answer : JSON.stringify(answer);
    return { ok: options.httpStatus ? options.httpStatus < 400 : true, status: options.httpStatus || 200, text: async () => text };
  };
  return { calls, restore() { global.fetch = original; } };
}

beforeEach(() => {
  fs.writeFileSync(path.join(WORK_DIR, "db.json"), JSON.stringify({}));
});

test("the route is gated like every other module", async () => {
  const m = await setup();
  assert.equal((await call(m.handler, "GET", "/api/blogger-v2", null)).status, 401);
  assert.equal((await call(m.handler, "GET", "/api/blogger-v2", STAFF)).status, 403);
  assert.equal((await call(m.handler, "GET", "/api/blogger-v2", NOBODY)).status, 403);

  /* an admin whose permissions name this module may read it */
  const allowed = await call(m.handler, "GET", "/api/blogger-v2", BLOGGER);
  assert.equal(allowed.status, 200);
  assert.equal(allowed.body.ok, true);
  assert.equal(allowed.body.configured, false);
  assert.ok(allowed.body.actions.length >= 6, "the action list is the contract");
  assert.ok(allowed.body.actions.some(action => action.key === "intake.preview"));
  assert.match(allowed.body.note, /No Apps Script is wired yet/);
});

test("a page with no script wired writes nothing and asks nothing", async () => {
  const m = await setup();
  const script = fakeScript({ ok: true });
  try {
    const res = await call(m.handler, "POST", "/api/blogger-v2", OWNER, { action: "intake.save" });
    assert.equal(res.status, 503);
    assert.equal(res.body.code, "apps_script_not_configured");
    assert.match(res.body.error, /nothing was written/i);
    assert.equal(script.calls.length, 0, "no call is made when there is nowhere to send it");
  } finally { script.restore(); }
});

test("only the actions in the contract may be asked for", async () => {
  const m = await setup({ url: "https://script.google.com/macros/s/abc/exec", token: "t0ken" });
  const script = fakeScript({ ok: true });
  try {
    const res = await call(m.handler, "POST", "/api/blogger-v2", OWNER, { action: "intake.drop_table" });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /action must be one of/);
    assert.match(res.body.error, /intake\.save/);
    assert.equal(script.calls.length, 0);
  } finally { script.restore(); }
});

test("one action travels with the token and the dry-run flag, and its answer comes back", async () => {
  const m = await setup({ url: "https://script.google.com/macros/s/abc/exec", token: "t0ken" });
  const script = fakeScript({ ok: true, rows: 3, written: 0 });
  try {
    const res = await call(m.handler, "POST", "/api/blogger-v2", BLOGGER, {
      action: "intake.preview",
      dryRun: true,
      payload: { tab: "INTAKE", rows: 3 }
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.action, "intake.preview");
    assert.equal(res.body.result.rows, 3);

    assert.equal(script.calls.length, 1);
    assert.equal(script.calls[0].url, "https://script.google.com/macros/s/abc/exec");
    assert.equal(script.calls[0].body.action, "intake.preview");
    assert.equal(script.calls[0].body.token, "t0ken");
    assert.equal(script.calls[0].body.dryRun, true);
    assert.deepEqual(script.calls[0].body.payload, { tab: "INTAKE", rows: 3 });
  } finally { script.restore(); }
});

test("a refusal from the script is passed on, not dressed up as success", async () => {
  const m = await setup({ url: "https://script.google.com/macros/s/abc/exec", token: "t0ken" });
  const script = fakeScript({ ok: false, code: "bad_token", error: "The shared token does not match." });
  try {
    const res = await call(m.handler, "POST", "/api/blogger-v2", OWNER, { action: "status" });
    assert.equal(res.status, 409);
    assert.equal(res.body.ok, false);
    assert.equal(res.body.code, "bad_token");
    assert.match(res.body.error, /does not match/);
  } finally { script.restore(); }
});

test("an answer that is not JSON, an unreachable script and a slow script each say what happened", async () => {
  const m = await setup({ url: "https://script.google.com/macros/s/abc/exec", token: "t0ken" });

  const html = fakeScript("<html>Sign in to Google</html>");
  try {
    const res = await call(m.handler, "POST", "/api/blogger-v2", OWNER, { action: "status" });
    assert.equal(res.status, 502);
    assert.equal(res.body.code, "apps_script_bad_answer");
    assert.match(res.body.error, /not with JSON/);
  } finally { html.restore(); }

  const dead = fakeScript(null, { throws: new Error("getaddrinfo ENOTFOUND") });
  try {
    const res = await call(m.handler, "POST", "/api/blogger-v2", OWNER, { action: "status" });
    assert.equal(res.status, 502);
    assert.equal(res.body.code, "apps_script_unreachable");
  } finally { dead.restore(); }

  const slow = new Error("The operation was aborted.");
  slow.name = "AbortError";
  const aborted = fakeScript(null, { throws: slow });
  try {
    const res = await call(m.handler, "POST", "/api/blogger-v2", OWNER, { action: "status" });
    assert.equal(res.status, 504);
    assert.equal(res.body.code, "apps_script_timeout");
    assert.match(res.body.error, /30 seconds/);
  } finally { aborted.restore(); }
});

test("the page is told which deployment is wired, but never the token", async () => {
  const m = await setup({
    url: "https://script.google.com/macros/s/secret-deployment-id/exec?key=leaky",
    token: "t0ken"
  });
  const res = await call(m.handler, "GET", "/api/blogger-v2", OWNER);
  assert.equal(res.status, 200);
  assert.equal(res.body.configured, true);
  assert.equal(res.body.tokenSet, true);
  assert.equal(res.body.endpoint, "script.google.com/macros/s/secret-deployment-id/exec");
  const printed = JSON.stringify(res.body);
  assert.ok(!printed.includes("t0ken"), "the token is never returned");
  assert.ok(!printed.includes("leaky"), "a key in the query string is never printed");
});

test("every action is written to the audit trail, without the list of students", async () => {
  const m = await setup({ url: "https://script.google.com/macros/s/abc/exec", token: "t0ken" });
  const script = fakeScript({ ok: true });
  try {
    await call(m.handler, "POST", "/api/blogger-v2", OWNER, {
      action: "intake.save",
      payload: { rows: [{ email: "student@example.invalid" }] }
    });
    const audit = await m.store.list("audit");
    const entry = audit.find(row => row.action === "blogger_v2_intake_save");
    assert.ok(entry, "the action is logged");
    assert.equal(entry.email, "actinst.admin@gmail.com");
    assert.ok(!JSON.stringify(entry).includes("student@example.invalid"), "the payload is not logged");
  } finally { script.restore(); }
});

/* ---------- the page ---------- */

function loadPage() {
  const source = fs.readFileSync(path.join(ROOT, "js/bloggerV2.js"), "utf8");
  const sandbox = { window: {}, console, setTimeout, clearTimeout };
  sandbox.window.window = sandbox.window;
  vm.runInNewContext(source, sandbox, { filename: "bloggerV2.js" });
  return sandbox.window.ACTIBloggerV2;
}

function stubRoot() {
  const listeners = {};
  return {
    innerHTML: "",
    listeners,
    /* Every button in the markup, with a place to keep its click handler, so a
       test can press one. */
    querySelectorAll() {
      const found = [];
      const pattern = /data-v2-action="([^"]+)"/g;
      let match;
      while ((match = pattern.exec(this.innerHTML))) {
        const action = match[1];
        found.push({
          action,
          getAttribute() { return action; },
          addEventListener(_, handler) { listeners[action] = handler; }
        });
      }
      return found;
    },
    querySelector() { return null; }
  };
}

test("the V2 page asks the script what it can do and shows the contract", async () => {
  const page = loadPage();
  assert.equal(typeof page.mount, "function");

  const root = stubRoot();
  const asked = [];
  const api = {
    bloggerV2Status: async () => {
      asked.push("status");
      return {
        ok: true,
        configured: false,
        endpoint: "",
        tokenSet: false,
        note: "No Apps Script is wired yet. Set APPS_SCRIPT_URL (and APPS_SCRIPT_TOKEN) in this deployment, then reload this page.",
        actions: [
          { key: "status", label: "Status", about: "Is the script awake?" },
          { key: "intake.preview", label: "Intake preview", about: "What would be written." }
        ]
      };
    },
    bloggerV2Run: async () => ({ ok: true })
  };
  const had = global.window;
  global.window = { api };
  try {
    await page.mount(root, api);
    assert.deepEqual(asked, ["status"]);
    assert.match(root.innerHTML, /Blogger Auto V2/);
    assert.match(root.innerHTML, /No Apps Script yet/);
    assert.match(root.innerHTML, /Where the work happens/);
    assert.match(root.innerHTML, /INTAKE/);
    assert.match(root.innerHTML, /SCHOOLS \/ COURSES/);
    assert.match(root.innerHTML, /RUN LOG/);
    assert.match(root.innerHTML, /data-v2-action="status"/);
    assert.match(root.innerHTML, /data-v2-card="intake.preview"/);
    assert.match(root.innerHTML, /Not yet/, "a button without a script says so instead of doing nothing quietly");
  } finally {
    global.window = had;
  }
});

test("with the script wired, the page marks it and lets a status check be run", async () => {
  const page = loadPage();
  const root = stubRoot();
  const api = {
    bloggerV2Status: async () => ({
      ok: true,
      configured: true,
      endpoint: "script.google.com/macros/s/abc/exec",
      tokenSet: true,
      note: "The page may ask the script to run these actions.",
      actions: [{ key: "status", label: "Status", about: "Is the script awake?" }]
    }),
    bloggerV2Run: async (action) => ({ ok: true, action, result: { ok: true, awake: true, lastRun: "2026-12-21T02:00:00.000Z" } })
  };
  const had = global.window;
  global.window = { api };
  try {
    await page.mount(root, api);
    assert.match(root.innerHTML, /Apps Script wired/);
    assert.match(root.innerHTML, /script\.google\.com\/macros\/s\/abc\/exec/);
    assert.match(root.innerHTML, /token set/);
  } finally {
    global.window = had;
  }
});

test("a refusal is shown as a refusal, with the script's own reason", async () => {
  const page = loadPage();
  const root = stubRoot();
  const api = {
    bloggerV2Status: async () => ({
      ok: true,
      configured: true,
      endpoint: "script.google.com/macros/s/abc/exec",
      tokenSet: true,
      note: "The page may ask the script to run these actions.",
      actions: [{ key: "status", label: "Status", about: "Is the script awake?" }]
    }),
    bloggerV2Run: async (action) => ({ ok: false, status: 409, code: "bad_token", error: "The shared token does not match." })
  };
  await page.mount(root, api);
  assert.equal(typeof root.listeners.status, "function");
  await root.listeners.status();
  assert.match(root.innerHTML, /The script refused/);
  assert.match(root.innerHTML, /The shared token does not match\./);
  assert.match(root.innerHTML, /bad_token/);
});
