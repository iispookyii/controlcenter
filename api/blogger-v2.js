/* ==========================================================================
   CONTROL CENTER — Blogger Auto V2: the thin door to the Apps Script

   V2 keeps the work where it belongs: the Apps Script owns the spreadsheet
   (intake, results, posters, mail), and this page only asks it to do something.
   Nothing here writes to Sheets, so there is one writer for the data and no
   second copy of the rules to drift.

     GET  /api/blogger-v2                      -> what this deployment can reach
     POST /api/blogger-v2 { action, payload }   -> run one action on the script

   Environment (both are needed before a button does anything):

     APPS_SCRIPT_URL     the web-app /exec URL of the Apps Script
     APPS_SCRIPT_TOKEN   the shared secret the script checks on every call

   The token is sent in the body and never returned; the URL is reported by
   host only, so a key put in the query string of the deployment is never
   printed on a page.
   ========================================================================== */

const { json, preflight, readJson, requireModule, logAudit } = require("./_lib");

/* The actions the script offers. This list is the contract: a button may only
   ask for something named here, so a typo cannot reach the script. */
const ACTIONS = [
  { key: "status", label: "Status", about: "Is the script awake, which sheet is it pointed at, and when did it last run?" },
  { key: "intake.preview", label: "Intake preview", about: "What would be written for an uploaded list. Nothing is written." },
  { key: "intake.save", label: "Intake save", about: "Write one batch into the intake tab, under a lock, once." },
  { key: "results.save", label: "Results save", about: "Save the Phase 2 results of one program and batch." },
  { key: "poster.make", label: "Poster", about: "Make the poster of one student from the saved row." },
  { key: "mail.send", label: "Mail", about: "Send the notice of one student from the saved row." }
];
const ACTION_KEYS = ACTIONS.map(action => action.key);

const TIMEOUT_MS = 30000;
const MODULE = "blogger2";

const env = (name) => String(process.env[name] || "").trim();
const url = () => env("APPS_SCRIPT_URL");

function configured() {
  return Boolean(url());
}

/* Host and path only: enough to see which deployment is wired, never the
   query string, which may carry a key. */
function safeEndpoint() {
  const raw = url();
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    return parsed.host + (parsed.pathname || "");
  } catch (_) {
    return "";
  }
}

function state() {
  return {
    ok: true,
    configured: configured(),
    endpoint: safeEndpoint(),
    tokenSet: Boolean(env("APPS_SCRIPT_TOKEN")),
    actions: ACTIONS,
    note: configured()
      ? "The page may ask the script to run these actions. The script is the only writer of the spreadsheet."
      : "No Apps Script is wired yet. Set APPS_SCRIPT_URL (and APPS_SCRIPT_TOKEN) in this deployment, then reload this page."
  };
}

async function askScript(action, payload, dryRun) {
  const body = JSON.stringify({
    action,
    token: env("APPS_SCRIPT_TOKEN"),
    dryRun: dryRun === true,
    payload: payload && typeof payload === "object" ? payload : {}
  });
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), TIMEOUT_MS) : null;
  let res;
  try {
    res = await fetch(url(), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      redirect: "follow",
      signal: controller ? controller.signal : undefined
    });
  } catch (error) {
    const aborted = error && (error.name === "AbortError" || /aborted/i.test(String(error.message || "")));
    return aborted
      ? { ok: false, status: 504, code: "apps_script_timeout", error: `The script did not answer within ${TIMEOUT_MS / 1000} seconds.` }
      : { ok: false, status: 502, code: "apps_script_unreachable", error: `The script could not be reached: ${String((error && error.message) || error)}` };
  } finally {
    if (timer) clearTimeout(timer);
  }

  const text = await res.text().catch(() => "");
  let answer = null;
  try { answer = text ? JSON.parse(text) : null; } catch (_) { answer = null; }

  if (!answer || typeof answer !== "object") {
    return {
      ok: false,
      status: 502,
      code: "apps_script_bad_answer",
      error: "The script answered, but not with JSON. Check that the deployment is a web app returning ContentService JSON.",
      detail: String(text || "").slice(0, 300)
    };
  }
  if (answer.ok === false) {
    return {
      ok: false,
      status: 409,
      code: String(answer.code || "apps_script_refused"),
      error: String(answer.error || "The script refused the action."),
      result: answer
    };
  }
  if (!res.ok) {
    return {
      ok: false,
      status: 502,
      code: "apps_script_http_error",
      error: `The script answered HTTP ${res.status}.`,
      result: answer
    };
  }
  return { ok: true, action, result: answer };
}

async function handle(req, res) {
  const method = String(req.method || "GET").toUpperCase();
  if (method === "OPTIONS") return preflight(res, "GET, POST, OPTIONS");

  const check = await requireModule(req, MODULE);
  if (!check.ok) return json(res, check.status, { ok: false, error: check.error, detail: check.detail });

  if (method === "GET") return json(res, 200, state());
  if (method !== "POST") return json(res, 405, { ok: false, error: "GET or POST only" });

  let body;
  try { body = await readJson(req); }
  catch (error) { return json(res, error.status || 400, { ok: false, error: error.message }); }

  const action = String((body && body.action) || "").trim();
  if (!ACTION_KEYS.includes(action)) {
    return json(res, 400, {
      ok: false,
      error: `action must be one of: ${ACTION_KEYS.join(", ")}`
    });
  }
  if (!configured()) {
    return json(res, 503, {
      ok: false,
      code: "apps_script_not_configured",
      error: "No Apps Script is wired yet (APPS_SCRIPT_URL is empty). Nothing was asked and nothing was written."
    });
  }

  const dryRun = Boolean(body && body.dryRun);
  const answer = await askScript(action, body && body.payload, dryRun);

  /* The audit line says what was asked, never the payload: a list of students
     does not belong in the log. */
  await logAudit(check.user, "blogger_v2_" + action.replace(/\./g, "_"), safeEndpoint(), dryRun ? "dry run" : "");
  return json(res, answer.ok ? 200 : answer.status, answer);
}

module.exports = handle;
module.exports.ACTIONS = ACTIONS;
module.exports.ACTION_KEYS = ACTION_KEYS;
module.exports.state = state;
module.exports.safeEndpoint = safeEndpoint;
module.exports.askScript = askScript;
module.exports.TIMEOUT_MS = TIMEOUT_MS;
