/* ==========================================================================
   CONTROL CENTER / ACTI Applications — honeypot + time-trap helpers
   (Leading underscore: this file is a module, not a route.)

   Owner decision D4 (2026-12-17): EVERY student-facing form carries a
   honeypot — exam application, membership application, profile completion,
   and anything added later.

   The pattern (server-side check + two hidden inputs in the form HTML):

   1. Honeypot field  name="__website"
        <input type="text" name="__website" tabindex="-1" autocomplete="off"
               aria-hidden="true"
               style="position:absolute;left:-9999px;top:-9999px">
      Humans never see or focus it (off-screen, not tabbable), so it stays
      empty. Bots that fill every input trip it.

   2. Time trap field  name="__ts"
        <input type="hidden" name="__ts" value="">
      JavaScript stamps it with Date.now() when the page loads (see
      FORM_TS_SCRIPT below). A submit sooner than minMs afterwards is
      machine-speed. A missing or non-numeric stamp is rejected when the
      caller sets requireTs (portal forms need JS anyway).

   On a trip the route must: logAudit(...) it, then answer with ONE generic
   400 ("Submission rejected") — never say which check fired, and never a
   fake success (spec §16.3). Pure module: no dependencies, no I/O; the
   calling route owns the audit + response so this stays testable.
   ========================================================================== */

const HONEYPOT_FIELD = "__website";
const TS_FIELD = "__ts";
const DEFAULT_MIN_MS = 3000;

/* Script snippet every portal form page includes once (after the inputs):
   stamps the time-trap the moment the form is on screen. */
const FORM_TS_SCRIPT =
  `document.addEventListener("DOMContentLoaded",function(){` +
  `var t=document.querySelector('input[name="${TS_FIELD}"]');` +
  `if(t&&!t.value)t.value=String(Date.now());});`;

/* Returns "" when the submission is acceptable, otherwise a machine-readable
   reason for the audit log. The client only ever sees the generic 400. */
function checkForm(body, opts = {}) {
  const minMs = Number(opts.minMs === undefined ? DEFAULT_MIN_MS : opts.minMs);
  if (!body || typeof body !== "object") return "bad_request";

  const trap = body[HONEYPOT_FIELD];
  if (trap !== undefined && trap !== null && String(trap).trim() !== "") {
    return "honeypot";
  }

  const ts = Number(body[TS_FIELD]);
  const hasTs = Number.isFinite(ts) && ts > 0;
  if (hasTs) {
    // Negative elapsed (future stamp) is also < minMs, so forgery trips too.
    if (Date.now() - ts < minMs) return "too_fast";
  } else if (opts.requireTs) {
    return "missing_ts";
  }
  return "";
}

/* The two hidden inputs as an HTML string (forms embed it as-is). */
function honeypotInputs() {
  return (
    `<input type="text" name="${HONEYPOT_FIELD}" tabindex="-1" autocomplete="off" aria-hidden="true" ` +
    `style="position:absolute;left:-9999px;top:-9999px" placeholder="Leave this field empty">` +
    `<input type="hidden" name="${TS_FIELD}" value="">`
  );
}

module.exports = {
  HONEYPOT_FIELD,
  TS_FIELD,
  DEFAULT_MIN_MS,
  FORM_TS_SCRIPT,
  checkForm,
  honeypotInputs
};
