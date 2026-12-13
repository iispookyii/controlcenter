/* ==========================================================================
   CONTROL CENTER — Google API client (no dependencies)

   Used by the Student Concerns module to
     - write tickets to the Google Sheet     (Sheets API, service account)
     - upload proofs to Google Drive         (Drive API, service account)
     - send e-mail as management@actinst.com (Gmail API)

   E-mail is sent with a user OAuth refresh token when all three GOOGLE_OAUTH_*
   variables are set (api/google.js mints the token). Without them it falls
   back to the service account impersonating GOOGLE_SENDER_EMAIL through
   domain-wide delegation (legacy path, kept for rollback).

   Environment (Vercel → Project → Settings → Environment Variables):
     GOOGLE_SERVICE_ACCOUNT_JSON   the whole key file downloaded from Google Cloud
                                   (or GOOGLE_SERVICE_ACCOUNT_EMAIL +
                                    GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY)
     GOOGLE_SENDER_EMAIL           mailbox the e-mails are sent from
     GOOGLE_OAUTH_CLIENT_ID        OAuth web client id (Gmail sending)
     GOOGLE_OAUTH_CLIENT_SECRET    OAuth web client secret
     GOOGLE_OAUTH_REFRESH_TOKEN    refresh token from /api/google/connect
     GOOGLE_TOKEN_URL / GOOGLE_API_BASE / GOOGLE_SHEETS_BASE   internal: test overrides

   One-time Google setup — see README → "Student Concerns: e-mail and status
   updates".
   ========================================================================== */

const crypto = require("crypto");

const API_BASE = String(process.env.GOOGLE_API_BASE || "https://www.googleapis.com").replace(/\/+$/, "");
/* The Sheets API has its own host. https://www.googleapis.com/sheets/v4/... is
   not routed: Google answers 404 there, exactly like a spreadsheet that does
   not exist. Drive (/drive/v3) and Gmail (/gmail/v1) are served from
   www.googleapis.com as usual. */
const SHEETS_BASE = String(process.env.GOOGLE_SHEETS_BASE || "https://sheets.googleapis.com").replace(/\/+$/, "");
const TOKEN_URL = String(process.env.GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token").trim();
const TIMEOUT_MS = 20000;
const TOKEN_SKEW_MS = 60 * 1000;

const SCOPES = {
  sheets: "https://www.googleapis.com/auth/spreadsheets",
  drive: "https://www.googleapis.com/auth/drive",
  gmail: "https://www.googleapis.com/auth/gmail.send"
};

/* The Gmail scopes that allow READING the mailbox. gmail.send is deliberately
   not among them: it can send, and nothing else. */
const GMAIL_READ_SCOPES = [
  "https://mail.google.com/",
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/gmail.compose",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.metadata"
];

/* Warm instances reuse tokens until shortly before they expire */
const tokens = new Map();

function credentials() {
  const email = String(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || "").trim();
  const key = String(process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || "").replace(/\\n/g, "\n").trim();
  if (email && key) return { email, key };
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed.client_email && parsed.private_key) {
        return { email: String(parsed.client_email).trim(), key: String(parsed.private_key).replace(/\\n/g, "\n").trim() };
      }
    } catch (_) { /* not valid JSON */ }
  }
  return null;
}

function isConfigured() {
  return !!credentials();
}

function senderEmail() {
  return String(process.env.GOOGLE_SENDER_EMAIL || "").trim();
}

const b64url = (input) => Buffer.from(input).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function signJwt(scopes, subject) {
  const cred = credentials();
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const claims = { iss: cred.email, scope: scopes.join(" "), aud: TOKEN_URL, iat: now, exp: now + 3600 };
  if (subject) claims.sub = subject;
  const input = b64url(JSON.stringify(header)) + "." + b64url(JSON.stringify(claims));
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(input);
  signer.end();
  return input + "." + b64url(signer.sign(cred.key));
}

function googleError(what, status, data) {
  let message = "";
  if (data && typeof data === "object") {
    if (data.error && typeof data.error === "object") message = data.error.message || "";
    else if (typeof data.error === "string") message = data.error_description || data.error;
  }
  if (!message) message = typeof data === "string" && data ? data.slice(0, 300) : `HTTP ${status}`;
  const err = new Error(`${what}: ${message}`);
  err.status = status;
  err.googleMessage = message; // what Google itself said, without the request path
  // the code of the token endpoint itself (invalid_client, unauthorized_client, ...)
  err.googleError = data && typeof data === "object" && typeof data.error === "string" ? data.error : "";
  return err;
}

async function getAccessToken(scopes, subject) {
  const key = scopes.join(" ") + "|" + (subject || "");
  const cached = tokens.get(key);
  if (cached && cached.expiresAt - TOKEN_SKEW_MS > Date.now()) return cached.token;

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: signJwt(scopes, subject)
    }).toString()
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    const err = googleError("Google sign-in", res.status, data);
    // "unauthorized_client" while acting as a mailbox: the service account is
    // not (or no longer) allowed to send Gmail as that mailbox.
    if (err.googleError === "unauthorized_client" && subject) {
      err.code = "gmail_unauthorized";
      err.message =
        `Google sign-in: the service account is not allowed to send e-mail as ${subject}. ` +
        "In admin.google.com → Security → Access and data control → API controls → Domain-wide delegation, " +
        `add the service account's Client ID with the scope ${scopes.join(" ")}. ` +
        `Google said: ${err.googleMessage}`;
    }
    throw err;
  }
  tokens.set(key, { token: data.access_token, expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000 });
  return data.access_token;
}

async function call(path, { method = "GET", scopes, subject, body, headers = {}, base = API_BASE } = {}) {
  const token = await getAccessToken(scopes, subject);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(base + path, {
      method,
      signal: controller.signal,
      headers: { Authorization: `Bearer ${token}`, ...headers },
      body
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }
    if (!res.ok) throw googleError(path.split("?")[0], res.status, data);
    return data;
  } finally {
    clearTimeout(timer);
  }
}

/* ---------- Sheets ---------- */

/* "Form Responses 2" + "A1:ZZ" -> "'Form Responses 2'!A1:ZZ" */
function a1(title, range) {
  return `'${String(title).replace(/'/g, "''")}'!${range}`;
}

/* 0 -> A, 25 -> Z, 26 -> AA */
function colLetter(index) {
  let out = "";
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

async function sheetsMeta(spreadsheetId) {
  const data = await call(
    `/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties(sheetId,title,gridProperties(rowCount,columnCount))`,
    { scopes: [SCOPES.sheets], base: SHEETS_BASE }
  );
  return (data.sheets || []).map(s => ({
    sheetId: s.properties.sheetId,
    title: s.properties.title,
    rowCount: s.properties.gridProperties ? s.properties.gridProperties.rowCount : undefined,
    columnCount: s.properties.gridProperties ? s.properties.gridProperties.columnCount : undefined
  }));
}

/* Makes room for `count` columns: the grid of the tab grows when it has fewer.
   Returns true when it was enlarged. A values write beyond the last column is
   refused by Google ("exceeds grid limits"), which is why this comes first. */
async function sheetsEnsureColumns(spreadsheetId, title, count) {
  const sheets = await sheetsMeta(spreadsheetId);
  const sheet = sheets.find(s => String(s.title) === String(title));
  const have = sheet ? Number(sheet.columnCount) || 0 : 0;
  if (!sheet || !have || have >= count) return false;
  await call(`/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`, {
    method: "POST",
    scopes: [SCOPES.sheets],
    base: SHEETS_BASE,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      requests: [{
        updateSheetProperties: {
          properties: { sheetId: sheet.sheetId, gridProperties: { columnCount: count } },
          fields: "gridProperties.columnCount"
        }
      }]
    })
  });
  return true;
}

/* The range goes into the URL: the tab name is percent-encoded, but the "!"
   and ":" that separate the parts must stay literal for the Sheets API. */
function encodeRange(title, range) {
  return `'${encodeURIComponent(String(title)).replace(/'/g, "%27")}'!${range}`;
}

/* Values as the sheet stores them: dates come back as serial numbers. */
async function sheetsRead(spreadsheetId, title, range = "A1:ZZ") {
  const data = await call(
    `/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeRange(title, range)}` +
      "?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER&majorDimension=ROWS",
    { scopes: [SCOPES.sheets], base: SHEETS_BASE }
  );
  return Array.isArray(data.values) ? data.values : [];
}

/* data: [{ range: "'Tab'!K5", values: [[...]] }] — written the way a user would
   type them (dates and formulas are understood). Pass "RAW" as the third
   argument to store the values exactly as they are, without parsing. */
async function sheetsBatchWrite(spreadsheetId, data, valueInputOption = "USER_ENTERED") {
  return call(`/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`, {
    method: "POST",
    scopes: [SCOPES.sheets],
    base: SHEETS_BASE,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ valueInputOption, data })
  });
}

/* ---------- Drive ---------- */

async function driveUpload({ folderId, name, mimeType, content }) {
  const boundary = "cc" + crypto.randomBytes(12).toString("hex");
  const metadata = { name, mimeType };
  if (folderId) metadata.parents = [folderId];
  const head = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
    "utf8"
  );
  const tail = Buffer.from(`\r\n--${boundary}--`, "utf8");
  const body = Buffer.concat([head, Buffer.isBuffer(content) ? content : Buffer.from(content), tail]);
  const data = await call(
    "/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink",
    {
      method: "POST",
      scopes: [SCOPES.drive],
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body
    }
  );
  return { id: data.id, name: data.name || name, url: data.webViewLink || `https://drive.google.com/file/d/${data.id}/view` };
}

/* A file bigger than one request can carry is uploaded in parts: Google
   opens a session and hands back the address the bytes are sent to. The
   address is a secret of its own, so it is only ever used for this upload. */
async function driveUploadStart({ folderId, name, mimeType, size }) {
  const metadata = { name, mimeType };
  if (folderId) metadata.parents = [folderId];
  const token = await getAccessToken([SCOPES.drive]);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(
      `${API_BASE}/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,name,webViewLink`,
      {
        method: "POST",
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Type": mimeType,
          "X-Upload-Content-Length": String(size)
        },
        body: JSON.stringify(metadata)
      }
    );
    const location = res.headers.get("location") || "";
    if (!res.ok || !location) {
      const text = await res.text();
      let data = text;
      try { data = JSON.parse(text); } catch (_) { /* keep the text */ }
      throw googleError("/upload/drive/v3/files", res.status, data);
    }
    return location;
  } finally {
    clearTimeout(timer);
  }
}

/* Only Google's own upload address is ever called with a part of a file. */
function isUploadUri(uri) {
  try {
    const target = new URL(String(uri));
    const base = new URL(API_BASE);
    return target.origin === base.origin
      && /^\/upload\/drive\/v3\/files$/.test(target.pathname)
      && !!target.searchParams.get("upload_id");
  } catch (_) {
    return false;
  }
}

/* One part of a file: Google answers 308 until the last byte has arrived. */
async function driveUploadChunk({ uri, content, start, total }) {
  if (!isUploadUri(uri)) throw new Error("The upload address is not valid.");
  const token = await getAccessToken([SCOPES.drive]);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(String(uri), {
      method: "PUT",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Length": String(content.length),
        "Content-Range": `bytes ${start}-${start + content.length - 1}/${total}`
      },
      body: content
    });
    if (res.status === 308) return { done: false };
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }
    if (!res.ok || !data || !data.id) throw googleError("drive upload", res.status, data);
    return {
      done: true,
      file: { id: data.id, name: data.name || "", url: data.webViewLink || `https://drive.google.com/file/d/${data.id}/view` }
    };
  } finally {
    clearTimeout(timer);
  }
}

/* Moves a file to the trash. Works for a file the account may organise; the
   caller treats a refusal as "the file stays in Drive". */
async function driveTrash(fileId) {
  return call(`/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true&fields=id,trashed`, {
    method: "PATCH",
    scopes: [SCOPES.drive],
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ trashed: true })
  });
}

/* Files the service account can see. The Sheets API answers 404 both for a
   wrong spreadsheet id and for a file that is not shared with the account;
   this list tells the two apart. */
async function driveList(query, fields = "files(id,name)") {
  const data = await call(
    `/drive/v3/files?q=${encodeURIComponent(query)}&fields=${encodeURIComponent(fields)}` +
      "&pageSize=50&supportsAllDrives=true&includeItemsFromAllDrives=true",
    { scopes: [SCOPES.drive] }
  );
  return Array.isArray(data.files) ? data.files : [];
}

/* "Anyone with the link can view" — the same access the form's uploads have */
async function driveMakePublic(fileId) {
  return call(`/drive/v3/files/${encodeURIComponent(fileId)}/permissions?supportsAllDrives=true`, {
    method: "POST",
    scopes: [SCOPES.drive],
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "anyone", role: "reader" })
  });
}

/* The file is read as the connected account when one is given, so a file that
   only management@actinst.com can open is readable. Without it the service
   account is used, which is what Student Concerns has always done. */
async function driveDownload(fileId, client) {
  const token = client ? await getUserAccessToken(false, client) : await getAccessToken([SCOPES.drive]);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE}/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal
    });
    if (!res.ok) {
      const text = await res.text();
      let data = text;
      try { data = JSON.parse(text); } catch (_) { /* keep the text */ }
      throw googleError("drive download", res.status, data);
    }
    return Buffer.from(await res.arrayBuffer());
  } finally {
    clearTimeout(timer);
  }
}

/* The name and the type of one file in Drive, without downloading it: the
   name decides whether a link is an .xlsx or a CSV, and the type says whether
   the file is a Google Doc at all. A file that cannot be asked about keeps
   the name "" and is read as a workbook anyway. */
async function driveName(fileId, client) {
  const token = client ? await getUserAccessToken(false, client) : await getAccessToken([SCOPES.drive]);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE}/drive/v3/files/${encodeURIComponent(fileId)}?fields=name,mimeType&supportsAllDrives=true`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal
    });
    if (!res.ok) {
      const text = await res.text();
      let data = text;
      try { data = JSON.parse(text); } catch (_) { /* keep the text */ }
      throw googleError("drive name", res.status, data);
    }
    const file = await res.json();
    return { name: String((file && file.name) || ""), mimeType: String((file && file.mimeType) || "") };
  } finally {
    clearTimeout(timer);
  }
}

/* ---------- Gmail ---------- */

/* Typed errors, so api/_mailer.js can tell the staff exactly what to do. */
class GmailNotConfiguredError extends Error {
  constructor(message) {
    super(message);
    this.name = "GmailNotConfiguredError";
    this.code = "gmail_not_configured";
  }
}

class GmailReauthRequired extends Error {
  constructor(message) {
    super(message);
    this.name = "GmailReauthRequired";
    this.code = "gmail_reauth_required";
  }
}

const REAUTH_HINT =
  "Google access has expired or was revoked. Run /api/google/connect?key=<CRON_SECRET> again " +
  "and update GOOGLE_OAUTH_REFRESH_TOKEN.";

/* The OAuth web client + the refresh token minted by /api/google/connect.
   THIS IS THE STUDENT CONCERNS PATH. Moving Blogger to another Cloud project
   must never change these three values: a refresh token is bound to the client
   that minted it, so swapping them under Concerns turns every notice into
   invalid_grant. */
function oauthClient() {
  const clientId = String(process.env.GOOGLE_OAUTH_CLIENT_ID || "").trim();
  const clientSecret = String(process.env.GOOGLE_OAUTH_CLIENT_SECRET || "").trim();
  const refreshToken = String(process.env.GOOGLE_OAUTH_REFRESH_TOKEN || "").trim();
  return clientId && clientSecret && refreshToken ? { clientId, clientSecret, refreshToken } : null;
}

/* Blogger Automation may run on its OWN OAuth client, so that migrating that
   module to another Cloud project leaves the Concerns values untouched. When
   the BLOGGER_OAUTH_* trio is absent this returns the shared client and every
   caller behaves exactly as it did before. */
function bloggerClient() {
  const clientId = String(process.env.BLOGGER_OAUTH_CLIENT_ID || "").trim();
  const clientSecret = String(process.env.BLOGGER_OAUTH_CLIENT_SECRET || "").trim();
  const refreshToken = String(process.env.BLOGGER_OAUTH_REFRESH_TOKEN || "").trim();
  if (clientId && clientSecret && refreshToken) return { clientId, clientSecret, refreshToken };
  return oauthClient();
}

/* "oauth" | "service-account" | "none". `client` is undefined for the shared
   client (Concerns) and bloggerClient() for the automation module. */
function gmailMode(client) {
  const c = client === undefined ? oauthClient() : client;
  if (c) return "oauth";
  if (isConfigured() && senderEmail()) return "service-account";
  return "none";
}

/* Warm instances reuse the user's access token until shortly before it expires */
const userTokens = new Map();

function userTokenKey(oauth) {
  return crypto.createHash("sha256").update(oauth.clientId + "\n" + oauth.refreshToken).digest("hex");
}

async function httpRequest(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

/* Access token of the authorized user (management@actinst.com) */
async function getUserAccessToken(force, client) {
  const oauth = client === undefined ? oauthClient() : client;
  if (!oauth) {
    throw new GmailNotConfiguredError(
      "Google OAuth is not configured (GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, " +
      "GOOGLE_OAUTH_REFRESH_TOKEN — or their BLOGGER_OAUTH_* counterparts for Bloggger Automation)."
    );
  }
  const key = userTokenKey(oauth);
  const cached = userTokens.get(key);
  if (!force && cached && cached.expiresAt - TOKEN_SKEW_MS > Date.now()) return cached.token;

  const res = await httpRequest(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: oauth.clientId,
      client_secret: oauth.clientSecret,
      refresh_token: oauth.refreshToken
    }).toString()
  });
  const data = res.data && typeof res.data === "object" ? res.data : {};
  if (!res.ok || !data.access_token) {
    userTokens.delete(key);
    if (data.error === "invalid_client") {
      throw googleError(
        "Google sign-in (check GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET — or " +
        "BLOGGER_OAUTH_CLIENT_ID / BLOGGER_OAUTH_CLIENT_SECRET when Blogger runs on its own client " +
        "— and that the refresh token was minted by that same client)",
        res.status, data);
    }
    if (data.error === "invalid_grant" || res.status === 401) throw new GmailReauthRequired(REAUTH_HINT);
    if (data.error === "unauthorized_client") {
      // Google does not let this OAuth client get a token at all
      const err = googleError("Google sign-in", res.status, data);
      err.code = "gmail_unauthorized";
      err.message =
        "Google sign-in: Google does not allow this OAuth client to get a token. " +
        "Check GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET (the web client of the Google Cloud project). " +
        `Google said: ${err.googleMessage}`;
      throw err;
    }
    throw googleError("Google sign-in", res.status, data);
  }
  userTokens.set(key, {
    token: data.access_token,
    expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    /* The scopes Google actually granted. A refresh-token exchange returns them
       space-separated; some responses carry an array. Kept so a caller can ask
       "does this token carry X?" instead of guessing from a refusal. */
    scopes: String(data.scope || "")
      .split(/\s+/)
      .filter(Boolean)
  });
  return data.access_token;
}

/* The scopes the current access token was granted, or [] when Google did not
   say (then nothing may be concluded from it). */
async function userTokenScopes(force, client) {
  const oauth = client === undefined ? oauthClient() : client;
  if (!oauth) return [];
  const token = await getUserAccessToken(force, oauth);
  const cached = userTokens.get(userTokenKey(oauth));
  return cached && Array.isArray(cached.scopes) ? cached.scopes : [];
}

/* The mailbox the refresh token belongs to (gmail.send is enough for this) */
let profile = null; // { key, email }
async function authorizedUser(key, token) {
  if (profile && profile.key === key) return profile.email;
  const res = await httpRequest(`${API_BASE}/gmail/v1/users/me/profile`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  const email = res.ok && res.data && res.data.emailAddress ? String(res.data.emailAddress) : "";
  profile = { key, email };
  return email;
}

/* Sends as the authorized user ("me"). From: stays GOOGLE_SENDER_EMAIL. */
async function gmailSendAsUser(raw, sender, client) {
  const oauth = client === undefined ? oauthClient() : client;
  const key = userTokenKey(oauth);
  let token = await getUserAccessToken(false, oauth);
  let result = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    result = await httpRequest(`${API_BASE}/gmail/v1/users/me/messages/send`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ raw })
    });
    if (result.status !== 401) break;
    if (attempt === 0) { token = await getUserAccessToken(true, oauth); continue; } // expired early: refresh once
    throw new GmailReauthRequired(REAUTH_HINT);
  }
  if (!result.ok) throw googleError("/gmail/v1/users/me/messages/send", result.status, result.data);

  // Gmail always sends as the authorized user; say so when it is not the configured sender.
  const who = await authorizedUser(key, token).catch(() => "");
  if (who && who.toLowerCase() !== sender.toLowerCase()) {
    console.warn(`[gmail] The refresh token belongs to ${who}, but GOOGLE_SENDER_EMAIL is ${sender}. Mail is sent as ${who}.`);
  }
  return { id: result.data && result.data.id };
}

/* Sends as the service account acting as the mailbox (domain-wide delegation) */
async function gmailSendAsServiceAccount(raw, sender) {
  const data = await call("/gmail/v1/users/me/messages/send", {
    method: "POST",
    scopes: [SCOPES.gmail],
    subject: sender,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ raw })
  });
  return { id: data.id };
}

/* raw: the whole MIME message, base64url encoded.
   `client` is undefined for the shared (Concerns) client and bloggerClient()
   for Blogger Automation, which lets the two modules run on different OAuth
   projects without touching each other. */
async function gmailSend(raw, client) {
  const sender = senderEmail();
  if (!sender) throw new GmailNotConfiguredError("GOOGLE_SENDER_EMAIL is not set");
  const oauth = client === undefined ? oauthClient() : client;
  const primary = gmailMode(oauth);
  if (primary === "none") {
    throw new GmailNotConfiguredError(
      "Gmail is not configured: set GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET and " +
      "GOOGLE_OAUTH_REFRESH_TOKEN, or the legacy service-account variables."
    );
  }
  try {
    return primary === "oauth" ? await gmailSendAsUser(raw, sender, oauth) : await gmailSendAsServiceAccount(raw, sender);
  } catch (e) {
    // "unauthorized_client": Google does not let this OAuth client get a token
    // at all. The service account (domain-wide delegation), when it is
    // configured, may still be allowed.
    if (!e || e.code !== "gmail_unauthorized" || primary !== "oauth" || !isConfigured()) throw e;
    console.warn("[gmail] The OAuth sign-in was refused by Google; trying the service account.");
    try {
      return await gmailSendAsServiceAccount(raw, sender);
    } catch (e2) {
      const both = new Error(`${e.message} The service-account sign-in was refused as well: ${e2.message}`);
      both.code = e2 && e2.code ? e2.code : e.code;
      both.googleMessage = (e2 && e2.googleMessage) || (e && e.googleMessage) || "";
      throw both;
    }
  }
}

module.exports = {
  SCOPES,
  apiBase: API_BASE,
  sheetsBase: SHEETS_BASE,
  GmailNotConfiguredError,
  GmailReauthRequired,
  credentials,
  isConfigured,
  senderEmail,
  oauthClient,
  bloggerClient,
  gmailMode,
  getAccessToken,
  getUserAccessToken,
  userTokenScopes,
  GMAIL_READ_SCOPES,
  a1,
  encodeRange,
  colLetter,
  sheetsMeta,
  sheetsRead,
  sheetsBatchWrite,
  sheetsEnsureColumns,
  driveUpload,
  driveUploadStart,
  driveUploadChunk,
  isUploadUri,
  driveTrash,
  driveMakePublic,
  driveDownload,
  driveName,
  driveList,
  gmailSend
};
