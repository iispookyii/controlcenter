/* The concerns sub-routes live inside api/concerns.js.

   The Hobby plan counts every file in api/ that does not start with an
   underscore as a serverless function, and the project sits on that limit. The
   cron, the upload link and the template editor are therefore modules beside
   api/concerns.js (_concerns-cron.js, _concerns-upload.js,
   _concerns-templates.js) and one dispatch table picks the handler.

   These checks pin the dispatch itself, so a later edit to concerns.js cannot
   quietly send /api/concerns/upload to the dashboard rule, and the routes in
   vercel.json still send all four paths to the same function.
   Run with:  node --test tests/*.test.js */

const { test, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");

const ROOT = path.join(__dirname, "..");
const WORK_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cc-concerns-routes-"));
process.chdir(WORK_DIR);

const FILES = [
  "api/_supabase.js", "api/_store.js", "api/_lib.js", "api/_google.js",
  "api/_mailer.js", "api/_concerns.js", "api/concerns.js",
  "api/_concerns-cron.js", "api/_concerns-upload.js", "api/_concerns-templates.js"
].map(p => path.join(ROOT, p));

function load() {
  for (const file of FILES) delete require.cache[require.resolve(file)];
  return require(path.join(ROOT, "api/concerns.js"));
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

async function call(route, method, url, headers, body) {
  const req = Readable.from([Buffer.from(JSON.stringify(body || {}), "utf8")]);
  req.method = method;
  req.url = url;
  req.headers = Object.assign({ host: "controlcenter.acti.ph", "content-type": "application/json" }, headers || {});
  const res = makeRes();
  await route(req, res);
  let parsed = null;
  try { parsed = res.body ? JSON.parse(res.body) : null; } catch (_) { parsed = res.body; }
  return { status: res.statusCode, headers: res.headers, body: parsed };
}

beforeEach(() => {
  fs.rmSync(path.join(WORK_DIR, "db.json"), { force: true });
  delete process.env.CRON_SECRET;
  delete process.env.CONCERNS_CRON_SECRET;
  delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  delete process.env.GOOGLE_OAUTH_CLIENT_ID;
  delete process.env.GOOGLE_OAUTH_REFRESH_TOKEN;
  delete process.env.CONCERNS_SHEET_ID;
  process.env.CONCERNS_PUBLIC_URL = "https://controlcenter.acti.ph";
});

after(() => {
  try { fs.rmSync(WORK_DIR, { recursive: true, force: true }); } catch (_) { /* the OS can clean up */ }
});

test("each sub-route keeps its own handler, not the dashboard rule", async () => {
  const route = load();

  /* The template editor answers preflight with PUT and DELETE; the dashboard
     only ever allows GET and POST. */
  const templates = await call(route, "OPTIONS", "/api/concerns/templates");
  assert.equal(templates.status, 204);
  assert.match(String(templates.headers["access-control-allow-methods"]), /PUT/);
  assert.match(String(templates.headers["access-control-allow-methods"]), /DELETE/);

  const preview = await call(route, "OPTIONS", "/api/concerns/templates/preview");
  assert.equal(preview.status, 204);
  assert.match(String(preview.headers["access-control-allow-methods"]), /PUT/);

  /* The upload link is for a signed-out student: it refuses a bad token itself
     instead of asking for a staff session. */
  const upload = await call(route, "GET", "/api/concerns/upload?ticket=TKT-1&token=nope");
  assert.equal(upload.status, 403);
  assert.match(String(upload.body.error), /invalid or has expired/i);

  /* The cron has its own secret and says so. */
  const dashboard = await call(route, "GET", "/api/concerns");
  assert.equal(dashboard.status, 401);
  assert.equal(dashboard.body.error, "Not signed in");

  process.env.CRON_SECRET = "test-cron-secret";
  const cron = await call(route, "GET", "/api/concerns/cron", { authorization: "Bearer wrong" });
  assert.equal(cron.status, 401);
  assert.equal(cron.body.error, "Unauthorized");
});

test("an unknown path under /api/concerns/ still gets the dashboard rule", async () => {
  const route = load();
  const answer = await call(route, "GET", "/api/concerns/something-else");
  assert.equal(answer.status, 401);
  assert.equal(answer.body.error, "Not signed in");
});

test("vercel.json sends all four paths to the one function, and the cap holds", () => {
  const config = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
  const dest = src => (config.routes.find(r => r.src === src) || {}).dest;

  assert.equal(dest("/api/concerns"), "/api/concerns.js");
  assert.equal(dest("/api/concerns/upload"), "/api/concerns.js");
  assert.equal(dest("/api/concerns/cron"), "/api/concerns.js");
  assert.equal(dest("/api/concerns/templates(.*)"), "/api/concerns.js");

  /* The daily cron path is unchanged, so Vercel keeps calling the same URL. */
  assert.equal(config.crons[0].path, "/api/concerns/cron");

  /* Every file in api/ that is not a module beside a route counts as a function. */
  const functions = fs.readdirSync(path.join(ROOT, "api"))
    .filter(name => name.endsWith(".js") && !name.startsWith("_"));
  assert.deepEqual(functions.sort(), [
    "admins.js", "applications.js", "auth.js", "billing.js", "blogger-v2.js", "blogger.js",
    "concerns.js", "data.js", "google.js", "sync.js"
  ]);
  assert.equal(dest("/api/blogger-v2"), "/api/blogger-v2.js");
  assert.equal(dest("/api/blogger"), "/api/blogger.js");
  assert.ok(functions.length <= 12, "the Hobby plan allows 12 serverless functions");
});
