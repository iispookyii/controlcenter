/* ==========================================================================
   CONTROL CENTER — Google OAuth sign-in and server sessions

   GET  /api/auth/google/start?next=/dashboard.html#/blogger
      Starts a real Google authorization-code flow. Google returns to the
      already-registered /api/google/callback URI, which validates identity.
   GET  /api/auth/session   -> current verified admin or active staff session
   POST /api/auth/logout    -> clear session

   Email-only sign-in is deliberately disabled: an e-mail address by itself
   is not proof of identity. Sessions are stored server-side.
   ========================================================================== */

const crypto = require("crypto");
const store = require("./_store");
const {
  json,
  preflight,
  getSessionId,
  getSessionUser
} = require("./_lib");
const oauth = require("./_oauth");

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const OAUTH_SCOPES = "openid email profile";

function cookieSecure(req) {
  const proto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
  return proto === "https" || process.env.VERCEL === "1";
}

function safeNext(value) {
  const path = String(value || "");
  return /^\/dashboard\.html(?:#\/[a-z0-9_-]+)?$/i.test(path) ? path : "/dashboard.html";
}

function signState(payload, key) {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", key).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function googleCallbackUri(req) {
  const fixed = String(process.env.GOOGLE_OAUTH_REDIRECT_URI || "").trim();
  if (fixed) {
    try {
      const parsed = new URL(fixed);
      const local = /^(localhost|127\.0\.0\.1)$/.test(parsed.hostname);
      if ((!local && parsed.protocol !== "https:") || (local && !["http:", "https:"].includes(parsed.protocol))) return "";
      if (parsed.username || parsed.password || parsed.search || parsed.hash) return "";
      return parsed.pathname.replace(/\/+$/, "") === "/api/google/callback" ? fixed : "";
    } catch (_) { return ""; }
  }
  /* One client, one callback: every *.acti.ph address signs in through the
     registered controlcenter.acti.ph callback, and the shared domain cookie
     carries the result back. Nothing has to be added to Google Cloud for a new
     ACTI subdomain. See api/_oauth.js. */
  const canonical = oauth.canonicalCallback(req);
  if (canonical) return canonical;
  const host = oauth.hostOf(req);
  const allowed = new Set([
    "controlcenter.acti.ph",
    "controlcenter-iispookyii.vercel.app",
    "controlcenter-kappa.vercel.app",
    "controlcenter-git-arena-62641af7-controlcenter-iispookyii.vercel.app",
    // Arena preview branches. Each one is a stable Vercel branch URL, and each
    // must also be registered as an authorized redirect URI in the OAuth client
    // before Google will accept it. See docs/oauth-preview-callback.md.
    "controlcenter-git-arena-515fd9af-controlcenter-iispookyii.vercel.app"
  ]);
  if (!allowed.has(host)) return "";
  return `https://${host}/api/google/callback`;
}

function startGoogle(req, res, requestUrl) {
  const secret = String(process.env.CRON_SECRET || process.env.CONCERNS_CRON_SECRET || "").trim();
  const clientId = String(process.env.GOOGLE_OAUTH_CLIENT_ID || "").trim();
  if (!secret || !clientId || !String(process.env.GOOGLE_OAUTH_CLIENT_SECRET || "").trim()) {
    return json(res, 503, { error: "Google sign-in is not configured for this site." });
  }
  const redirect = googleCallbackUri(req);
  if (!redirect) return json(res, 400, { error: "This sign-in address is not configured for Google OAuth." });
  const now = Date.now();
  const nonce = crypto.randomBytes(32).toString("hex");
  const domain = oauth.domainAttribute(req);
  const state = signState({
    n: nonce,
    t: now,
    r: redirect,
    purpose: "login",
    origin: oauth.hostOf(req),
    next: safeNext(requestUrl.searchParams.get("next"))
  }, secret);
  const authUrl = new URL(AUTH_URL);
  authUrl.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirect,
    response_type: "code",
    scope: OAUTH_SCOPES,
    state,
    prompt: "select_account",
    access_type: "online"
  }).toString();
  const secure = redirect.startsWith("https:") ? "; Secure" : "";
  /* The nonce cookie must be readable on the callback host. When the visitor
     starts on membership.acti.ph but Google returns to controlcenter.acti.ph,
     only a .acti.ph cookie survives the trip; a host-only one would make every
     such sign-in fail as "not started in this browser". The host-only variant
     is cleared in the same response so exactly one nonce can exist. */
  res.setHeader("Set-Cookie", [
    `cc_oauth_state=; Path=/api/google/callback; Max-Age=0; HttpOnly; SameSite=Lax${secure}`,
    `cc_oauth_state=${encodeURIComponent(nonce)}; Path=/api/google/callback; Max-Age=900; HttpOnly; SameSite=Lax${domain ? domain : ""}${secure}`
  ]);
  res.statusCode = 302;
  res.setHeader("Location", authUrl.toString());
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  return res.end();
}

module.exports = async (req, res) => {
  if (req.method === "OPTIONS") return preflight(res, "GET, POST, OPTIONS");

  let url;
  try { url = new URL(req.url || "/api/auth", "http://localhost"); }
  catch (_) { return json(res, 400, { error: "Bad request" }); }
  const path = url.pathname.replace(/\/+$/, "");

  try {
    if (req.method === "GET" && path === "/api/auth/google/start") return startGoogle(req, res, url);

    /* A browser-supplied address is not a Google authentication proof. */
    if (req.method === "POST" && path === "/api/auth/login") {
      return json(res, 410, { error: "Email-only login is disabled. Sign in with Google instead." });
    }

    if (req.method === "GET" && path === "/api/auth/session") {
      const found = await getSessionUser(req);
      if (!found) return json(res, 401, { error: "Not signed in" });
      return json(res, 200, { ok: true, user: found.user });
    }

    if (req.method === "POST" && path === "/api/auth/logout") {
      const sid = getSessionId(req);
      if (sid) {
        try { await store.remove("sessions", sid); } catch (_) { /* already gone */ }
      }
      const secure = cookieSecure(req) ? "; Secure" : "";
      /* Signing out must clear the shared .acti.ph cookie as well as a
         host-only one left by an older build, or another ACTI address would
         still consider the browser signed in. */
      const domain = oauth.domainAttribute(req);
      res.setHeader("Set-Cookie", [
        `cc_sid=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`,
        `cc_sid=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${domain ? domain : ""}${secure}`
      ]);
      return json(res, 200, { ok: true });
    }
  } catch (e) {
    return json(res, 500, { error: "Request failed", detail: String(e && e.message || e) });
  }

  return json(res, 404, { error: "Not found" });
};
