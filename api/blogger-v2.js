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
        throw new Error("Nag-redirect ang Apps Script papunta sa hindi HTTP(S) na URL.");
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
  throw new Error("Sobrang dami ng redirects mula sa Apps Script Web App URL (lampas sa 6 hops). Siguraduhing `/exec` URL ang nakalagay sa `BLOGGER_V2_GAS_URL`.");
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
    return json(res, auth.status || 403, { ok: false, error: auth.error || "Admin access required", message: auth.error || "Kailangan ng admin access sa Blogger module." });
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
  if (!ALLOWED_ACTIONS.has(action)) {
    return json(res, 400, { ok: false, error: "Action na `" + action + "` ay hindi kasama sa `Blogger Auto V2` allowlist. I-refresh ang Control Center o i-paste ang updated na `Code.gs`." });
  }

  const gasUrl = String(process.env.BLOGGER_V2_GAS_URL || "").trim();
  const gasToken = String(process.env.BLOGGER_V2_GAS_TOKEN || "").trim();
  if (!gasUrl || !gasToken) {
    return json(res, 200, {
      ok: false,
      missingConfig: true,
      error: "Kulang pa ang `BLOGGER_V2_GAS_URL` at/o `BLOGGER_V2_GAS_TOKEN` sa Vercel Environment Variables ng Control Center.",
      message:
        "Para i-konekta ang Control Center sa **ACTI BLOGGER AUTO V2** Apps Script engine:\n\n" +
        "1. **Ilagay ang `Code.gs` sa V2 Google Sheet:** Buksan mo ang [ACTI BLOGGER V2 sheet](https://docs.google.com/spreadsheets/d/1xaW06oAS7CbrbIGk-Bkg6EWedyHK3m0l4GSwOUURWVY/edit) → `Extensions` → `Apps Script` → palitan ang laman ng `Code.gs` ng nilalaman ng bagong `Code.gs` mula sa repo (`apps_script_v2/Code.gs` o `blogger-v2-deliverables/Code.gs`). Sa Project Settings ng Apps Script, i-tick ang `Show appsscript.json manifest file` at palitan din iyon ng laman ng `appsscript.json` mula sa `blogger-v2-deliverables/appsscript.json` (o `apps_script_v2/appsscript.json`).\n" +
        "2. **Gumawa ng token:** Sa dropdown sa itaas ng Apps Script editor, piliin ang **`setupWebToken`** tapos pindutin ang **`▶ Run`** (i-authorize ang mga permissions — ito ang account na dapat Blog Admin sa `acti-passers.com`). Kopyahin ang secret token na lalabas.\n" +
        "3. **Deploy bilang Web App:** `Deploy` → `New deployment` → type **`Web app`** → `Execute as` = **Me** → `Who has access` = **Anyone** → i-copy ang `/exec` URL (`https://script.google.com/macros/s/.../exec`).\n" +
        "4. **Sa Vercel Project Settings → Environment Variables (Production at Preview):** magdagdag ng `BLOGGER_V2_GAS_URL` (`/exec` URL) at `BLOGGER_V2_GAS_TOKEN` (yung token mula sa `setupWebToken`), tapos **Redeploy** ang Vercel.\n\n" +
        "✓ Laging mananatili ang mga ito sa server lang — hindi ipinakikita o ipinapasa sa browser ang secret token."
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
          ? "Ang Apps Script URL ay nagpapakita ng Google sign-in / login page sa halip na magtrabaho!"
          : "Hindi valid JSON ang nakuha mula sa Apps Script Web App (HTTP " + result.status + ").",
        message: looksHtml
          ? "Nag-redirect papunta sa Google **Sign-in page** ang `/exec` URL! Ibig sabihin nito ay hindi siya naka-set sa public Web App access.\n\nSa Apps Script editor: `Deploy` → `Manage deployments` → `✏️ Edit` → **Deployment type: `Web app`**, **`Execute as` = `Me`**, **`Who has access` = `Anyone`** (HINDI `Only myself` o `Anyone with Google account`!) → `Deploy` (New version) → kopyahin ang bagong **`/exec` URL** sa Vercel Env `BLOGGER_V2_GAS_URL`."
          : ("Ang Apps Script endpoint ay bumalik ng non-JSON response (HTTP " + result.status + "). I-double check ang `BLOGGER_V2_GAS_URL` (dapat eksaktong `/exec` URL, hindi `/dev` at hindi Google Sheet URL) at tiyaking na-save at naka-deploy ang bagong `Code.gs`. Preview ng response: `" + result.text.slice(0, 260).replace(/`/g, "'") + "`")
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
        ? "Ang chunk na ito ay lumampas sa 52 segundo nang hindi nakapag-respond ang Apps Script (posible nang natapos niya sa background — baka kailangan mo lang mag-Refresh/Preview o buksan ang V2 `RUN LOG`)."
        : "Hindi na-reach ng Control Center server ang Apps Script Web App URL (`fetch` network error: " + String(eFetch && eFetch.message || eFetch) + ").",
      message: isTimeout
        ? "Mabilis akong humihinto bago ma-timeout ng Vercel (60s limit). Siguraduhing bukas ang `ACTI BLOGGER V2` `RUN LOG` tab para makita mo kung natapos ba ang huling batch sa Apps Script. Puwede mong i-click ulit ang Preview o Apply — naka-protecto ang mga scripts laban sa duplicate creation/duplicate emails (`BV2_BLOG_IDX_CREATE` check at `EMAIL LOG` `SENT` guard)!"
        : "I-check ang Vercel Environment Variables (`BLOGGER_V2_GAS_URL` = tamang Web App `/exec` URL at naka-Deploy as Web App) tapos subukan ulit."
    });
  }
};
