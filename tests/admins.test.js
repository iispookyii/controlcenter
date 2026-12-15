/* /api/admins: one admin per e-mail address, and what Delete / Block do when
   the database still holds two records of the same e-mail (a double click once
   added the same person twice).
   Run with:  node --test tests/*.test.js */

const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");

const ROOT = path.join(__dirname, "..");

/* The store writes db.json into the working directory: keep that out of the repo */
const WORK_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cc-admins-test-"));
process.chdir(WORK_DIR);

const FILES = ["api/_supabase.js", "api/_store.js", "api/_lib.js", "api/admins.js"]
  .map(p => path.join(ROOT, p));
const ENV_KEYS = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_TABLE"];

const OWNER = "s0"; // actinst.admin@gmail.com (seed user u0)
const MONICA = "actimonica.ph@gmail.com";

function load() {
  for (const file of FILES) delete require.cache[require.resolve(file)];
  for (const key of ENV_KEYS) delete process.env[key];
  return {
    store: require(path.join(ROOT, "api/_store.js")),
    admins: require(path.join(ROOT, "api/admins.js"))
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
  const req = Readable.from([Buffer.from(JSON.stringify(body === undefined ? {} : body), "utf8")]);
  req.method = method;
  req.url = url;
  req.headers = { cookie: sid ? `cc_sid=${sid}` : "", "content-type": "application/json" };
  const res = makeRes();
  await handler(req, res);
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
}

/* A fresh database with a signed-in Super Admin */
async function setup() {
  const m = load();
  await m.store.create("sessions", { id: OWNER, userId: "u0", email: "actinst.admin@gmail.com", authMethod: "google-oauth" });
  return m;
}

const withEmail = (items, email) => items.filter(i => String(i.email || "").toLowerCase() === email.toLowerCase());

/* The same person twice: two admin records and two accounts */
async function double(m, email) {
  await m.store.create("admins", { id: "a20", email, name: "Princess Monica", role: "admin", status: "active", permissions: ["dashboard"] });
  await m.store.create("admins", { id: "a21", email: email.toUpperCase(), name: "Princess Monica", role: "admin", status: "active", permissions: ["dashboard"] });
  await m.store.create("users", { id: "u20", email, name: "Princess Monica", role: "admin", status: "active" });
  await m.store.create("users", { id: "u21", email, name: "Princess Monica", role: "admin", status: "active" });
}

const conflict = () => Object.assign(
  new Error("Supabase 409: duplicate key value violates unique constraint \"cc_records_unique_email_idx\""),
  { status: 409 }
);

beforeEach(() => {
  fs.rmSync(path.join(WORK_DIR, "db.json"), { force: true });
});

test("without a session nothing is listed", async () => {
  const m = load();
  const res = await call(m.admins, "GET", "/api/admins", "");
  assert.equal(res.status, 401);
});

test("a new admin is stored once, with an account", async () => {
  const m = await setup();
  const res = await call(m.admins, "POST", "/api/admins", OWNER, { email: "ACTIMONICA.PH@Gmail.com", name: "Princess Monica", permissions: ["dashboard", "studentconcerns"] });
  assert.equal(res.status, 200);
  assert.equal(res.body.admin.email, MONICA);

  const admins = withEmail(await m.store.list("admins"), MONICA);
  assert.equal(admins.length, 1);
  assert.deepEqual(admins[0].permissions, ["dashboard", "studentconcerns"]);
  assert.equal(withEmail(await m.store.list("users"), MONICA).length, 1);
});

test("the same e-mail a second time is refused", async () => {
  const m = await setup();
  await call(m.admins, "POST", "/api/admins", OWNER, { email: MONICA, name: "Princess Monica" });
  const again = await call(m.admins, "POST", "/api/admins", OWNER, { email: "ACTIMONICA.PH@gmail.com", name: "Princess Monica" });

  assert.equal(again.status, 409);
  assert.match(again.body.error, /already exists/i);
  assert.equal(withEmail(await m.store.list("admins"), MONICA).length, 1);
  assert.equal(withEmail(await m.store.list("users"), MONICA).length, 1);
});

test("two requests at once: the database refuses the second admin record", async () => {
  const m = await setup();
  const realCreate = m.store.create;
  m.store.create = async (collection, item) => {
    if (collection === "admins") throw conflict();
    return realCreate(collection, item);
  };

  const res = await call(m.admins, "POST", "/api/admins", OWNER, { email: MONICA, name: "Princess Monica" });
  assert.equal(res.status, 409);
  assert.match(res.body.error, /already exists/i);
  assert.equal(withEmail(await m.store.list("admins"), MONICA).length, 0);
});

test("an account that is already there does not fail the new admin", async () => {
  const m = await setup();
  const realCreate = m.store.create;
  m.store.create = async (collection, item) => {
    if (collection === "users") throw conflict();
    return realCreate(collection, item);
  };

  const res = await call(m.admins, "POST", "/api/admins", OWNER, { email: MONICA, name: "Princess Monica" });
  assert.equal(res.status, 200);
  assert.equal(withEmail(await m.store.list("admins"), MONICA).length, 1);
});

test("Delete removes every record of the e-mail, and the account with it", async () => {
  const m = await setup();
  await double(m, MONICA);
  await m.store.create("admins", { id: "a30", email: "sarah@gmail.com", name: "Sarah", role: "admin", status: "active", permissions: [] });

  const res = await call(m.admins, "DELETE", "/api/admins/a20", OWNER);
  assert.equal(res.status, 200);
  assert.equal(res.body.removed, 2);

  assert.equal(withEmail(await m.store.list("admins"), MONICA).length, 0);
  assert.equal(withEmail(await m.store.list("users"), MONICA).length, 0);
  // the other admins are untouched
  const left = await m.store.list("admins");
  assert.equal(left.length, 3);
  assert.ok(left.some(a => a.id === "a30"));
});

test("Block and Unblock reach every record of the e-mail", async () => {
  const m = await setup();
  await double(m, MONICA);

  const blocked = await call(m.admins, "PATCH", "/api/admins/a20/block", OWNER, { blocked: true });
  assert.equal(blocked.status, 200);
  assert.equal(blocked.body.admin.status, "blocked");
  for (const row of [...withEmail(await m.store.list("admins"), MONICA), ...withEmail(await m.store.list("users"), MONICA)]) {
    assert.equal(row.status, "blocked", `${row.id} is blocked`);
  }

  const open = await call(m.admins, "PATCH", "/api/admins/a21/block", OWNER, { blocked: false });
  assert.equal(open.status, 200);
  for (const row of [...withEmail(await m.store.list("admins"), MONICA), ...withEmail(await m.store.list("users"), MONICA)]) {
    assert.equal(row.status, "active", `${row.id} is active again`);
  }
});

test("an e-mail that another admin already uses is refused", async () => {
  const m = await setup();
  await call(m.admins, "POST", "/api/admins", OWNER, { email: MONICA, name: "Princess Monica" });
  const sarah = await call(m.admins, "POST", "/api/admins", OWNER, { email: "sarah@gmail.com", name: "Sarah" });

  const res = await call(m.admins, "PUT", `/api/admins/${sarah.body.admin.id}`, OWNER, { email: MONICA });
  assert.equal(res.status, 409);
  assert.match(res.body.error, /already in use/i);
  assert.equal((await m.store.get("admins", sarah.body.admin.id)).email, "sarah@gmail.com");
});

test("a Super Admin owner cannot be deleted or blocked", async () => {
  const m = await setup();
  for (const id of ["a0", "a1"]) {
    assert.equal((await call(m.admins, "DELETE", `/api/admins/${id}`, OWNER)).status, 403);
    assert.equal((await call(m.admins, "PATCH", `/api/admins/${id}/block`, OWNER, { blocked: true })).status, 403);
  }
  assert.equal((await m.store.list("admins")).length, 2);
});
