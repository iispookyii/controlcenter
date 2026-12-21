/* ==========================================================================
   CONTROL CENTER — Blogger Auto V2

   A small page, on purpose. The spreadsheet work (intake, results, posters,
   mail) lives in the Apps Script; this page is the face that asks the script
   to do one thing and shows what it answered.

   Nothing here writes to Sheets, so the script stays the only writer and there
   is no second copy of the rules to drift.
   ========================================================================== */
(function () {
  "use strict";

  var state = { status: null, loading: false, answer: null, message: "" };

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  /* The API client is handed in by the dashboard, the same way the other
     prototype modules receive it; window.api stays as a fallback. */
  var injected = null;

  function client() {
    return injected || window.api || null;
  }

  /* The script's own answer, printed as text so a nested object can be read
     without guessing. */
  function pretty(value) {
    try { return JSON.stringify(value, null, 2); } catch (_) { return String(value); }
  }

  function steps() {
    var rows = [
      ["INTAKE", "one row per student: COURSE, SCHOOL, School Address, 2X2, CONSENT, PROGRAM, BATCH"],
      ["SCHOOLS / COURSES", "the reference tabs: the school's own address, and one official spelling per course"],
      ["RUN LOG", "what the script did, when, and for how many rows"]
    ];
    return '<div class="card"><div class="card-header"><h3>Where the work happens</h3></div><div class="card-body">' +
      '<p style="margin:0 0 10px;font-size:0.82rem;color:var(--ink-dim);">The Apps Script owns the workbook: it is the only thing that writes to the sheet. This page asks it to do one action at a time, and shows the answer.</p>' +
      '<table><thead><tr><th>Tab</th><th>What it holds</th></tr></thead><tbody>' +
      rows.map(function (row) {
        return "<tr><td><strong>" + esc(row[0]) + "</strong></td><td>" + esc(row[1]) + "</td></tr>";
      }).join("") +
      "</tbody></table></div></div>";
  }

  function connectionCard() {
    var status = state.status;
    if (!status) {
      return '<div class="card"><div class="card-header"><h3>Connection</h3></div><div class="card-body">' +
        '<p style="margin:0;font-size:0.85rem;color:var(--ink-dim);">Reading what this deployment can reach…</p></div></div>';
    }
    var wired = Boolean(status.configured);
    var badge = wired
      ? '<span class="badge badge-bg" style="text-transform:none;">Apps Script wired</span>'
      : '<span class="badge badge-warning" style="text-transform:none;">No Apps Script yet</span>';
    return '<div class="card"><div class="card-header"><h3>Connection</h3></div><div class="card-body">' +
      '<div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:10px;">' + badge +
      (wired ? '<span style="font-size:0.78rem;color:var(--ink-dim);">' + esc(status.endpoint || "—") + "</span>" : "") +
      (wired ? '<span style="font-size:0.78rem;color:var(--ink-dim);">token ' + (status.tokenSet ? "set" : "not set") + "</span>" : "") +
      '<button class="btn-sm teal" data-v2-action="status"' + (state.loading ? " disabled" : "") + ">Test connection</button>" +
      "</div>" +
      '<p style="margin:0;font-size:0.82rem;color:var(--ink-dim);">' + esc(status.note || "") + "</p>" +
      (state.message ? '<div style="margin-top:10px;font-size:0.82rem;">' + esc(state.message) + "</div>" : "") +
      "</div></div>";
  }

  function actionCard(action) {
    var wired = Boolean(state.status && state.status.configured);
    /* Only "status" needs nothing but a token, so it is the one button that can
       be pressed before the forms exist. The rest arrive with their payload. */
    var runnable = action.key === "status" && wired;
    var why = !wired
      ? "Waiting for the Apps Script URL and token in this deployment."
      : (action.key === "status" ? "Asks the script how it is and when it last ran." : "Its form arrives with the first run against the real sheet.");
    return '<div class="card" data-v2-card="' + esc(action.key) + '"><div class="card-header"><h3>' + esc(action.label) + "</h3></div>" +
      '<div class="card-body"><p style="margin:0 0 8px;font-size:0.82rem;color:var(--ink-dim);">' + esc(action.about) + "</p>" +
      '<code style="display:block;font-size:0.72rem;color:#475569;margin-bottom:10px;">' + esc(action.key) + "</code>" +
      '<button class="btn-sm' + (runnable ? " teal" : "") + '" data-v2-action="' + esc(action.key) + '"' + (runnable ? "" : " disabled") + ">" +
      (runnable ? "Run" : "Not yet") + "</button>" +
      '<p style="margin:8px 0 0;font-size:0.75rem;color:var(--ink-dim);">' + esc(why) + "</p>" +
      "</div></div>";
  }

  function answerCard() {
    if (!state.answer) return "";
    var answer = state.answer;
    var ok = answer.ok !== false;
    return '<div class="card"><div class="card-header"><h3>' + (ok ? "Answer" : "The script refused") + '</h3></div><div class="card-body">' +
      '<p style="margin:0 0 8px;font-size:0.82rem;">' + esc(answer.error || (ok ? "The script answered." : "No reason given.")) + "</p>" +
      '<pre style="margin:0;max-height:320px;overflow:auto;background:#0f172a;color:#e2e8f0;border-radius:8px;padding:12px;font-size:0.72rem;line-height:1.5;">' +
      esc(pretty(answer.result || answer)) + "</pre></div></div>";
  }

  function render(el) {
    var status = state.status;
    var actions = (status && status.actions) || [];
    el.innerHTML =
      '<div class="module-header"><div><h2>Blogger Auto V2</h2>' +
      '<div class="sub">The sheet is the workbench; the Apps Script is the engine; this page is the face. One writer, one place for the rules.</div></div>' +
      '<div class="card-actions"><button class="btn-sm" data-v2-action="refresh">Reload</button></div></div>' +
      connectionCard() +
      '<div class="card"><div class="card-header"><h3>Actions</h3></div><div class="card-body">' +
      '<p style="margin:0;font-size:0.82rem;color:var(--ink-dim);">' +
      (actions.length
        ? "These are the only actions this page may ask for. A misspelled action is refused before it reaches the script."
        : "The action list appears once this deployment can read /api/blogger-v2.") +
      "</p></div></div>" +
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px;margin:12px 0;">' +
      actions.map(actionCard).join("") +
      "</div>" +
      steps() +
      answerCard();
  }

  function bind(el) {
    el.querySelectorAll("[data-v2-action]").forEach(function (button) {
      button.addEventListener("click", function () {
        var action = button.getAttribute("data-v2-action");
        if (action === "refresh") return load(el, true);
        return run(el, action);
      });
    });
  }

  async function load(el, force) {
    var api = client();
    if (!api || typeof api.bloggerV2Status !== "function") {
      state.status = {
        configured: false,
        actions: [],
        note: "This page cannot read the API client, so it cannot ask the script anything."
      };
      render(el); bind(el);
      return;
    }
    state.loading = true;
    render(el); bind(el);
    try {
      state.status = await api.bloggerV2Status();
      state.message = "";
    } catch (error) {
      state.status = {
        configured: false,
        actions: [],
        note: "The status could not be read: " + String((error && error.message) || error)
      };
    } finally {
      state.loading = false;
    }
    if (force) state.answer = null;
    render(el); bind(el);
  }

  async function run(el, action) {
    var api = client();
    if (!api || typeof api.bloggerV2Run !== "function") return;
    state.loading = true;
    state.message = "Asking the script…";
    render(el); bind(el);
    try {
      state.answer = await api.bloggerV2Run(action, {}, action === "intake.preview");
      state.message = "";
    } catch (error) {
      state.answer = { ok: false, error: String((error && error.message) || error) };
      state.message = state.answer.error;
    } finally {
      state.loading = false;
    }
    render(el); bind(el);
  }

  window.ACTIBloggerV2 = {
    mount: function (el, api) {
      if (!el) return;
      injected = api || null;
      state = { status: null, loading: false, answer: null, message: "" };
      render(el); bind(el);
      return load(el, true);
    },
    unmount: function () {
      state = { status: null, loading: false, answer: null, message: "" };
    },
    render: function (el) { render(el); bind(el); }
  };
})();
