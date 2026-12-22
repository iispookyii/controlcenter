/* ==========================================================================
   CONTROL CENTER — BLOGGER AUTO V2 PROXY (pure proxy papunta sa Google Apps Script `doPost`!)
   --------------------------------------------------------------------------
   • Front-end UI ay nasa `js/blogger-v2.js` sa menu na `Blogger Auto V2` (`#/blogger-v2`).
   • Ang engine (Lahat ng Phase 1–6 logic, QR generation, Blogger API, Drive QR
     folder `135kJ6...`, `.xlsx` parser, emails, at strict safety rules) ay ang
     Google Apps Script nasa workbook na `ACTI BLOGGER V2` (`1xaW06oAS7...`).

   • Secret na ginagamit (Vercel Environment Variables):
       BLOGGER_V2_GAS_URL   = Web App URL ng Apps Script (nagtatapos sa `/exec`)
       BLOGGER_V2_GAS_TOKEN = naka-match sa Script Property `BV2_API_SECRET`
                              (gawin sa Apps Script editor: i-Run ang `setupWebToken`)

   • Security:
       - Kailangan ng aktibong admin session na may `bloggerv2` o `blogger` module permission
         (`requireAdmin(req, "bloggerv2")` mula sa `api/_lib.js` — Super Admin, o admin na may `bloggerv2` / `blogger` permission sa Admins & Permissions).
       - HINDI kailanman ibinibigay sa browser ang `BLOGGER_V2_GAS_TOKEN` o ang
         URL ng Apps Script! Ang browser ay tumatawag lamang sa relative URL na
         `/api/blogger-v2`. Ang `token` ay dito lamang sa server isinasama bago
         i-post sa Apps Script (`POST` body sa unang hop — hindi na isinasama sa
         mga 302/301/303 `GET` redirect hops kaya hindi naipapasa sa iba pang host!).
       - Whitelist lang ng 36 engine actions + `bv2_version` health handshake ang
         tinatanggap para hindi maging open-ended bridge ang endpoint na ito.
       - Walang sariling business logic o external spreadsheet writes dito sa CC.
   ========================================================================== */

const { json, preflight, readJson, requireAdmin, logAudit } = require("./_lib");

// Local Vercel actions in `api/_bv2_local.js` that access the V2 workbook
// (`1xaW06...`) DIRECTLY via Google Sheets API (no Apps Script `Code.gs` redeploy needed).
// Note: `downloadForPoster` here is strictly READ-ONLY (`GET` on `FOR POSTER` only).
const LOCAL_ACTION_NAMES = new Set([
  "emailSetupRead", "emailTemplateSave", "emailProgramSave", "emailInstituteSave",
  "previewExamList", "applyExamList", "reapplyExamList", "downloadForPoster"
]);
const LOCAL_AUDIT_ACTIONS = new Set([
  "emailTemplateSave", "emailProgramSave", "emailInstituteSave", "applyExamList", "reapplyExamList"
]);

const ALLOWED_ACTIONS = new Set([
  "options", "setupTabs", "loadRefs", "health", "syncSource", "refreshMaps",
  "previewPoster", "buildPoster", "buildThisWeek",
  "previewForBloggerList", "applyForBloggerList", "syncPages", "previewCreatePages", "createPages",
  "previewQr", "createQr",
  "previewResultsLink", "importResultsLink", "previewResultsTab", "importResultsTab",
  "previewEmails", "sendEmails",
  "previewBloggerUpdates", "applyBloggerUpdates",
  "previewDeleteFailed", "applyDeleteFailed",
  "certCheck", "certExport",
  "previewDates", "applyDates",
  "openRunLog", "pauseQueue", "resumeQueue",
  "previewGuardedTrash", "applyGuardedTrash",
  "readTab",
  "bv2_version"
]);

// Actions na may mabigat na side effects — ilo-log sa CC `audit` log (isang beses lang,
// hindi bawat cursor chunk, para hindi dumami nang sobra ang entries).
const AUDITED_ACTIONS = new Set([
  "setupTabs", "loadRefs", "syncSource", "refreshMaps",
  "buildPoster", "buildThisWeek", "applyForBloggerList", "syncPages", "createPages", "createQr",
  "importResultsLink", "importResultsTab", "sendEmails", "applyBloggerUpdates",
  "applyDeleteFailed", "certExport", "applyDates", "pauseQueue", "resumeQueue", "applyGuardedTrash"
]);

async function postToGas(gasUrl, payload, timeoutMs) {
  const bodyStr = JSON.stringify(payload);
  let currentUrl = String(gasUrl || "").trim();
  let method = "POST";
  let body = bodyStr;

  // Manual redirect loop — sa Google Apps Script Web App, ang unang `POST` sa `/exec` ay:
  //   1) pinapatakbo ang `doPost(e)` mo na, at pagkatapos ay
  //   2) nagbibigay ng `302` papunta sa `https://script.googleusercontent.com/macros/echo?...`
  //      kung saan naka-save ang TextOutput JSON result.
  // Pagkatapos ng `302`, ang tunay na nakuha ng JSON result ay sa pagsunod sa `Location` URL
  // (`GET`, ganun din ang ginagawa ng `redirect: "follow"` ng browser at Node `fetch`).
  for (let hop = 0; hop < 7; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res;
    try {
      res = await fetch(currentUrl, {
        method: method,
        headers: method === "POST" ? { "Content-Type": "text/plain;charset=utf-8" } : {},
        body: method === "POST" ? body : undefined,
        redirect: "manual",
        signal: controller.signal
      });
    } finally {
      clearTimeout(timer);
    }

    const status = res.status;
    const loc = res.headers.get("location");
    if ([301, 302, 303, 307, 308].includes(status) && loc) {
      const nextUrl = new URL(loc, currentUrl);
      if (nextUrl.protocol !== "https:" && nextUrl.protocol !== "http:") {
        throw new Error("Apps Script redirected to a non-HTTP(S) URL.");
      }
      currentUrl = nextUrl.toString();
      if (status === 307 || status === 308) {
        method = "POST";
        body = bodyStr;
      } else {
        // Para sa mga `GET` hop na ito: walang body o token na kasama!
        method = "GET";
        body = undefined;
      }
      continue;
    }

    const textBody = await res.text();
    return { status: status, text: textBody, finalUrl: currentUrl };
  }
  throw new Error("Too many redirects from the Apps Script Web App URL (more than 6 hops). Make sure `BLOGGER_V2_GAS_URL` is set to your exact `/exec` URL.");
}

module.exports = async function handler(req, res) {
  // Security hygiene headers on our own response: never let browsers/proxies cache workbook data or tokens.
  res.setHeader("Cache-Control", "no-store, max-age=0");

  if (req.method === "OPTIONS") return preflight(res, "POST, OPTIONS");
  if (req.method !== "POST") return json(res, 405, { ok: false, error: "POST only (`/api/blogger-v2`)." });

  // Simple CSRF defense-in-depth (same-origin browser calls pass; cookies are session based):
  const origin = String(req.headers.origin || "");
  const host = String(req.headers.host || "");
  if (origin && host) {
    const allowedOrigins = ["https://" + host, "http://" + host];
    if (allowedOrigins.indexOf(origin) === -1) {
      return json(res, 403, { ok: false, error: "Cross-origin request refused." });
    }
  }

  const auth = await requireAdmin(req, "bloggerv2");
  if (!auth.ok) {
    return json(res, auth.status || 403, { ok: false, error: auth.error || "Admin access required", message: auth.error || "Admin access with Blogger permission is required." });
  }

  let body;
  try {
    body = await readJson(req, 4 * 1024 * 1024); // < Vercel 4.5 MB request hard limit
  } catch (eRead) {
    return json(res, eRead.status || 400, { ok: false, error: String(eRead.message || eRead) });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json(res, 400, { ok: false, error: "Expected a JSON object `{ action, ...params }`." });
  }

  const action = String(body.action || "").trim();
  if (LOCAL_ACTION_NAMES.has(action)) {
    try {
      const localMod = require("./_bv2_local");
      const fn = localMod.LOCAL_ACTIONS[action];
      const data = await fn(body);
      if (data && data.ok !== false && LOCAL_AUDIT_ACTIONS.has(action)) {
        try {
          let detail = "";
          if (action === "emailTemplateSave") detail = "PASSED & FAILED templates → V2 EMAIL TEMPLATE B/C";
          else if (action === "emailProgramSave" && data.program) detail = "program=" + String(data.program.program || "").slice(0, 30);
          else if (action === "emailInstituteSave" && data.institute) detail = "institute=" + String(data.institute.institute || "").slice(0, 30);
          else if (data.summary) detail = "summary=" + JSON.stringify(data.summary).slice(0, 160);
          await logAudit(auth.user, "blogger_v2_" + action, "blogger-v2", (detail || "local V2 sheet write") + " (CC tab → V2 Sheets direct)");
        } catch (_) { /* audit logging must never fail a verified sheet save */ }
      }
      return json(res, 200, data && typeof data === "object" ? data : { ok: false, error: "No response from local action." });
    } catch (eLocal) {
      const isBadInput = eLocal && (eLocal.status === 400 || eLocal.status === 413);
      return json(res, 200, {
        ok: false,
        mode: "done",
        title: "Blogger Auto V2 — Action Failed (" + action + ")",
        error: String(eLocal && eLocal.message ? eLocal.message : eLocal),
        message: isBadInput ? "" : "Check that your connected Google account (`management@actinst.com`) has Editor access to the V2 workbook (`1xaW06...`). Nothing outside the V2 workbook is ever written."
      });
    }
  }
  if (!ALLOWED_ACTIONS.has(action)) {
    return json(res, 400, { ok: false, error: "Action `" + action + "` is not on the `Blogger Auto V2` allowlist. Refresh Control Center or paste the updated `Code.gs` into Apps Script." });
  }

  const gasUrl = String(process.env.BLOGGER_V2_GAS_URL || "").trim();
  const gasToken = String(process.env.BLOGGER_V2_GAS_TOKEN || "").trim();
  if (!gasUrl || !gasToken) {
    return json(res, 200, {
      ok: false,
      missingConfig: true,
      error: "`BLOGGER_V2_GAS_URL` and/or `BLOGGER_V2_GAS_TOKEN` is missing from the Vercel Environment Variables of Control Center.",
      message:
        "Do the 3 browser steps on the Blogger Auto V2 guide (or the START HERE tab of the V2 sheet — sign in as management@actinst.com):\n\n" +
        "1. **Paste `Code.gs` + `appsscript.json`:** Open the V2 workbook (`https://docs.google.com/spreadsheets/d/1xaW06oAS7CbrbIGk-Bkg6EWedyHK3m0l4GSwOUURWVY/edit`) → `Extensions` → `Apps Script` → paste all of `blogger-v2-deliverables/Code.gs` into `Code.gs` (plain-text link: `https://raw.githubusercontent.com/iispookyii/controlcenter/main/blogger-v2-deliverables/Code.gs`), and paste `blogger-v2-deliverables/appsscript.json` into `appsscript.json` (Project Settings → Show appsscript.json), then Save.\n" +
        "2. **Run `setupBridge` once (`▶ Run`):** Approve permissions (`Review permissions` → `Advanced` → `Allow`). It saves the `BV2_API_SECRET` token automatically (the same secret `setupWebToken` creates), fills the V2 `SOURCE` and `PROGRAM` (`GROUPS`) mirrors inside your V2 workbook (external sheets stay strictly read-only), and runs `Health Check`.\n" +
        "3. **Deploy & paste the `/exec` URL into `SETTINGS!F3`:** `Deploy` → `New deployment` → `Web app` → `Execute as` = **Me** (`management@actinst.com`, Blog Admin on `acti-passers.com`) → `Who has access` = **Anyone** → `Deploy`. Copy `https://script.google.com/macros/s/.../exec` and paste it into cell **`SETTINGS!F3`** (yellow box on `SETTINGS`) — or give it to your assistant.\n\n" +
        "Your assistant (or you in Vercel) sets `BLOGGER_V2_GAS_URL` (that `/exec` URL) and `BLOGGER_V2_GAS_TOKEN` (from `SETTINGS!F2`) in Vercel Environment Variables (Production and Preview) and redeploys once. Both values stay strictly on the server — never sent to the browser."
    });
  }

  // Build clean payload — never forward a client-supplied `token` or prototype-pollution keys:
  const payload = { action: action };
  Object.keys(body).forEach(function (k) {
    if (k === "token" || k === "action" || k === "__proto__" || k === "constructor" || k === "prototype") return;
    payload[k] = body[k];
  });
  payload.token = gasToken;

  try {
    const result = await postToGas(gasUrl, payload, 52000); // stay well under vercel.json `maxDuration: 60`
    let data;
    try {
      data = JSON.parse(result.text);
    } catch (_) {
      // Kapag HTML login page ng Google ang bumalik: naka-set ang deployment sa `Only myself` o maling URL!
      const looksHtml = /^\s*</.test(result.text) || /accounts\.google\.com|sign in|Sign in/i.test(result.text.slice(0, 1500));
      return json(res, 200, {
        ok: false,
        engineUnreachable: true,
        looksHtml: looksHtml,
        error: looksHtml
          ? "The Apps Script URL opened a Google Sign-in page instead of running your script!"
          : "The Apps Script Web App did not return valid JSON (HTTP " + result.status + ").",
        message: looksHtml
          ? "Your `/exec` URL redirected to a Google **Sign-in page**! That means the Web App is not set to public access.\n\nIn Apps Script: `Deploy` → `Manage deployments` → `✏️ Edit` → **Deployment type: `Web app`**, **`Execute as` = `Me`**, **`Who has access` = `Anyone`** (NOT `Only myself` and NOT `Anyone with Google account`!) → `Deploy` (New version) → paste the new **`/exec` URL** into Vercel environment variable `BLOGGER_V2_GAS_URL`."
          : ("The Apps Script endpoint returned a non-JSON response (HTTP " + result.status + "). Double-check `BLOGGER_V2_GAS_URL` (it must be your exact `/exec` Web App URL — not `/dev` and not a Google Sheet URL) and make sure the new `Code.gs` is saved and deployed as a new version. Response preview: `" + result.text.slice(0, 260).replace(/`/g, "'") + "`")
      });
    }

    if (AUDITED_ACTIONS.has(action) && !payload.cursor) {
      let scopeBits = [];
      ["program", "batch", "group", "mode", "source", "kind"].forEach(function (k) {
        if (payload[k] !== undefined && payload[k] !== "") scopeBits.push(k + "=" + String(payload[k]).slice(0, 40));
      });
      await logAudit(auth.user, "blogger_v2_" + action, "blogger-v2", scopeBits.join(" ").slice(0, 180) + " (CC tab → Apps Script GS engine)");
    }

    return json(res, 200, data);
  } catch (eFetch) {
    const isTimeout = eFetch && (eFetch.name === "AbortError" || /aborted|timeout/i.test(String(eFetch.message || eFetch)));
    return json(res, 200, {
      ok: false,
      timedOut: !!isTimeout,
      error: isTimeout
        ? "This chunk took longer than 52 seconds without Apps Script responding (it may still finish safely in the background — refresh Preview or check the V2 `RUN LOG` tab to verify)."
        : "The Control Center server could not reach your Apps Script Web App URL (`fetch` network error: " + String(eFetch && eFetch.message || eFetch) + ").",
      message: isTimeout
        ? "The bridge stopped early before Vercel's 60s limit. Check your V2 `RUN LOG` tab to see which batches finished in Apps Script. You can click Preview or Apply again — the engine protects against duplicate page creation and duplicate emails (`BV2_BLOG_IDX_CREATE` check and `EMAIL LOG` `SENT` guard)!"
        : "Check your Vercel Environment Variables (`BLOGGER_V2_GAS_URL` = correct Web App `/exec` URL, deployed as a Web App) and try again."
    });
  }
};
