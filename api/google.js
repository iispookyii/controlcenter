/* ==========================================================================
   CONTROL CENTER — Gmail OAuth connect flow (operator only, one time)

     GET /api/google/connect?key=<CRON_SECRET>     -> Google's consent screen
     GET /api/google/callback?code=...&state=...   -> shows the refresh token once

   The refresh token lets this system act as management@actinst.com without a
   Workspace admin: it sends the Student Concerns notices (gmail.send) and, for
   the Blogger Automation module, edits the passer pages (blogger), reads and
   writes the ACTI workbook (spreadsheets) and lists the student pictures
   (drive). Put it in Vercel as GOOGLE_OAUTH_REFRESH_TOKEN, then redeploy.

   A token only carries the scopes it was consented with. The token that is in
   Vercel today was issued for gmail.send alone: run the connect link again to
   get one with all four. Until then the Student Concerns notices keep working,
   and Blogger Automation says that Blogger is not connected.

   Environment:
     CRON_SECRET                 guards /api/google/connect (required)
     GOOGLE_OAUTH_CLIENT_ID      OAuth web client id
     GOOGLE_OAUTH_CLIENT_SECRET  OAuth web client secret
     GOOGLE_OAUTH_REDIRECT_URI   optional; defaults to <this site>/api/google/callback
     GOOGLE_SENDER_EMAIL         only used to warn when another account consented
     GOOGLE_TOKEN_URL / GOOGLE_API_BASE   internal: test overrides

   Nothing secret is ever written to the logs or to the database.
   ========================================================================== */

const crypto = require("crypto");
const store = require("./_store");
const {
  SUPER_ADMINS, json, uid, logAudit, PORTAL_HOSTS
} = require("./_lib");

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = String(process.env.GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token").trim();
const API_BASE = String(process.env.GOOGLE_API_BASE || "https://www.googleapis.com").replace(/\/+$/, "");
const SCOPES = [
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/blogger",
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/spreadsheets"
];
const SCOPE = SCOPES.join(" ");
const STATE_TTL_MS = 15 * 60 * 1000;
const TIMEOUT_MS = 20000;

const secret = () => String(process.env.CRON_SECRET || process.env.CONCERNS_CRON_SECRET || "").trim();

/* Constant-time comparison for the key and the state signature */
function same(a, b) {
  const x = Buffer.from(String(a === null || a === undefined ? "" : a), "utf8");
  const y = Buffer.from(String(b === null || b === undefined ? "" : b), "utf8");
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

const esc = (value) => String(value === null || value === undefined ? "" : value)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/* Must be exactly the URI registered for the OAuth client in Google Cloud */
function redirectUri(req) {
  const fixed = String(process.env.GOOGLE_OAUTH_REDIRECT_URI || "").trim();
  if (fixed) return fixed;
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
  let proto = String(req.headers["x-forwarded-proto"] || "https").split(",")[0].trim().toLowerCase();
  if (proto !== "https" && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) proto = "https";
  return `${proto}://${host}/api/google/callback`;
}

/* state = base64url({ n: nonce, t: issued, r: redirectUri }) + "." + HMAC(CRON_SECRET).
   Signed instead of kept in memory, so it survives a restart or another instance. */
function signState(payload) {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = crypto.createHmac("sha256", secret()).update(body).digest("base64url");
  return `${body}.${signature}`;
}

function verifyState(state) {
  const key = secret();
  const parts = String(state || "").split(".");
  if (!key || parts.length !== 2) return null;
  const expected = crypto.createHmac("sha256", key).update(parts[0]).digest("base64url");
  if (!same(parts[1], expected)) return null;
  let payload;
  try { payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")); }
  catch (_) { return null; }
  if (!payload || typeof payload !== "object") return null;
  if (!payload.n || !payload.r || !Number.isFinite(payload.t)) return null;
  const age = Date.now() - payload.t;
  if (age > STATE_TTL_MS || age < -60000) return null;
  return payload;
}

async function fetchJson(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data: data && typeof data === "object" ? data : {} };
  } finally {
    clearTimeout(timer);
  }
}

function page(res, status, title, bodyHtml) {
  res.statusCode = status;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.end(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(title)} — ACTI Control Center</title>
<style>
  body { margin: 0; padding: 28px 14px; background: #f4f7f9; color: #0f172a;
         font: 15px/1.6 "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
  main { max-width: 640px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0;
         border-radius: 14px; overflow: hidden; }
  header { background: #0e90a2; color: #fff; padding: 16px 22px; }
  header h1 { margin: 0; font-size: 19px; font-weight: 600; }
  section { padding: 22px; }
  p { margin: 0 0 12px; }
  code { background: #f1f5f9; border-radius: 4px; padding: 1px 5px; font-size: 13px; }
  textarea { width: 100%; box-sizing: border-box; font: 13px/1.5 ui-monospace, Consolas, monospace;
             padding: 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #f8fafc;
             word-break: break-all; resize: vertical; }
  button { margin-top: 10px; background: #0e90a2; color: #fff; border: 0; border-radius: 8px;
           padding: 9px 16px; font-size: 14px; font-weight: 600; cursor: pointer; }
  .warn { background: #fff7ed; border: 1px solid #fed7aa; color: #9a3412; border-radius: 8px; padding: 10px 12px; }
  .hint { color: #64748b; font-size: 13px; }
</style>
</head>
<body>
<main>
  <header><h1>${esc(title)}</h1></header>
  <section>${bodyHtml}</section>
</main>
</body>
</html>`);
}

/* ---------- GET /api/google/connect ---------- */

function connect(req, res, url) {
  const key = secret();
  if (!key) return json(res, 404, { error: "Not found" });
  if (!same(url.searchParams.get("key"), key)) return json(res, 401, { error: "Unauthorized" });

  /* The consent screen must name the client that will later exchange the code.
     Blogger Automation may own a separate client (BLOGGER_OAUTH_*), and this
     link is the one that mints ITS token, so use that client when it exists.
     The shared GOOGLE_OAUTH_* values stay untouched for Student Concerns. */
  const bloggerId = String(process.env.BLOGGER_OAUTH_CLIENT_ID || "").trim();
  const bloggerSecret = String(process.env.BLOGGER_OAUTH_CLIENT_SECRET || "").trim();
  const ownClient = bloggerId && bloggerSecret;
  const clientId = ownClient ? bloggerId : String(process.env.GOOGLE_OAUTH_CLIENT_ID || "").trim();
  const clientSecret = ownClient ? bloggerSecret : String(process.env.GOOGLE_OAUTH_CLIENT_SECRET || "").trim();
  if (!clientId || !clientSecret) {
    return json(res, 503, {
      error: "The Google OAuth client is not configured",
      detail: "Set GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET in Vercel, then redeploy."
    });
  }

  const redirect = redirectUri(req);
  const state = signState({ n: crypto.randomBytes(32).toString("hex"), t: Date.now(), r: redirect });
  const auth = new URL(AUTH_URL);
  auth.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirect,
    response_type: "code",
    scope: SCOPE,
    access_type: "offline",   // required: without it Google returns no refresh token
    prompt: "consent",        // required: always ask, so a new refresh token is issued
    state
  }).toString();

  if (url.searchParams.get("dry") === "1") {
    return json(res, 200, { ok: true, redirectUri: redirect, scope: SCOPE, authUrl: auth.toString() });
  }
  res.statusCode = 302;
  res.setHeader("Location", auth.toString());
  res.setHeader("Cache-Control", "no-store");
  return res.end();
}

function safeLoginNext(value) {
  const raw = String(value || "");
  if (/^\/dashboard\.html(?:#\/[a-z0-9_-]+)?$/i.test(raw)) return raw;
  try {
    const target = new URL(raw);
    if (target.protocol === "https:" && PORTAL_HOSTS.has(target.hostname)) return target.toString();
  } catch (_) { /* not an absolute URL */ }
  return "/dashboard.html";
}

function oauthStateCookie(req) {
  const match = /(?:^|;\s*)cc_oauth_state=([^;]*)/.exec(String(req.headers.cookie || ""));
  if (!match) return "";
  try { return decodeURIComponent(match[1]); } catch (_) { return ""; }
}

function clearOauthStateCookie(secure) {
  return `cc_oauth_state=; Path=/api/google/callback; Max-Age=0; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

async function completeGoogleLogin(res, payload, code) {
  const clientId = String(process.env.GOOGLE_OAUTH_CLIENT_ID || "").trim();
  const clientSecret = String(process.env.GOOGLE_OAUTH_CLIENT_SECRET || "").trim();
  if (!clientId || !clientSecret) {
    return page(res, 503, "Google sign-in is unavailable", "<p>The Google sign-in client is not configured. Contact the system administrator.</p>");
  }
  const exchanged = await fetchJson(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code", code, client_id: clientId,
      client_secret: clientSecret, redirect_uri: payload.r
    }).toString()
  });
  const token = exchanged.data;
  if (!exchanged.ok || !token.access_token) {
    return page(res, 401, "Google sign-in did not complete", "<p>Google could not verify this sign-in. Please try again.</p>");
  }

  const profile = await fetchJson(`${API_BASE}/oauth2/v2/userinfo`, {
    headers: { Authorization: `Bearer ${token.access_token}` }
  });
  const identity = profile.data || {};
  const email = String(identity.email || "").trim().toLowerCase();
  if (!profile.ok || identity.verified_email !== true || !email) {
    return page(res, 401, "Google account could not be verified", "<p>Please try again and approve Google account verification.</p>");
  }
  let user = await store.find("users", item => String(item.email || "").trim().toLowerCase() === email);
  const admin = await store.find("admins", item => String(item.email || "").trim().toLowerCase() === email);
  let accountRole;
  if (admin) {
    if (!user || user.role !== "admin" || admin.role !== "admin" ||
        user.status !== "active" || admin.status !== "active") {
      return page(res, 403, "Account unavailable", "<p>This Google account is not an active admin account in ACTI Control Center.</p>");
    }
    accountRole = "admin";
  } else {
    const employee = await store.find("employees", item => String(item.email || "").trim().toLowerCase() === email);
    const activeStatus = new Set(["regular", "probationary", "active"]);
    const employeeActive = employee && employee.enrolled !== false && activeStatus.has(String(employee.status || "").trim().toLowerCase());
    const removed = await store.find("removedStaff", item => String(item.email || "").trim().toLowerCase() === email);
    const staffBlocked = Boolean(user && (user.status !== "active" || user.role !== "staff"));
    if (employeeActive && !removed && !staffBlocked) {
      if (!user) {
        const newUser = {
          id: uid("u"), email, name: String(employee.name || identity.name || email.split("@")[0]),
          role: "staff", status: "active", createdAt: new Date().toISOString()
        };
        try {
          user = await store.create("users", newUser);
          await logAudit(user, "user_created", email, "Registered from an active staff roster record");
        } catch (createError) {
          // A concurrent first sign-in may have inserted this unique e-mail first.
          user = await store.find("users", item => String(item.email || "").trim().toLowerCase() === email);
          if (!user || user.role !== "staff" || user.status !== "active") throw createError;
        }
      } else if (user.name !== employee.name) {
        user = await store.update("users", user.id, { name: employee.name }) || { ...user, name: employee.name };
      }
      accountRole = "staff";
    } else {
      /* Not active staff — the student list is the only other door. A verified
         Google identity must match an EXISTING active student record: nothing
         is ever auto-created for an address that is not listed (spec §2.1:
         linked record required, no duplicate accounts, contact ACTI when
         unmatched). D3 (owner): Google sign-in only, no OTP. */
      const student = await store.find("students", item =>
        String(item.email || "").trim().toLowerCase() === email &&
        !["inactive", "removed", "blocked"].includes(String(item.status || "active").trim().toLowerCase())
      );
      const studentUserOk = !user || (user.role === "student" && user.status === "active");
      if (!student || !studentUserOk) {
        return page(res, 403, "Access denied",
          "<p>This Google account is not authorized — it is not on the ACTI student or staff list.</p>" +
          "<p>Sign in with the Google account matching your registered ACTI e-mail address, or contact ACTI.</p>");
      }
      if (!user) {
        const newUser = {
          id: uid("u"), email, name: String(student.name || identity.name || email.split("@")[0]),
          role: "student", status: "active", createdAt: new Date().toISOString()
        };
        try {
          user = await store.create("users", newUser);
          await logAudit(user, "user_created", email, "Registered from the ACTI student list");
        } catch (createError) {
          // A concurrent first sign-in may have inserted this unique e-mail first.
          user = await store.find("users", item => String(item.email || "").trim().toLowerCase() === email);
          if (!user || user.role !== "student" || user.status !== "active") throw createError;
        }
      } else if (student.name && user.name !== student.name) {
        user = await store.update("users", user.id, { name: student.name }) || { ...user, name: student.name };
      }
      accountRole = "student";
    }
  }
  const session = {
    id: crypto.randomBytes(32).toString("base64url"),
    userId: user.id, email, authMethod: "google-oauth", accountRole,
    loginAt: new Date().toISOString()
  };
  await store.create("sessions", session);
  await logAudit(user, "login", email, "Signed in with verified Google OAuth");

  const secure = /^(https)$/i.test(String(payload.r).split(":")[0]);
  res.setHeader("Set-Cookie", [
    `cc_sid=${encodeURIComponent(session.id)}; Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`,
    clearOauthStateCookie(secure)
  ]);
  let next = safeLoginNext(payload.next);
  if (accountRole === "student" && next === "/dashboard.html") {
    // A student must never land on the office dashboard: return to the portal
    // the sign-in started from (or the exam portal as the neutral fallback).
    let cbHost = "";
    try { cbHost = new URL(payload.r).hostname; } catch (_) { /* keep fallback */ }
    next = PORTAL_HOSTS.has(cbHost) ? `https://${cbHost}/` : "https://examapp.acti.ph/";
  }
  res.setHeader("Location", next);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.statusCode = 302;
  return res.end();
}

/* ---------- GET /api/google/callback ---------- */

async function callback(req, res, url) {
  const denied = url.searchParams.get("error");
  const payload = verifyState(url.searchParams.get("state"));
  if (!payload) {
    if (denied) {
      return page(res, 400, "Authorization was not completed",
        `<p>Google returned: <code>${esc(denied)}</code>.</p>
         <p>Start again from <code>/api/google/connect?key=&lt;CRON_SECRET&gt;</code> and sign in as management@actinst.com.</p>`);
    }
    return page(res, 400, "This link is not valid anymore",
      `<p>The request could not be verified, or it is older than 15 minutes.</p>
       <p>Start again from <code>/api/google/connect?key=&lt;CRON_SECRET&gt;</code>.</p>`);
  }

  if (payload.purpose === "login") {
    const secure = String(payload.r).startsWith("https:");
    if (!same(oauthStateCookie(req), payload.n)) {
      res.setHeader("Set-Cookie", clearOauthStateCookie(secure));
      return page(res, 400, "Sign-in could not be verified", "<p>This Google sign-in was not started in this browser. Please begin again.</p>");
    }
    res.setHeader("Set-Cookie", clearOauthStateCookie(secure));
  }

  if (denied) {
    if (payload.purpose === "login") {
      res.statusCode = 302;
      res.setHeader("Location", `/index.html?auth_error=${encodeURIComponent(denied === "access_denied" ? "denied" : "failed")}`);
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Referrer-Policy", "no-referrer");
      return res.end();
    }
    return page(res, 400, "Authorization was not completed",
      `<p>Google returned: <code>${esc(denied)}</code>.</p>
       <p>Start again from <code>/api/google/connect?key=&lt;CRON_SECRET&gt;</code> and sign in as management@actinst.com.</p>`);
  }

  const code = url.searchParams.get("code") || "";
  if (!code) {
    return page(res, 400, "Missing authorization code",
      `<p>Start again from <code>/api/google/connect?key=&lt;CRON_SECRET&gt;</code>.</p>`);
  }

  if (payload.purpose === "login") return await completeGoogleLogin(res, payload, code);

  const exchanged = await fetchJson(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      /* Same client that produced the consent request — see connect(). */
      client_id: String(process.env.BLOGGER_OAUTH_CLIENT_ID || process.env.GOOGLE_OAUTH_CLIENT_ID || "").trim(),
      client_secret: String(process.env.BLOGGER_OAUTH_CLIENT_SECRET || process.env.GOOGLE_OAUTH_CLIENT_SECRET || "").trim(),
      redirect_uri: payload.r   // exactly the URI used in the consent request
    }).toString()
  });
  const token = exchanged.data;
  if (!exchanged.ok || !token.access_token) {
    const reason = token.error_description || token.error || `HTTP ${exchanged.status}`;
    return page(res, 502, "Google did not return a token",
      `<p>${esc(reason)}</p>
       <p>Check the Client ID and Client secret in Vercel, and the redirect URI in Google Cloud
          (<code>${esc(payload.r)}</code>), then start again from <code>/api/google/connect?key=&lt;CRON_SECRET&gt;</code>.</p>`);
  }

  const refreshToken = String(token.refresh_token || "");
  if (!refreshToken) {
    return page(res, 200, "No refresh token was returned",
      `<p>Google only issues a refresh token the first time an account authorizes the app.</p>
       <p>Open <a href="https://myaccount.google.com/permissions" rel="noreferrer noopener" target="_blank">myaccount.google.com/permissions</a>
          as management@actinst.com, remove <strong>ACTI Control Center</strong>, then run
          <code>/api/google/connect?key=&lt;CRON_SECRET&gt;</code> again.</p>`);
  }

  // Which account consented? This page decides whether the right account
  // authorized the app, so the answer must not be "unknown".
  // Gmail's profile endpoint cannot answer it: gmail.send does not permit
  // reading a mailbox, and gmail.send is exactly what this project asks for.
  // Drive can — `auth/drive` is in the scope list, and about.get names the
  // account behind the token.
  let who = "";
  try {
    const about = await fetchJson(
      `${API_BASE}/drive/v3/about?fields=${encodeURIComponent("user(emailAddress,displayName)")}`,
      { headers: { Authorization: `Bearer ${token.access_token}` } }
    );
    if (about.ok && about.data && about.data.user) {
      who = String(about.data.user.emailAddress || "");
    }
  } catch (_) { /* the token is still valid; the name is only a hint */ }
  if (!who) {
    // A token without auth/drive falls back to the mailbox lookup; it answers
    // only when the token also carries a Gmail read scope.
    try {
      const me = await fetchJson(`${API_BASE}/gmail/v1/users/me/profile`, {
        headers: { Authorization: `Bearer ${token.access_token}` }
      });
      if (me.ok) who = String(me.data.emailAddress || "");
    } catch (_) { /* still only a hint */ }
  }

  // What did Google actually grant? A token only carries the scopes that were
  // ticked on the consent screen; one that lacks `blogger` cannot edit pages.
  const shortScope = (s) => String(s).replace("https://www.googleapis.com/auth/", "");
  const granted = String(url.searchParams.get("scope") || "").split(/\s+/).filter(Boolean);
  const missingScopes = granted.length ? SCOPES.filter(s => !granted.includes(s)) : [];
  const scopeLine = (granted.length ? granted : SCOPES).map(s => esc(shortScope(s))).join("</code>, <code>");
  const scopeWarn = missingScopes.length
    ? `<p class="warn">This token does <strong>not</strong> include <code>${missingScopes.map(s => esc(shortScope(s))).join("</code>, <code>")}</code>.
         Blogger Automation needs it. Tick every box on Google's consent screen and run the connect link again;
         until then this token works only for the parts that were granted.</p>`
    : "";

  const sender = String(process.env.GOOGLE_SENDER_EMAIL || "").trim();
  const mismatch = who && sender && who.toLowerCase() !== sender.toLowerCase()
    ? `<p class="warn">This token belongs to <strong>${esc(who)}</strong>, but the notices are configured to be sent from
         <strong>${esc(sender)}</strong>. Gmail sends as the account that consented, so run the connect link again
         while signed in as ${esc(sender)}.</p>`
    : "";

  /* Which variables hold this token? When Blogger runs on its own client the
     token belongs to BLOGGER_OAUTH_*, and writing it to GOOGLE_OAUTH_* would
     break Student Concerns — the two are not interchangeable. */
  /* `ownClient` was scoped to connect(); decide it again from the same env. */
  const ownClient = Boolean(String(process.env.BLOGGER_OAUTH_CLIENT_ID || "").trim()
    && String(process.env.BLOGGER_OAUTH_CLIENT_SECRET || "").trim());
  const tokenVariable = ownClient ? "BLOGGER_OAUTH_REFRESH_TOKEN" : "GOOGLE_OAUTH_REFRESH_TOKEN";
  const tokenNote = ownClient
    ? "Do not touch GOOGLE_OAUTH_REFRESH_TOKEN: that one belongs to Student Concerns."
    : "";
  return page(res, 200, "Refresh token",
    `<p>Copy this value into Vercel → Project → Settings → Environment Variables as
        <code>${esc(tokenVariable)}</code> (Production), then redeploy.</p>
     ${tokenNote ? `<p class="warn">${esc(tokenNote)}</p>` : ""}
     <textarea id="refreshToken" rows="4" readonly spellcheck="false">${esc(refreshToken)}</textarea>
     <button type="button" onclick="var t=document.getElementById('refreshToken');t.select();t.setSelectionRange(0,t.value.length);
       if(navigator.clipboard){navigator.clipboard.writeText(t.value);}else{document.execCommand('copy');}
       this.textContent='Copied';">Copy</button>
     ${mismatch}
     ${scopeWarn}
     <p class="hint" style="margin-top:14px;">Authorized account: <strong>${esc(who || "unknown")}</strong> ·
        Scopes: <code>${scopeLine}</code></p>
     <p class="hint">This page shows the token only once. Reloading it will not show it again, and it is not stored anywhere.
        If it is lost or revoked, run <code>/api/google/connect?key=&lt;CRON_SECRET&gt;</code> again.</p>`);
}

/* ---------- route ---------- */

module.exports = async (req, res) => {
  if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" });

  let url;
  try { url = new URL(req.url || "/api/google", "http://localhost"); }
  catch (_) { return json(res, 400, { error: "Bad request" }); }

  const path = url.pathname.replace(/\/+$/, "");
  try {
    if (path === "/api/google/connect") return connect(req, res, url);
    if (path === "/api/google/callback") return await callback(req, res, url);
  } catch (_) {
    // never echo the error: a failure here can carry the code or the token
    return json(res, 500, { error: "The connect flow failed. Start again from /api/google/connect." });
  }
  return json(res, 404, { error: "Not found" });
};
