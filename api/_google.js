/* ==========================================================================
   CONTROL CENTER — Google service account client (no dependencies)

   Used by the Student Concerns module to
     - write tickets to the Google Sheet   (Sheets API)
     - upload proofs to Google Drive       (Drive API)
     - send e-mail as management@actinst.com (Gmail API, domain-wide delegation)

   Environment (Vercel → Project → Settings → Environment Variables):
     GOOGLE_SERVICE_ACCOUNT_JSON   the whole key file downloaded from Google Cloud
                                   (or GOOGLE_SERVICE_ACCOUNT_EMAIL +
                                    GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY)
     GOOGLE_SENDER_EMAIL           mailbox the e-mails are sent from
     GOOGLE_TOKEN_URL / GOOGLE_API_BASE   internal: test overrides

   One-time Google setup — see README → "Student Concerns: e-mail and status
   updates".
   ========================================================================== */

const crypto = require("crypto");

const API_BASE = String(process.env.GOOGLE_API_BASE || "https://www.googleapis.com").replace(/\/+$/, "");
const TOKEN_URL = String(process.env.GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token").trim();
const TIMEOUT_MS = 20000;
const TOKEN_SKEW_MS = 60 * 1000;

const SCOPES = {
  sheets: "https://www.googleapis.com/auth/spreadsheets",
  drive: "https://www.googleapis.com/auth/drive",
  gmail: "https://www.googleapis.com/auth/gmail.send"
};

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
  if (!res.ok || !data.access_token) throw googleError("Google sign-in", res.status, data);
  tokens.set(key, { token: data.access_token, expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000 });
  return data.access_token;
}

async function call(path, { method = "GET", scopes, subject, body, headers = {} } = {}) {
  const token = await getAccessToken(scopes, subject);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(API_BASE + path, {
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
    `/sheets/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties(sheetId,title)`,
    { scopes: [SCOPES.sheets] }
  );
  return (data.sheets || []).map(s => ({ sheetId: s.properties.sheetId, title: s.properties.title }));
}

/* The range goes into the URL: the tab name is percent-encoded, but the "!"
   and ":" that separate the parts must stay literal for the Sheets API. */
function encodeRange(title, range) {
  return `'${encodeURIComponent(String(title)).replace(/'/g, "%27")}'!${range}`;
}

/* Values as the sheet stores them: dates come back as serial numbers. */
async function sheetsRead(spreadsheetId, title, range = "A1:ZZ") {
  const data = await call(
    `/sheets/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeRange(title, range)}` +
      "?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER&majorDimension=ROWS",
    { scopes: [SCOPES.sheets] }
  );
  return Array.isArray(data.values) ? data.values : [];
}

/* data: [{ range: "'Tab'!K5", values: [[...]] }] — written the way a user would type them */
async function sheetsBatchWrite(spreadsheetId, data) {
  return call(`/sheets/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`, {
    method: "POST",
    scopes: [SCOPES.sheets],
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ valueInputOption: "USER_ENTERED", data })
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

/* "Anyone with the link can view" — the same access the form's uploads have */
async function driveMakePublic(fileId) {
  return call(`/drive/v3/files/${encodeURIComponent(fileId)}/permissions?supportsAllDrives=true`, {
    method: "POST",
    scopes: [SCOPES.drive],
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "anyone", role: "reader" })
  });
}

async function driveDownload(fileId) {
  const token = await getAccessToken([SCOPES.drive]);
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

/* ---------- Gmail ---------- */

/* raw: the whole MIME message, base64url encoded */
async function gmailSend(raw) {
  const sender = senderEmail();
  if (!sender) throw new Error("GOOGLE_SENDER_EMAIL is not set");
  const data = await call("/gmail/v1/users/me/messages/send", {
    method: "POST",
    scopes: [SCOPES.gmail],
    subject: sender,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ raw })
  });
  return { id: data.id };
}

module.exports = {
  SCOPES,
  credentials,
  isConfigured,
  senderEmail,
  getAccessToken,
  a1,
  encodeRange,
  colLetter,
  sheetsMeta,
  sheetsRead,
  sheetsBatchWrite,
  driveUpload,
  driveMakePublic,
  driveDownload,
  gmailSend
};
