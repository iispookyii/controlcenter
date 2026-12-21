/* Proxy route & permission tests for `/api/blogger-v2` (`api/blogger-v2.js`):
   • permission key `bloggerv2` (with shared Blogger permission support in `canAccessModule`)
   • POST-only, CSRF same-origin check, action allowlist
   • server-injected `BLOGGER_V2_GAS_TOKEN` (never lets browser overwrite `token`,
     never leaks token into the 302 `GET` echo redirect, never exposes token to browser)
   • clean Taglish guidance when Vercel env vars are missing or Apps Script returns HTML login page
   • audit logging for side-effect first-chunks (not previews, not continuation cursor chunks).

   Run with:  node --test tests/blogger-v2-route.test.js */
"use strict";

const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const { Readable } = require("node:stream");

const ROOT = path.join(__dirname, "..");
const LIB_PATH = require.resolve(path.join(ROOT, "api/_lib.js"));
const ROUTE_PATH = require.resolve(path.join(ROOT, "api/blogger-v2.js"));

// Keep real `requireAdmin` logic backed by patched `canAccessModule` so we test the
// genuine permission key `"bloggerv2"` passed from the route through `requireAdmin`:
const lib = require(LIB_PATH);
const origCanAccess = lib.canAccessModule;
const origStoreFind = null;

after(() => {
  lib.canAccessModule = origCanAccess;
});

function fakeRes() {
  const res = {
    statusCode: 200, headers: {}, body: "", ended: false,
    setHeader(k, v) { res.headers[String(k).toLowerCase()] = String(v); },
    getHeader(k) { return res.headers[String(k).toLowerCase()]; },
    writeHead(code, h) { res.statusCode = code; Object.assign(res.headers, h || {}); },
    end(chunk) {
      if (chunk !== undefined && chunk !== null) res.body += Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
      res.ended = true;
    }
  };
  return res;
}

function fakeReq(bodyObj, opts = {}) {
  const str = bodyObj !== undefined ? JSON.stringify(bodyObj) : "";
  const req = Readable.from(str ? [Buffer.from(str, "utf8")] : []);
  req.method = opts.method || "POST";
  req.url = "/api/blogger-v2";
  req.headers = Object.assign({ host: "controlcenter.acti.ph", "content-type": "application/json" }, opts.headers || {});
  return req;
}

// Compile a fresh isolated instance of `api/blogger-v2.js` with its `./_lib` import
// pointed at a controlled `_lib` stub (so tests never touch real sessions or Supabase):
const fs = require("node:fs");
const Module = require("node:module");

function makeHandler({ authResult, onAuthCheck } = {}) {
  const fakeLib = Object.assign({}, lib, {
    requireAdmin: async (req, moduleKey) => {
      if (onAuthCheck) onAuthCheck(moduleKey);
      if (authResult !== undefined) return authResult;
      return { ok: true, user: { email: "bloggeradmin@example.test", role: "admin" } };
    },
    logAudit: async (...args) => { (makeHandler._logs || (makeHandler._logs = [])).push(args); }
  });

  const origLoad = Module._load;
  Module._load = function (request, parent) {
    if (parent && parent.filename === ROUTE_PATH && (request === "./_lib" || request === "./_lib.js")) {
      return fakeLib;
    }
    return origLoad.apply(this, arguments);
  };
  try {
    const m = new Module(ROUTE_PATH, module);
    m.filename = ROUTE_PATH;
    m.paths = Module._nodeModulePaths(path.dirname(ROUTE_PATH));
    m._compile(fs.readFileSync(ROUTE_PATH, "utf8"), ROUTE_PATH);
    return m.exports;
  } finally {
    Module._load = origLoad;
  }
}

async function callRoute(handler, method, bodyObj, headers) {
  const req = fakeReq(method === "POST" ? (bodyObj || {}) : undefined, { method, headers });
  const res = fakeRes();
  await handler(req, res);
  let parsed = null;
  try { parsed = res.body ? JSON.parse(res.body) : null; } catch (_) { parsed = res.body; }
  return { status: res.statusCode, headers: res.headers, body: parsed, rawBody: res.body };
}

test("`canAccessModule` for `bloggerv2` honors superadmin, wildcard, explicit `bloggerv2`, shared `blogger`, and rejects staff/unrelated permissions", async () => {
  lib.canAccessModule = origCanAccess;
  assert.equal(await origCanAccess({ email: "actinst.admin@gmail.com", role: "admin" }, "bloggerv2", { status: "active", permissions: [] }), true, "Superadmin has access");
  assert.equal(await origCanAccess({ email: "staff@example.com", role: "staff" }, "bloggerv2", { status: "active", permissions: ["*"] }), false, "Staff role never gets Blogger Auto V2");
  assert.equal(await origCanAccess({ email: "admin1@example.com", role: "admin" }, "bloggerv2", { status: "active", permissions: ["bloggerv2"] }), true, "Explicit `bloggerv2` permission granted");
  assert.equal(await origCanAccess({ email: "admin2@example.com", role: "admin" }, "bloggerv2", { status: "active", permissions: ["blogger"] }), true, "Existing `blogger` permission admins also get Blogger Auto V2");
  assert.equal(await origCanAccess({ email: "admin3@example.com", role: "admin" }, "bloggerv2", { status: "active", permissions: ["dashboard", "concerns"] }), false, "Admin with only dashboard/concerns permission is refused");
  assert.equal(await origCanAccess({ email: "admin4@example.com", role: "admin" }, "bloggerv2", { status: "active", permissions: ["*"] }), true, "Wildcard `*` permission granted");
  assert.equal(await origCanAccess({ email: "admin5@example.com", role: "admin" }, "bloggerv2", { status: "disabled", permissions: ["bloggerv2", "blogger"] }), false, "Non-active admin account refused");
});

test("Sidebar `MODULES` entry `bloggerv2` is non-prototype, has matching hash maps, `titleMap`, `renderBloggerV2` mount/unmount & `dashboard.html` tags, and `permissions` `bloggerv2` alias works in `hasModuleAccess`", () => {
  const appSrc = fs.readFileSync(path.join(ROOT, "js/app.js"), "utf8");
  const dashHtml = fs.readFileSync(path.join(ROOT, "dashboard.html"), "utf8");

  assert.ok(dashHtml.includes('href="css/blogger-v2.css"'), "`dashboard.html` loads `css/blogger-v2.css`");
  assert.ok(dashHtml.includes('src="js/blogger-v2.js"'), "`dashboard.html` loads `js/blogger-v2.js` before `js/app.js`");
  assert.ok(dashHtml.indexOf('src="js/blogger-v2.js"') < dashHtml.indexOf('src="js/app.js"'), "`js/blogger-v2.js` script tag comes BEFORE `js/app.js`");

  const modLine = appSrc.split("\n").find(l => l.includes('key: "bloggerv2"'));
  assert.ok(modLine, "`MODULES` has `bloggerv2` entry");
  assert.ok(modLine.includes('label: "Blogger Auto V2"'), "Module label is `Blogger Auto V2`");
  assert.ok(modLine.includes('hash: "#/blogger-v2"'), "Module hash is `#/blogger-v2`");
  assert.ok(!modLine.includes("prototype"), "`bloggerv2` is NOT marked `prototype:true`!");

  assert.ok(appSrc.includes('"#/blogger-v2": "bloggerv2"'), "`HASH_TO_MODULE` maps `#/blogger-v2`");
  assert.ok(appSrc.includes('"bloggerv2": "#/blogger-v2"'), "`MODULE_TO_HASH` maps `bloggerv2`");
  assert.ok(appSrc.includes('bloggerv2: "Blogger Auto V2"'), "`titleMap` has friendly title");
  assert.ok(appSrc.includes("window.ACTIBloggerV2.unmount()"), "`renderModule` calls `ACTIBloggerV2.unmount()` on module switch");
  assert.ok(appSrc.includes("else if (key === \"bloggerv2\") renderBloggerV2(content);"), "`renderModule` dispatches `bloggerv2` to `renderBloggerV2`");
  assert.ok(appSrc.includes("if (window.ACTIBlogger) window.ACTIBlogger.unmount();"), "V1 `ACTIBlogger.unmount()` still called (not removed)");
});

test("HTTP method / CSRF origin / permission check / action allowlist gates run in the right order", async () => {
  let checkedModule = null;
  const h = makeHandler({
    authResult: { ok: true, user: { email: "bloggeradmin@example.test", role: "admin" } },
    onAuthCheck: (m) => { checkedModule = m; }
  });

  // GET rejected with 405 before `requireAdmin` is called:
  checkedModule = null;
  let r = await callRoute(h, "GET", undefined);
  assert.equal(r.status, 405);
  assert.equal(checkedModule, null, "GET refused before touching `requireAdmin`");

  // OPTIONS preflight → 204:
  r = await callRoute(h, "OPTIONS", undefined);
  assert.equal(r.status, 204);

  // Cross-origin POST refused with 403:
  checkedModule = null;
  r = await callRoute(h, "POST", { action: "options" }, { origin: "https://evil.example.org" });
  assert.equal(r.status, 403);
  assert.equal(checkedModule, null, "Cross-origin refused before `requireAdmin`");

  // Unauthorized user → 403 and moduleKey requested is `"bloggerv2"`:
  const hUnauth = makeHandler({
    authResult: { ok: false, status: 403, error: "Forbidden" },
    onAuthCheck: (m) => { checkedModule = m; }
  });
  r = await callRoute(hUnauth, "POST", { action: "options" });
  assert.equal(r.status, 403);
  assert.equal(checkedModule, "bloggerv2", "`requireAdmin(req, 'bloggerv2')` was called with `bloggerv2` key!");

  // Unknown / non-allowlisted action (even real Apps Script internal function names!) → 400:
  checkedModule = null;
  r = await callRoute(h, "POST", { action: "doEvilDeleteEverything" });
  assert.equal(r.status, 400);
  r = await callRoute(h, "POST", { action: "bDeletePageRaw" });
  assert.equal(r.status, 400);

  // `readJson` supports our stream body (real `_lib.readJson` reading stream works with `Readable`):
  assert.equal(r.headers["cache-control"], "no-store, max-age=0", "Proxy sets Cache-Control: no-store");
});

test("Missing Vercel env vars return friendly HTTP 200 `missingConfig:true` setup guide with ZERO calls to Google", async () => {
  delete process.env.BLOGGER_V2_GAS_URL;
  delete process.env.BLOGGER_V2_GAS_TOKEN;
  let extHits = 0;
  const srv = http.createServer((req, res) => { extHits++; res.end("hit"); });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  process.env.BLOGGER_V2_GAS_URL = "";
  process.env.BLOGGER_V2_GAS_TOKEN = "";

  const h = makeHandler();
  const r = await callRoute(h, "POST", { action: "options" });
  await new Promise(r => srv.close(r));
  assert.equal(r.status, 200, "Returns HTTP 200 so UI can show friendly setup guidance instead of throwing");
  assert.equal(r.body.ok, false);
  assert.equal(r.body.missingConfig, true);
  assert.ok(r.body.message.includes("setupWebToken") && r.body.message.includes("Anyone"), "4-step setup instructions included");
  assert.ok(r.body.message.includes("BLOGGER_V2_GAS_URL") && r.body.message.includes("BLOGGER_V2_GAS_TOKEN"), "Mentions both Vercel env names");
  assert.equal(extHits, 0);
});

test("Full happy path: strips browser token, injects server `BLOGGER_V2_GAS_TOKEN` on POST, follows Google 302 via GET with NO token leak, returns JSON at HTTP 200", async () => {
  const SECRET = "SUPER_SECRET_SERVER_TOKEN_999";
  let doPostRuns = 0, echoes = 0, badTokenHits = 0, lastPostBody = null;

  const srv = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", c => chunks.push(c));
    req.on("end", () => {
      const rawBody = Buffer.concat(chunks).toString("utf8");
      if (req.url.startsWith("/macros/s/TEST/exec") && req.method === "POST") {
        const parsed = JSON.parse(rawBody);
        if (parsed.token !== SECRET) badTokenHits++;
        lastPostBody = parsed;
        doPostRuns++;
        res.statusCode = 302;
        res.setHeader("Location", `http://127.0.0.1:${srv.address().port}/macros/echo?user_content_key=abc`);
        res.end();
        return;
      }
      if (req.url.startsWith("/macros/echo")) {
        echoes++;
        if (req.url.includes("token=") || rawBody.includes(SECRET)) badTokenHits++;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({
          ok: true, title: "GS Done", summary: { gotGroup: lastPostBody.group, gotTokenOk: lastPostBody.token === SECRET },
          cursorEcho: lastPostBody.cursor || null
        }));
        return;
      }
      res.statusCode = 404; res.end("nope");
    });
  });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));

  process.env.BLOGGER_V2_GAS_URL = `http://127.0.0.1:${srv.address().port}/macros/s/TEST/exec`;
  process.env.BLOGGER_V2_GAS_TOKEN = SECRET;

  try {
    makeHandler._logs = [];
    const h = makeHandler();
    // Browser maliciously or accidentally includes its own `token` field:
    const r = await callRoute(h, "POST", { action: "previewPoster", group: "CSA BATCH 18", token: "BROWSER_INJECTED_TOKEN" });
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true, "Happy path ok");
    assert.equal(r.body.summary.gotGroup, "CSA BATCH 18", "Params (`group`) forwarded to engine");
    assert.equal(r.body.summary.gotTokenOk, true, "Engine received exact server `BLOGGER_V2_GAS_TOKEN`");
    assert.equal(doPostRuns, 1, "doPost executed exactly once on the initial POST (302 followed via GET, never re-POSTing to echo!)");
    assert.equal(echoes, 1, "Followed 302 via GET once to retrieve engine's JSON TextOutput");
    assert.equal(badTokenHits, 0, "Zero token leaks onto the echo URL/GET body, zero browser-token overrides!");
    assert.equal(r.rawBody.includes(SECRET), false, "Token is never returned to the browser response!");

    // Cursor chain + audited action logging (only non-cursor initial call audits!):
    makeHandler._logs = [];
    const r2 = await callRoute(h, "POST", { action: "sendEmails", cursor: { idx: 2 }, typedConfirm: "SEND 4" });
    assert.equal(r2.status, 200);
    assert.deepEqual(r2.body.cursorEcho, { idx: 2 }, "`cursor` object forwarded verbatim to engine");
    assert.equal(makeHandler._logs.length, 0, "Continuation cursor chunks are NOT re-logged in audit");

    const r3 = await callRoute(h, "POST", { action: "applyGuardedTrash", typedConfirm: "TRASH 1" });
    assert.equal(r3.status, 200);
    assert.equal(makeHandler._logs.length, 1, "Initial non-cursor side-effect apply action IS audit-logged");
    assert.equal(makeHandler._logs[0][1], "blogger_v2_applyGuardedTrash", "Audit action name uses `blogger_v2_` prefix");
    assert.equal(makeHandler._logs[0][2], "blogger-v2", "Audit module is `blogger-v2`");
  } finally {
    await new Promise(r => srv.close(r));
    delete process.env.BLOGGER_V2_GAS_URL;
    delete process.env.BLOGGER_V2_GAS_TOKEN;
  }
});

test("Engine `ok:false` JSON (e.g., needsPreview) is forwarded at HTTP 200; Google HTML Sign-in page returns clear `Who has access = Anyone` English help", async () => {
  let mode = "json";
  const srv = http.createServer((req, res) => {
    req.on("data", () => {});
    req.on("end", () => {
      if (mode === "json") {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ ok: false, needsPreview: true, error: "Mag-Preview muna bago mag-Apply!" }));
      } else {
        res.statusCode = 200;
        res.setHeader("Content-Type", "text/html");
        res.end("<html><title>Sign in - Google Accounts</title><body>Sign in to continue to Google Apps Script</body></html>");
      }
    });
  });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  process.env.BLOGGER_V2_GAS_URL = `http://127.0.0.1:${srv.address().port}/exec`;
  process.env.BLOGGER_V2_GAS_TOKEN = "tok_ok";

  try {
    const h = makeHandler();
    let r = await callRoute(h, "POST", { action: "applyForBloggerList" });
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, false);
    assert.equal(r.body.needsPreview, true);

    mode = "html";
    r = await callRoute(h, "POST", { action: "health" });
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, false);
    assert.equal(r.body.looksHtml, true);
    assert.equal(r.body.engineUnreachable, true);
    assert.ok(r.body.message.includes("Who has access") && r.body.message.includes("Anyone"), "English help tells user to set Who has access = Anyone");
  } finally {
    await new Promise(r => srv.close(r));
    delete process.env.BLOGGER_V2_GAS_URL;
    delete process.env.BLOGGER_V2_GAS_TOKEN;
  }
});

test("`vercel.json` routes `/api/blogger-v2` to `api/blogger-v2.js` before `/api/blogger` and dashboard catch-all, with `maxDuration: 60`", () => {
  const vcfg = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
  const idxV2 = vcfg.routes.findIndex(r => r.src === "/api/blogger-v2" && r.dest === "/api/blogger-v2.js");
  const idxV1 = vcfg.routes.findIndex(r => r.src === "/api/blogger" && r.dest === "/api/blogger.js");
  const idxCatch = vcfg.routes.findIndex(r => r.dest === "/dashboard.html");
  assert.ok(idxV2 !== -1, "`/api/blogger-v2` route exists");
  assert.ok(idxV1 > idxV2, "`/api/blogger-v2` is listed BEFORE `/api/blogger`");
  assert.ok(idxCatch > idxV2, "`/api/blogger-v2` is listed BEFORE the SPA `dashboard.html` catch-all");
  assert.equal(vcfg.functions["api/blogger-v2.js"].maxDuration, 60);
});
