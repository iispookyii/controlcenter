/* ==========================================================================
   CONTROL CENTER — one Google OAuth client, one callback, every ACTI address

   controlcenter.acti.ph, membership.acti.ph, examapp.acti.ph and any address
   added later are the same deployment under different names. If each one asked
   Google for its own callback, every new name would need its own Authorized
   redirect URI in Google Cloud, its own consent-screen save, and its own
   callback cookie — and until somebody does that, the address answers
   "This sign-in address is not configured for Google OAuth."

   So every *.acti.ph address now sends Google the one registered callback,
   https://controlcenter.acti.ph/api/google/callback, and writes the cookies
   that trip needs for the shared domain (.acti.ph), which the browser sends to
   every ACTI subdomain. The signed state remembers the address the visitor
   came from, so they are handed back there, already signed in, and the office
   registers the callback in Google Cloud exactly once.

   Nothing about the address is taken from the query string: the origin travels
   inside the HMAC-signed state, so it cannot be edited by a visitor.

   Environment (both optional):
     AUTH_CANONICAL_HOST   controlcenter.acti.ph — the host that owns the callback
     AUTH_COOKIE_DOMAIN    .acti.ph — the domain the sign-in cookies are written for

   Preview branch hosts (…vercel.app) are not inside that domain, so they keep
   the old behaviour: their own callback on their own host. See
   docs/oauth-preview-callback.md.
   ========================================================================== */

function hostOf(req) {
  return String(req && req.headers && (req.headers["x-forwarded-host"] || req.headers.host) || "")
    .split(",")[0].trim().toLowerCase();
}

function canonicalHost() {
  return String(process.env.AUTH_CANONICAL_HOST || "controlcenter.acti.ph").trim().toLowerCase();
}

function siteDomain() {
  return String(process.env.AUTH_COOKIE_DOMAIN === undefined ? ".acti.ph" : process.env.AUTH_COOKIE_DOMAIN)
    .trim().toLowerCase();
}

function insideDomain(host, domain) {
  if (!host || !domain) return false;
  const bare = domain.replace(/^\./, "");
  return host === bare || host.endsWith(domain);
}

/* The one callback that is registered in Google Cloud, for every ACTI address */
function canonicalCallback(req) {
  return insideDomain(hostOf(req), siteDomain()) ? `https://${canonicalHost()}/api/google/callback` : "";
}

/* The cookie Domain for sign-in cookies written while serving this host */
function cookieDomain(req) {
  return insideDomain(hostOf(req), siteDomain()) ? siteDomain() : "";
}

function hostFromUrl(value) {
  try { return new URL(String(value || "")).host.toLowerCase(); }
  catch (_) { return ""; }
}

const isLocal = (host) => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
const isHost = (host) => /^[a-z0-9.-]+(:\d+)?$/.test(host);

/* Where to send the visitor after the callback, which may have run on another
   ACTI address. `sameSite` keeps the promise that the cookie set on the
   callback host is also sent on the host we hand them back to; when that cannot
   hold, the visitor simply stays on the callback host instead of bouncing
   between two addresses that cannot see one another's cookie. */
function handBack(callbackUrl, fromHost, path, options) {
  const target = String(path || "") || "/";
  const origin = String(fromHost || "").toLowerCase();
  const callback = hostFromUrl(callbackUrl);
  if (!origin || origin === callback || !isHost(origin) || target.charAt(0) !== "/") return target;
  const mustShare = !options || options.sameSite !== false;
  if (mustShare) {
    const domain = siteDomain();
    if (!domain || !insideDomain(origin, domain) || !insideDomain(callback, domain)) return target;
  }
  return `${isLocal(origin) ? "http" : "https"}://${origin}${target}`;
}

/* A cookie attribute string for the shared domain, or "" when this host is not
   inside it. The leading "; Domain=…" is ready to append to a Set-Cookie. */
function domainAttribute(req) {
  const domain = cookieDomain(req);
  return domain ? `; Domain=${domain}` : "";
}

module.exports = {
  hostOf,
  canonicalHost,
  siteDomain,
  insideDomain,
  canonicalCallback,
  cookieDomain,
  hostFromUrl,
  handBack,
  domainAttribute
};
