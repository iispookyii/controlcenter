/* ==========================================================================
   CONTROL CENTER — Student sign-in for the application records
   (Leading underscore: this file is a module, not a route.)

   How a student proves who they are, without an e-mail being sent:

   1. When staff save an application, the record gets a claim code. Only the
      hash of that code is kept; the code itself is shown to staff once, and
      staff passes it to the student the same way they hand over any office
      slip.
   2. The student enters their e-mail and that code. The server compares the
      hash, then hands back a signed, expiring token.
   3. The token only reaches the student's own records and only lets them ask
      for a name correction — never a status change, a result, or a PDF.

   Nothing here is enabled until STUDENT_SESSION_SECRET is set: codes are not
   issued, the sign-in route answers 503, and the staff screens keep working
   exactly as before.
   ========================================================================== */

const crypto = require("crypto");

/* No I, L, O, 0 or 1: a code is read from paper or dictated over the phone. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 8;
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const MAX_ATTEMPTS = 8;
const LOCK_MS = 60 * 60 * 1000;

function secret() {
  return String(process.env.STUDENT_SESSION_SECRET || "").trim();
}

/* A short secret is refused rather than used: it would sign every session. */
function configured() {
  return secret().length >= 16;
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeCode(value) {
  return String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function makeCode() {
  let raw = "";
  for (let i = 0; i < CODE_LENGTH; i++) raw += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return { code: raw.slice(0, 4) + "-" + raw.slice(4), normalized: raw };
}

function hashCode(code, salt, email) {
  return crypto.createHash("sha256").update(`${salt}:${normalizeEmail(email)}:${normalizeCode(code)}`).digest("hex");
}

/* The code shown to staff once; the record keeps only the salt and the hash. */
function issueClaim(email) {
  const generated = makeCode();
  const salt = crypto.randomBytes(16).toString("hex");
  return {
    code: generated.code,
    claimSalt: salt,
    claimCodeHash: hashCode(generated.normalized, salt, email),
    claimCodeIssuedAt: new Date().toISOString(),
    claimAttempts: 0,
    claimLockedUntil: null
  };
}

/* Compares a typed code with the record. A record without a code never
   matches, and the comparison is constant time. */
function checkClaim(record, code) {
  if (!record || !record.claimCodeHash || !record.claimSalt) return false;
  const typed = normalizeCode(code);
  if (typed.length !== CODE_LENGTH) return false;
  const expected = Buffer.from(String(record.claimCodeHash), "hex");
  const actual = Buffer.from(hashCode(typed, record.claimSalt, record.email), "hex");
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function locked(record) {
  const until = record && record.claimLockedUntil ? Date.parse(record.claimLockedUntil) : 0;
  return until > Date.now() ? until : 0;
}

function sign(value) {
  return crypto.createHmac("sha256", secret()).update(value).digest("base64url");
}

/* token = payload.signature ; the payload only names the e-mail and the end. */
function signSession(email, hours) {
  const payload = Buffer.from(JSON.stringify({
    email: normalizeEmail(email),
    exp: Date.now() + (hours ? hours * 3600 * 1000 : SESSION_TTL_MS)
  }), "utf8").toString("base64url");
  return { token: `${payload}.${sign(payload)}`, expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString() };
}

function readToken(token) {
  if (!configured()) return null;
  const parts = String(token || "").split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const expected = Buffer.from(sign(parts[0]));
  const actual = Buffer.from(parts[1]);
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null;
  let payload;
  try { payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")); }
  catch (_) { return null; }
  if (!payload || !payload.email || !Number.isFinite(payload.exp) || payload.exp < Date.now()) return null;
  return { email: normalizeEmail(payload.email), expiresAt: new Date(payload.exp).toISOString() };
}

/* The header the student screens send: Authorization: Bearer <token>. */
function readSession(req) {
  const header = String((req && req.headers && req.headers.authorization) || "");
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? readToken(match[1].trim()) : null;
}

module.exports = {
  ALPHABET,
  CODE_LENGTH,
  SESSION_TTL_MS,
  MAX_ATTEMPTS,
  LOCK_MS,
  configured,
  normalizeEmail,
  normalizeCode,
  issueClaim,
  checkClaim,
  locked,
  signSession,
  readToken,
  readSession
};
