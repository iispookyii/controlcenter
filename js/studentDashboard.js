/* ==========================================================================
   CONTROL CENTER — Student portal (Exam & Membership applications)

   The page a student opens: sign in with the e-mail on the application and the
   claim code from the office, then see their own record, ask for a name
   correction, and download the PDF of their application.

   It talks to the same three endpoints the prototype already has:
     POST /api/applications/session      e-mail + code -> token
     GET  /api/applications/me           own records (Bearer token)
     PATCH /api/applications/:id         nameCorrection, or the student's own
                                         details + the consent they ticked

   Nothing here can move a status, change a result, or read another student's
   record: the server refuses all of that (403 / 404), and this page has no
   control that would ask for it.
   ========================================================================== */

(function (root) {
  "use strict";

  const STORE_KEY = "acti.student.session";
  const STATUS = {
    invite_ready: "Invite ready",
    submitted: "Submitted",
    needs_correction: "Needs correction",
    reopened: "Reopened",
    approved: "Approved",
    rejected: "Rejected"
  };

  /* Sample mode (?sample=1) shows the layout with fictional records so the page
     can be reviewed while the records API is switched off. Nothing in it can be
     sent anywhere: the forms and the download are not drawn. */
  const SAMPLE = {
    token: "sample",
    email: "sample.student@example.invalid",
    expiresAt: null,
    applications: [
      {
        id: "app_sample_exam", type: "exam", email: "sample.student@example.invalid",
        program: "NCB", batch: "NCB BATCH 99", firstName: "SAMPLE", middleName: "B", lastName: "STUDENT",
        status: "needs_correction", examDate: "2027-02-15", createdAt: "2026-12-19T09:30:00.000Z",
        history: [
          { at: "2026-12-19T09:30:00.000Z", from: "", to: "submitted", note: "saved by the office" },
          { at: "2026-12-20T09:00:00.000Z", from: "submitted", to: "needs_correction", note: "middle name needs to be spelled out" }
        ]
      },
      {
        id: "app_sample_membership", type: "membership", email: "sample.student@example.invalid",
        program: "CFMA", batch: "CFMA BATCH 42", firstName: "SAMPLE", middleName: "B", lastName: "STUDENT",
        status: "invite_ready", result: "PASSED", certificateNumber: "CFMA-SAMPLE-001",
        nameCorrection: { firstName: "SAMPLE", middleName: "BEE", lastName: "STUDENT", status: "pending" },
        history: [{ at: "2026-12-18T08:15:00.000Z", from: "", to: "invite_ready", note: "invite prepared" }]
      }
    ]
  };

  function isSample(value) {
    return value === true || value === "1" || value === "yes";
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  /* /student.html#token=… : the only place the token is allowed to appear */
  function tokenFromHash(hash) {
    const raw = String(hash || "").replace(/^#/, "");
    if (!raw) return "";
    try {
      const value = new URLSearchParams(raw).get("token") || "";
      return /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value) ? value : "";
    } catch (_) { return ""; }
  }

  function statusLabel(value) {
    const key = String(value || "").toLowerCase();
    return STATUS[key] || (key ? key.replace(/_/g, " ") : "—");
  }

  function statusClass(value) {
    const s = String(value || "").toLowerCase();
    if (s === "approved") return "success";
    if (s === "rejected" || s === "needs_correction") return "warning";
    return "pending";
  }

  function monthNames() {
    return ["January", "February", "March", "April", "May", "June",
      "July", "August", "September", "October", "November", "December"];
  }

  function formatDate(value) {
    const text = String(value || "").trim();
    const match = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return text;
    const month = monthNames()[Number(match[2]) - 1];
    if (!month) return text;
    return `${Number(match[3])} ${month} ${match[1]}`;
  }

  function formatMoment(value) {
    const text = String(value || "").trim();
    if (!text) return "—";
    return text.replace("T", " ").slice(0, 16);
  }

  function fullName(record) {
    return [record && record.firstName, record && record.middleName, record && record.lastName]
      .filter(Boolean).join(" ") || "—";
  }

  /* ---------- the session, kept in sessionStorage so closing the tab ends it ---------- */
  let memory = null;

  function readSession() {
    if (memory && memory.token && (!memory.expiresAt || Date.parse(memory.expiresAt) > Date.now())) return memory;
    memory = null;
    try {
      const raw = typeof sessionStorage === "undefined" ? null : sessionStorage.getItem(STORE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && parsed.token && (!parsed.expiresAt || Date.parse(parsed.expiresAt) > Date.now())) {
        memory = parsed;
        return parsed;
      }
    } catch (_) {}
    return null;
  }

  function writeSession(value) {
    memory = value || null;
    try {
      if (typeof sessionStorage === "undefined") return;
      if (value) sessionStorage.setItem(STORE_KEY, JSON.stringify(value));
      else sessionStorage.removeItem(STORE_KEY);
    } catch (_) {}
  }

  /* ---------- the API, with the message the server gave ---------- */
  async function request(path, options) {
    const opts = options || {};
    const headers = { "Content-Type": "application/json", ...(opts.headers || {}) };
    const response = await fetch(path, { ...opts, headers });
    let body = null;
    try { body = await response.json(); } catch (_) { body = null; }
    if (!response.ok) {
      const detail = body && body.detail ? ` — ${body.detail}` : "";
      const failure = new Error(((body && body.error) || "Request failed") + detail);
      failure.status = response.status;
      throw failure;
    }
    return body || {};
  }

  function failureText(error) {
    const status = error && error.status;
    const message = String((error && error.message) || error || "Something went wrong.");
    if (status === 501) return "This prototype is switched off in this deployment. Nothing was saved or read.";
    if (status === 503) return message;
    if (status === 429) return message;
    if (error && error.name === "TypeError") return "The server could not be reached. Check the connection and try again.";
    return message;
  }

  /* ---------- markup ---------- */
  /* The reasons Google can send a student back with. Each one says what to do
     next, in the student's words, and none of them is a dead end. */
  const AUTH_ERRORS = {
    no_record: "That Google account has no Exam or Membership application yet. Ask the office to save your application first — then sign in again.",
    unverified: "Google could not confirm that this address is yours. Please try again with the Google account you use for the office.",
    denied: "Sign-in was cancelled before it finished. You can try again any time.",
    failed: "The sign-in did not finish. Please try again.",
    not_configured: "Sign-in with Google is not available in this deployment yet. Use the claim code from the office.",
    unavailable: "The application records could not be read just now. Please try again in a moment."
  };

  function signInPanel(message, options) {
    const opts = options || {};
    const google = opts.google !== false;
    const code = opts.claimCode !== false;
    return `<section class="appx-panel student-auth">
      <div class="appx-panel-head"><div><h2>Sign in</h2><p>${google
        ? "Use the Google account whose e-mail is on your application. There is no password to remember."
        : "Use the e-mail on your application and the claim code the office gave you. There is no password."}</p></div><span class="appx-pill">STUDENT</span></div>
      ${message ? `<div class="student-alert warning">${escapeHtml(message)}</div>` : ""}
      ${google ? `<div class="student-google">
        <a class="appx-btn primary student-google-btn" href="/api/google/student?next=/student.html">Sign in with Google</a>
        <p class="student-hint">Only an account that already has an Exam or Membership application can sign in. If yours is not there yet, ask the office to save it first.</p>
      </div>` : ""}
      ${code ? `<form class="student-form student-code-form" data-form="signin" autocomplete="on">
        <label>E-mail on your application<input type="email" name="email" placeholder="you@example.invalid" autocomplete="username" required></label>
        <label>Claim code<input name="code" placeholder="ABCD-EFGH" autocomplete="one-time-code" required></label>
        <button class="appx-btn ${google ? "secondary" : "primary"}" type="submit">Sign in with the claim code</button>
      </form>
      <p class="student-hint">${google
        ? "No Google account, or the office gave you a claim code? Use it here; the code comes with your saved application."
        : "The code comes from the ACTI office with your saved application. If it is lost, ask the office for a new one."}</p>` : ""}
    </section>`;
  }

  /* The ten fields a student fills in themselves. The server keeps this list
     (STUDENT_EDITABLE) and refuses anything else, so the page never asks for a
     field the office has locked. */
  const DETAIL_FIELDS = [
    { name: "homeAddress", label: "Home address", wide: true, placeholder: "House, street, barangay, city" },
    { name: "dateOfBirth", label: "Date of birth", type: "date" },
    { name: "gender", label: "Sex", select: ["Female", "Male"] },
    { name: "civilStatus", label: "Civil status", select: ["Single", "Married", "Widowed", "Separated"] },
    { name: "contact", label: "Mobile number", placeholder: "09XX XXX XXXX" },
    { name: "school", label: "School or university" },
    { name: "schoolAddress", label: "Address of the school" },
    { name: "course", label: "Course taken" },
    { name: "yearGraduated", label: "Year graduated", placeholder: "e.g. 2019" },
    { name: "shippingAddress", label: "Where to send the ID and certificate", wide: true, placeholder: "Complete delivery address" }
  ];

  const DETAIL_NAMES = DETAIL_FIELDS.map(field => field.name);

  /* The documents the student sends with the details. An exam application takes
     a signature and a 2x2 photo; a membership one takes the proof of payment for
     the PHP 350 that covers the certificate/ID and the courier. */
  const DOCUMENTS = {
    exam: [
      { kind: "signature", label: "Your signature (photo or scan)", hint: "PDF, JPG or PNG, up to 1 MB" },
      { kind: "photo", label: "Your 2x2 photo", hint: "JPG or PNG, up to 1 MB" }
    ],
    membership: [
      { kind: "payment", label: "Proof of payment — ₱350 for the certificate/ID and the courier", hint: "PDF, JPG or PNG, up to 1 MB" }
    ]
  };
  const MAX_FILE_BYTES = 1024 * 1024;

  function documentSpecs(record) {
    return DOCUMENTS[record && record.type === "membership" ? "membership" : "exam"] || [];
  }

  function documentState(record) {
    const files = (record && record.files) || {};
    const specs = documentSpecs(record);
    if (!specs.length) return "";
    return `<div class="student-docs-state">${specs
      .map(spec => `<span class="student-doc ${files[spec.kind] ? "sent" : "missing"}">${escapeHtml(spec.label.split(" —")[0])}: <b>${files[spec.kind] ? `sent ${escapeHtml(formatMoment(files[spec.kind].uploadedAt))}` : "not sent yet"}</b></span>`)
      .join("")}</div>`;
  }

  /* A browser File becomes base64: that is what the API takes, because the body
     of a serverless function is JSON. */
  function readFileBase64(file) {
    return new Promise((resolve, reject) => {
      if (typeof FileReader === "undefined" || !file) {
        reject(new Error("That file could not be read in this browser."));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || "").replace(/^data:[^;]+;base64,/, ""));
      reader.onerror = () => reject(new Error("That file could not be read."));
      reader.readAsDataURL(file);
    });
  }

  function fieldInput(field, record) {
    const value = record && record[field.name] != null ? String(record[field.name]) : "";
    if (field.select) {
      const options = [`<option value="">Choose…</option>`].concat(
        field.select.map(option => `<option value="${escapeHtml(option)}"${value.toLowerCase() === option.toLowerCase() ? " selected" : ""}>${escapeHtml(option)}</option>`)
      );
      return `<select name="${field.name}" required>${options.join("")}</select>`;
    }
    if (field.type === "date") {
      return `<input type="date" name="${field.name}" value="${escapeHtml(value.slice(0, 10))}" required>`;
    }
    return `<input type="text" name="${field.name}" value="${escapeHtml(value)}"${field.placeholder ? ` placeholder="${escapeHtml(field.placeholder)}"` : ""} maxlength="300" required>`;
  }

  /* Where the member pays: the institute that awards the designation, never a
     generic ACTI account. Shown only when the record carries that institute's
     account; a program with no bank row shows nothing rather than a guess. */
  function paymentPanel(record) {
    if (!record || record.type !== "membership") return "";
    const awarding = record.awarding || {};
    const bank = awarding.bank || {};
    if (!bank.accountNumber && !bank.accountName) return "";
    const fee = Number(awarding.fee) || 0;
    return `<div class="student-payment">
      <h3>Where to pay${fee ? ` the ₱${fee}` : ""}</h3>
      <p>The ₱${fee || ""}${fee ? " " : ""}covers the certificate, the membership ID and the courier. Pay the institute that awards your designation, then upload the receipt below.</p>
      <dl>
        <div><dt>Pay to</dt><dd>${escapeHtml(bank.accountName || awarding.instituteName || "")}</dd></div>
        <div><dt>Bank</dt><dd>${escapeHtml(bank.bankName || "")}</dd></div>
        <div><dt>Account no.</dt><dd><b>${escapeHtml(bank.accountNumber || "")}</b></dd></div>
      </dl>
    </div>`;
  }

  /* The form that turns "invite ready" or a reopened record into "submitted".
     The consent sentence comes from the server, so the words the student ticks
     are exactly the words that are stored on the record. */
  function detailsForm(record, options) {
    const opts = options || {};
    const consentText = opts.consentText || "";
    const status = String(record.status || "");
    if (["approved", "rejected"].includes(status)) {
      return `<div class="student-alert info">This application is closed, so its details can no longer be changed here. Please contact the office.</div>`;
    }
    /* A membership form opens only when the office has released the result. The
       page says the same thing the API enforces, so nobody fills a form that
       cannot be sent. */
    if (record.type === "membership" && (record.resultSource && record.resultSource.source) !== "phase2") {
      return `<div class="student-alert info">Your exam result has not been released yet, so this form is still closed. A passing grade on its own does not open it — once the office sends the result letter, the form appears here.</div>`;
    }
    if (status === "needs_correction") {
      return `<div class="student-alert warning">The office asked for a correction on this application. The form opens again once they reopen it.</div>`;
    }
    const submitted = record.consent && record.consent.at;
    return `${submitted ? `<div class="student-alert success">Your details were submitted on ${escapeHtml(formatMoment(record.consent.at))}. You can send them again if something changed.</div>` : ""}
      <form class="student-form student-details" data-form="submission" data-id="${escapeHtml(record.id)}">
        ${DETAIL_FIELDS.map(field => `<label${field.wide ? ' class="student-wide"' : ""}>${escapeHtml(field.label)}${fieldInput(field, record)}</label>`).join("")}
        ${paymentPanel(record)}
        ${documentSpecs(record).map(spec => `<label class="student-wide student-file"><span class="student-file-head">${escapeHtml(spec.label)}</span><span class="student-file-control"><input class="student-file-input" type="file" name="file-${spec.kind}" accept="application/pdf,image/jpeg,image/png" data-file-name="${escapeHtml(spec.kind)}"><span class="student-file-btn" aria-hidden="true">Upload</span><span class="student-file-name" data-file-label="${escapeHtml(spec.kind)}">No file chosen</span></span><small>${escapeHtml(spec.hint)}</small></label>`).join("")}
        ${documentState(record)}
        <label class="student-wide student-consent"><input type="checkbox" name="consent" required> <span class="student-consent-text">${escapeHtml(consentText)}</span></label>
        <button class="appx-btn primary" type="submit">Submit my details</button>
      </form>
      <p class="student-hint">Your e-mail, program, batch, exam date, result and certificate number are set by the office and cannot be changed here. A name is corrected through the name correction form below.</p>`;
  }

  /* What the office already has, so a student can see it without the form. */
  function detailsSummary(record) {
    const rows = DETAIL_FIELDS
      .map(field => ({ label: field.label, value: field.type === "date" ? formatDate(record[field.name]) : record[field.name] }))
      .filter(row => row.value);
    if (!rows.length) return "";
    return `<h3 class="student-subhead">Details the office has</h3>
      <div class="student-facts student-detail-facts">${rows.map(row => `<div><span>${escapeHtml(row.label)}</span><b>${escapeHtml(row.value)}</b></div>`).join("")}</div>`;
  }

  function correctionForm(record) {
    const pending = record.nameCorrection && record.nameCorrection.status === "pending";
    if (pending) {
      return `<div class="student-alert info">A name correction is waiting for the office: <b>${escapeHtml([record.nameCorrection.firstName, record.nameCorrection.middleName, record.nameCorrection.lastName].filter(Boolean).join(" "))}</b></div>`;
    }
    if (["approved", "rejected"].includes(String(record.status || ""))) {
      return `<div class="student-alert info">This application is closed, so a name correction can no longer be asked here. Please contact the office.</div>`;
    }
    return `<form class="student-form student-correction" data-form="correction" data-id="${escapeHtml(record.id)}">
      <label>First name<input name="firstName" value="${escapeHtml(record.firstName || "")}" required></label>
      <label>Middle name<input name="middleName" value="${escapeHtml(record.middleName || "")}"></label>
      <label>Last name<input name="lastName" value="${escapeHtml(record.lastName || "")}" required></label>
      <label class="student-wide">Why is the name wrong?<input name="reason" placeholder="e.g. the middle name is spelled out, not initial" maxlength="300"></label>
      <button class="appx-btn secondary" type="submit">Send correction request</button>
    </form>`;
  }

  function historyList(record) {
    const history = Array.isArray(record.history) ? record.history.slice(-5).reverse() : [];
    if (!history.length) return `<p class="student-hint">No change yet. The office has your application.</p>`;
    return `<ul class="student-history">${history.map(entry => `<li>
      <b>${escapeHtml(statusLabel(entry.to))}</b>
      <span>${escapeHtml(formatMoment(entry.at))}</span>
      ${entry.note ? `<em>${escapeHtml(entry.note)}</em>` : ""}
    </li>`).join("")}</ul>`;
  }

  function recordCard(record, options) {
    const sample = !!(options && options.sample);
    const membership = record.type === "membership";
    const locked = membership ? record.result || "PASSED" : formatDate(record.examDate) || "—";
    return `<section class="appx-panel student-card" data-record="${escapeHtml(record.id)}">
      <div class="appx-panel-head">
        <div>
          <h2>${membership ? "Membership" : "Exam"} application</h2>
          <p>${escapeHtml(record.program || "—")} · ${escapeHtml(record.batch || "—")}</p>
        </div>
        <span class="appx-status ${statusClass(record.status)}">${escapeHtml(statusLabel(record.status))}</span>
      </div>
      <div class="student-facts">
        <div><span>Applicant name</span><b>${escapeHtml(fullName(record))}</b></div>
        <div><span>${membership ? "Verified result" : "Exam date"}</span><b>${escapeHtml(locked)} <em class="student-lock">LOCKED</em></b></div>
        <div><span>Submitted</span><b>${escapeHtml(formatMoment(record.createdAt || record.updatedAt))}</b></div>
        ${record.certificateNumber ? `<div><span>Certificate number</span><b>${escapeHtml(record.certificateNumber)}</b></div>` : ""}
        ${record.membershipNumber ? `<div><span>Membership no.</span><b>${escapeHtml(record.membershipNumber)}</b></div>` : ""}
        ${record.awarding ? `<div class="student-award"><span>Awarded by</span><b>${record.awarding.seal ? `<img class="appx-institute-seal" src="/${escapeHtml(record.awarding.seal)}" alt="" width="18" height="18" loading="lazy">` : ""}${escapeHtml(record.awarding.instituteName || record.awarding.institute || "")}</b></div>` : ""}
      </div>
      ${sample
        ? `<div class="student-alert info">Sample layout — this is not your record and the buttons are turned off here.</div>`
        : `<div class="student-actions">
        <button class="appx-btn secondary" data-action="download-pdf" data-id="${escapeHtml(record.id)}">Download my application (PDF)</button>
      </div>`}
      ${sample
        ? `<h3 class="student-subhead">Your details</h3>
      <div class="student-alert info">Your details form appears here: the ten fields the office still needs, and the consent sentence you tick before sending them.</div>`
        : `<h3 class="student-subhead">Your details</h3>${detailsSummary(record)}${detailsForm(record, { consentText: options && options.consentText })}`}
      <h3 class="student-subhead">Name correction</h3>
      ${sample
        ? (record.nameCorrection && record.nameCorrection.status === "pending"
          ? `<div class="student-alert info">A name correction is waiting for the office: <b>${escapeHtml([record.nameCorrection.firstName, record.nameCorrection.middleName, record.nameCorrection.lastName].filter(Boolean).join(" "))}</b></div>`
          : `<div class="student-alert info">Your correction form appears here while the application still allows one.</div>`)
        : correctionForm(record)}
      <h3 class="student-subhead">What happened so far</h3>
      ${historyList(record)}
    </section>`;
  }

  function signedInPanel(state, message, options) {
    const sample = !!(options && options.sample);
    const records = Array.isArray(state.applications) ? state.applications : [];
    const which = records.length === 1 ? "application" : "applications";
    return `<section class="student-session">
      <div class="student-session-line">
        <div><b>${escapeHtml(state.email || "")}</b><span>${sample ? "Sample session" : `Signed in until ${escapeHtml(formatMoment(state.expiresAt))}`}</span></div>
        ${sample ? "" : `<button class="appx-btn secondary" data-action="signout">Sign out</button>`}
      </div>
    </section>
    ${message ? `<div class="student-alert ${message.ok ? "success" : "warning"}">${escapeHtml(message.text)}</div>` : ""}
    <h2 class="student-count">Your ${records.length} ${which}</h2>
    ${records.length ? records.map(record => recordCard(record, options)).join("") : `<div class="appx-empty"><div class="appx-empty-icon">◻</div><b>No saved application for this e-mail</b><span>The sign-in worked, but this account has no application in the records API yet. Ask the office whether your application has been saved.</span></div>`}`;
  }

  /* The whole page as one string, so the tests can read it without a browser. */
  function page(state, message, options) {
    const session = state && state.token ? state : null;
    const sample = !!(options && options.sample);
    return `<div class="student-shell">
      <header class="student-head">
        <div><div class="appx-eyebrow">ACTI CONTROL CENTER</div><h1>Student portal</h1>
        <p>Your Exam and Membership application: what the office has, what it decided, and what you can still do.</p></div>
        <a class="appx-text-btn" href="dashboard.html">Staff sign-in</a>
      </header>
      ${sample ? `<div class="student-alert warning"><b>Sample data.</b> This page is showing fictional records so the layout can be reviewed; sign-in and the real records are switched off here.</div>` : ""}
      ${session
        ? signedInPanel(session, message, { ...(options || {}), consentText: session.consentText })
        : signInPanel(message && message.text, options && options.signIn)}
      <footer class="student-foot">Prototype only. This page reads the ACTI application records API; it is not connected to production enrollment, payments or Google services.</footer>
    </div>`;
  }

  /* ---------- the PDF of one record ---------- */
  function buildPdf(record) {
    const api = root.ACTIApplications;
    if (!api || typeof api.buildApplicationPdf !== "function") {
      throw new Error("The PDF writer is not loaded on this page.");
    }
    return api.buildApplicationPdf(record);
  }

  function downloadPdf(record) {
    const bytes = buildPdf(record);
    const name = root.ACTIApplications && root.ACTIApplications.pdfFileName
      ? root.ACTIApplications.pdfFileName(record)
      : `ACTI-${String(record.type || "application").toUpperCase()}-${record.id}.pdf`;
    if (typeof URL === "undefined" || !URL.createObjectURL || typeof document === "undefined") return { bytes, name };
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_) {} }, 4000);
    return { bytes, name };
  }

  /* ---------- the page itself ---------- */
  function mount(el, options) {
    const opts = options || {};
    const fromUrl = (() => {
      try { return typeof location === "undefined" ? null : new URLSearchParams(location.search).get("sample"); }
      catch (_) { return null; }
    })();
    if (opts.sample || isSample(fromUrl)) {
      el.innerHTML = page(SAMPLE, null, { sample: true });
      return { redraw: () => {}, state: () => null };
    }
    const request_ = opts.request || request;
    let state = opts.session || readSession();
    let message = null;
    let signIn = { google: true, claimCode: true };

    /* Google hands the token back in the fragment, so it never reaches a server
       log or another page through the Referer header. */
    const fromHash = tokenFromHash(typeof location === "undefined" ? "" : String(location.hash || ""));
    if (fromHash) {
      state = { token: fromHash, email: "", expiresAt: null, applications: [] };
      writeSession(state);
      message = { ok: true, text: "Signed in with Google. Loading your application…" };
      if (typeof history !== "undefined" && history.replaceState && typeof location !== "undefined") {
        try { history.replaceState(null, "", location.pathname + location.search); } catch (_) {}
      }
    }
    const authError = (() => {
      try {
        return typeof location === "undefined" ? "" : new URLSearchParams(location.search).get("auth_error") || "";
      } catch (_) { return ""; }
    })();
    if (authError) message = { ok: false, text: AUTH_ERRORS[authError] || AUTH_ERRORS.failed };

    const draw = () => {
      el.innerHTML = page(state, message, state ? { consentText: state.consentText } : { signIn });
      bind();
    };

    const setSession = value => { state = value; writeSession(value); };

    async function refresh() {
      if (!state || !state.token) return;
      const res = await request_("/api/applications/me", { headers: { Authorization: `Bearer ${state.token}` } });
      setSession({
        ...state,
        email: res.email || state.email,
        expiresAt: res.expiresAt || state.expiresAt,
        applications: res.applications || [],
        consentText: res.consentText || state.consentText
      });
    }

    /* The browser's own "Choose file" button cannot be renamed, so the input is
       kept out of sight and this page draws its own Upload button. The label
       still opens the picker, because the input sits inside it. */
    function bindFileNames() {
      Array.prototype.forEach.call(el.querySelectorAll("[data-file-name]") || [], input => {
        if (!input.addEventListener) return;
        const show = () => {
          const label = el.querySelector(`[data-file-label="${input.getAttribute("data-file-name")}"]`);
          if (!label) return;
          const file = input.files && input.files[0];
          label.textContent = file ? file.name : "No file chosen";
          if (label.classList) {
            if (file) label.classList.add("chosen");
            else label.classList.remove("chosen");
          }
        };
        input.addEventListener("change", show);
      });
    }

    function bind() {
      bindFileNames();
      const signIn = el.querySelector('[data-form="signin"]');
      if (signIn && signIn.addEventListener) {
        signIn.addEventListener("submit", async event => {
          if (event && event.preventDefault) event.preventDefault();
          const data = new FormData(signIn);
          try {
            const res = await request_("/api/applications/session", {
              method: "POST",
              body: JSON.stringify({ email: String(data.get("email") || "").trim(), code: String(data.get("code") || "").trim() })
            });
            setSession({ token: res.token, email: res.email, expiresAt: res.expiresAt, applications: res.applications || [], consentText: res.consentText || "" });
            message = { ok: true, text: `Signed in as ${res.email}. Only your own records are shown.` };
            draw();
          } catch (error) {
            message = { ok: false, text: failureText(error) };
            draw();
          }
        });
      }

      const correction = el.querySelectorAll('[data-form="correction"]');
      Array.prototype.forEach.call(correction || [], form => {
        form.addEventListener("submit", async event => {
          if (event && event.preventDefault) event.preventDefault();
          const id = form.getAttribute("data-id");
          const data = new FormData(form);
          try {
            await request_(`/api/applications/${encodeURIComponent(id)}`, {
              method: "PATCH",
              headers: { Authorization: `Bearer ${state.token}` },
              body: JSON.stringify({
                nameCorrection: {
                  firstName: String(data.get("firstName") || "").trim(),
                  middleName: String(data.get("middleName") || "").trim(),
                  lastName: String(data.get("lastName") || "").trim(),
                  reason: String(data.get("reason") || "").trim()
                }
              })
            });
            await refresh();
            message = { ok: true, text: "Your name correction was sent. The office still decides; your result and status do not change." };
            draw();
          } catch (error) {
            message = { ok: false, text: failureText(error) };
            draw();
          }
        });
      });

      Array.prototype.forEach.call(el.querySelectorAll('[data-form="submission"]') || [], form => {
        form.addEventListener("submit", async event => {
          if (event && event.preventDefault) event.preventDefault();
          const id = form.getAttribute("data-id");
          const data = new FormData(form);
          const consent = form.querySelector('input[name="consent"]');
          if (!consent || !consent.checked) {
            message = { ok: false, text: "Tick the consent box before sending your details." };
            draw();
            return;
          }
          const details = {};
          DETAIL_NAMES.forEach(name => {
            const value = String(data.get(name) || "").trim();
            if (value) details[name] = value;
          });

          const chosen = [];
          const record = (state.applications || []).find(row => row.id === id);
          for (const spec of documentSpecs(record)) {
            const file = data.get(`file-${spec.kind}`);
            if (!file || typeof file === "string") continue;
            if (file.size > MAX_FILE_BYTES) {
              message = { ok: false, text: `${spec.label}: that file is larger than 1 MB. Please send a smaller one.` };
              draw();
              return;
            }
            try {
              chosen.push({ kind: spec.kind, encoded: await readFileBase64(file) });
            } catch (error) {
              message = { ok: false, text: failureText(error) };
              draw();
              return;
            }
          }

          try {
            /* one document per request, so a failure names the file it belongs to */
            for (const doc of chosen) {
              await request_(`/api/applications/${encodeURIComponent(id)}`, {
                method: "PATCH",
                headers: { Authorization: `Bearer ${state.token}` },
                body: JSON.stringify({ documents: { [doc.kind]: doc.encoded } })
              });
            }
            await request_(`/api/applications/${encodeURIComponent(id)}`, {
              method: "PATCH",
              headers: { Authorization: `Bearer ${state.token}` },
              body: JSON.stringify({ submission: { consent: true, details } })
            });
            await refresh();
            message = {
              ok: true,
              text: `Your details${chosen.length ? ` and ${chosen.length === 1 ? "your document" : "your documents"}` : ""} were sent to the office. They still check the application; your status changes only when they do.`
            };
            draw();
          } catch (error) {
            message = { ok: false, text: failureText(error) };
            draw();
          }
        });
      });

      Array.prototype.forEach.call(el.querySelectorAll("[data-action]") || [], button => {
        button.addEventListener("click", async () => {
          const action = button.getAttribute("data-action");
          if (action === "signout") {
            setSession(null);
            message = null;
            draw();
            return;
          }
          if (action === "download-pdf") {
            const id = button.getAttribute("data-id");
            const record = (state.applications || []).find(row => row.id === id);
            if (!record) return;
            try {
              const made = downloadPdf(record);
              message = { ok: true, text: `Your application was downloaded as ${made.name} (${made.bytes.length} bytes). Nothing was uploaded.` };
            } catch (error) {
              message = { ok: false, text: failureText(error) };
            }
            draw();
          }
        });
      });
    }

    /* which buttons exist is the server's answer, never a guess */
    const loadSignIn = async () => {
      try {
        const flags = await request_("/api/applications/session");
        if (flags && typeof flags === "object") {
          signIn = { google: flags.googleSignIn !== false, claimCode: flags.claimCode !== false };
        }
      } catch (_) { /* keep both: the server will still refuse what is off */ }
      draw();
    };

    draw();
    if (!state || !state.token) loadSignIn();
    else refresh().then(() => { message = null; draw(); }).catch(() => {});
    return { redraw: draw, state: () => state, signIn: () => signIn };
  }

  const exported = {
    page, recordCard, signInPanel, signedInPanel, correctionForm, detailsForm, detailsSummary, paymentPanel,
    DETAIL_FIELDS, DETAIL_NAMES, DOCUMENTS, documentSpecs, documentState, readFileBase64,
    MAX_FILE_BYTES, historyList,
    statusLabel, statusClass, formatDate, formatMoment, fullName, escapeHtml,
    failureText, request, readSession, writeSession, buildPdf, downloadPdf, mount,
    SAMPLE, isSample, STORE_KEY, AUTH_ERRORS, tokenFromHash
  };

  if (typeof module === "object" && module.exports) module.exports = exported;
  root.ACTIStudent = exported;
})(typeof window !== "undefined" ? window : globalThis);
