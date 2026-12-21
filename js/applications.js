/* ACTI Exam + Membership application prototype.
   Demo-only: imported files are parsed in the browser and never uploaded or saved.
   Replace the local demo adapters with permission-checked APIs before production. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.ACTIApplications = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  /* js/pdf.js is a plain script on the dashboard; under Node (the tests) it is
     read straight from the file next door. */
  let bundledPdfWriter = null;
  try { if (typeof require === "function") bundledPdfWriter = require("./pdf.js"); } catch (_) { bundledPdfWriter = null; }

  const EXAM_HEADERS = [
    "Email Address", "Certification Programs", "First Name", "Middle Name", "Last Name",
    "Eligibility", "Home Address", "Date of Birth", "Gender", "Civil Status", "School",
    "School Address", "Course", "Year Graduated", "Contact Number", "Complete Shipping Address",
    "Exam Batch", "Exam Date"
  ];
  const DEMO_STUDENT = { email: "actinst.admin@gmail.com", firstName: "ACTI", middleName: "", lastName: "ADMIN DEMO" };
  const PHASE2_DEMO_RESULTS = [
    { ...DEMO_STUDENT, program: "CFMA", batch: "CFMA BATCH 42", result: "PASSED", certificateNumber: "DEMO-CFMA-001" },
    { email: "passer.two@example.invalid", firstName: "SAMPLE", middleName: "B", lastName: "PASSER", program: "NCB", batch: "NCB BATCH 99", result: "PASSED", certificateNumber: "DEMO-NCB-002" },
    { email: "student.failed@example.invalid", firstName: "DEMO", middleName: "C", lastName: "NOT-PASSER", program: "NCB", batch: "NCB BATCH 99", result: "FAILED", certificateNumber: "" }
  ];

  let importedExamRows = [];
  /* The server records (/api/applications). "off" means the route is switched
     off or this page has no session; the screens then stay on demo data. */
  let recordApi = null;
  let saved = { exam: [], membership: [], totals: { exam: 0, membership: 0 }, state: "unknown", message: "" };
  /* The people allowed into the Control Center, read from /api/admins when this
     session may see them. Read-only on this page: adding, blocking and menu
     permissions stay in Admin Controls, so one place decides who opens what. */
  let office = { admins: [], state: "unknown", message: "" };
  let membershipPassers = sampleMembershipPreview();
  /* The courier export, parsed but not yet written: a preview the staff reads
     before a single tracking number lands on a record. */
  let jtPreview = [];
  /* What the server said about each tracking e-mail, so the summary can count
     them instead of claiming a send that never happened. */
  let lastEmailedByRecord = {};
  /* The tracking e-mail's words, as the office last loaded them. The editor reads
     this; nothing is written until Save. */
  let trackingForm = { state: "unknown", subject: "", body: "", defaults: { subject: "", body: "" }, placeholders: [], preview: null, message: "" };
  let activeTab = { exam: "roster", membership: "membershipApps" };
  let viewMode = { exam: "admin", membership: "admin" };
  let formDraft = { firstName: "ACTI", middleName: "", lastName: "ADMIN DEMO", consent: false };

  /* Search and status filter for the staff lists. Kept in module state so that
     switching a tab does not silently drop what the staff was looking for. */
  let listFilter = { exam: { q: "", status: "" }, membership: { q: "", status: "" } };

  function rowStatus(row) { return String((row && row.status) || "Eligible"); }

  function filterRows(rows, query, status) {
    const list = Array.isArray(rows) ? rows : [];
    const want = String(status || "").trim();
    const needle = String(query || "").trim().toLowerCase();
    return list.filter(row => {
      if (want && rowStatus(row) !== want) return false;
      if (!needle) return true;
      return [row.firstName, row.middleName, row.lastName, row.email, row.program,
        row.batch, row.eligibility, row.certificateNumber, row.examDate, rowStatus(row)]
        .filter(Boolean).join(" ").toLowerCase().includes(needle);
    });
  }

  function statusOptions(rows) {
    return [...new Set((Array.isArray(rows) ? rows : []).map(rowStatus).filter(Boolean))].sort();
  }

  function setListFilter(area, patch) {
    const key = area === "membership" ? "membership" : "exam";
    const next = Object.assign({}, listFilter[key], patch || {});
    listFilter[key] = { q: String(next.q || ""), status: String(next.status || "") };
    return listFilter[key];
  }

  const demoRoster = [
    { email: DEMO_STUDENT.email, program: "CFMA", firstName: DEMO_STUDENT.firstName, middleName: DEMO_STUDENT.middleName, lastName: DEMO_STUDENT.lastName, eligibility: "Certified Management Accountant", homeAddress: "Demo Home Address", dateOfBirth: "1998-04-18", gender: "Not specified", civilStatus: "Not specified", school: "Sample College", schoolAddress: "Demo School Address", course: "Sample Course", yearGraduated: "2020", contact: "09000000001", shippingAddress: "Demo Shipping Address", batch: "CFMA BATCH 42", examDate: "2027-02-15", status: "No application" },
    { email: "student.two@example.invalid", program: "NCB", firstName: "SAMPLE", middleName: "B", lastName: "STUDENT TWO", eligibility: "National Certified Bookkeeper", homeAddress: "Example Home Address", dateOfBirth: "1997-09-05", gender: "Not specified", civilStatus: "Not specified", school: "Example University", schoolAddress: "Example School Address", course: "Sample Course", yearGraduated: "2019", contact: "09000000002", shippingAddress: "Example Shipping Address", batch: "NCB BATCH 99", examDate: "2027-02-15", status: "Pending review" },
    { email: "student.three@example.invalid", program: "CPS", firstName: "TEST", middleName: "", lastName: "STUDENT THREE", eligibility: "Certified Public Sector Professional", homeAddress: "Test Home Address", dateOfBirth: "1999-01-12", gender: "Not specified", civilStatus: "Not specified", school: "Demo Institute", schoolAddress: "Demo Campus", course: "Sample Course", yearGraduated: "2021", contact: "09000000003", shippingAddress: "Demo Delivery Address", batch: "CPS BATCH 21", examDate: "2027-02-22", status: "Needs correction" }
  ];

  /* The roster on screen: the imported file when there is one, the demo rows
     otherwise. The stats, the application list, the student view and both PDF
     samples read from here, so the sample always shows the same program and
     batch as the table. */
  function activeRoster() { return importedExamRows.length ? importedExamRows : demoRoster; }
  function hasApplication(row) { return !!(row && row.status && row.status !== "No application"); }
  function demoExamRecord() {
    const rows = activeRoster();
    const wanted = DEMO_STUDENT.email.toLowerCase();
    return rows.find(row => String(row.email || "").toLowerCase() === wanted) || rows[0] || demoRoster[0];
  }
  /* An Excel date cell holds a serial number (2027-02-15 is 46373), so an
     imported roster would otherwise print the number. Text dates are untouched. */
  function excelSerialToIso(value) {
    const text = String(value == null ? "" : value).trim();
    if (!/^\d+(\.\d+)?$/.test(text)) return text;
    const serial = Number(text);
    if (!(serial > 59 && serial < 60000)) return text;
    const day = new Date(Math.round((serial - 25569) * 86400000));
    return Number.isNaN(day.getTime()) ? text : day.toISOString().slice(0, 10);
  }
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  function formatIsoDate(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || "").trim());
    if (!match) return String(value || "");
    return `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}`;
  }

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  }
  function normalizeHeader(value) { return String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, ""); }
  function parseCsv(text) {
    const rows = [];
    let row = [], cell = "", quoted = false;
    const input = String(text || "").replace(/^\uFEFF/, "");
    for (let i = 0; i < input.length; i++) {
      const ch = input[i];
      if (quoted) {
        if (ch === '"' && input[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cell += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ",") { row.push(cell); cell = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && input[i + 1] === "\n") i++;
        row.push(cell); cell = "";
        if (row.some(v => String(v).trim())) rows.push(row);
        row = [];
      } else cell += ch;
    }
    row.push(cell);
    if (row.some(v => String(v).trim())) rows.push(row);
    return rows;
  }

  async function readZipEntry(bytes, name) {
    const view = new DataView(bytes);
    let eocd = -1;
    for (let i = bytes.byteLength - 22; i >= Math.max(0, bytes.byteLength - 65558); i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("This file is not a valid .xlsx workbook.");
    const count = view.getUint16(eocd + 10, true);
    let at = view.getUint32(eocd + 16, true);
    const decoder = new TextDecoder();
    for (let n = 0; n < count; n++) {
      if (view.getUint32(at, true) !== 0x02014b50) throw new Error("The .xlsx workbook appears damaged.");
      const method = view.getUint16(at + 10, true);
      const compressedSize = view.getUint32(at + 20, true);
      const nameLength = view.getUint16(at + 28, true);
      const extraLength = view.getUint16(at + 30, true);
      const commentLength = view.getUint16(at + 32, true);
      const localOffset = view.getUint32(at + 42, true);
      const entryName = decoder.decode(new Uint8Array(bytes, at + 46, nameLength));
      if (entryName === name) {
        const localNameLength = view.getUint16(localOffset + 26, true);
        const localExtraLength = view.getUint16(localOffset + 28, true);
        const dataStart = localOffset + 30 + localNameLength + localExtraLength;
        const compressed = bytes.slice(dataStart, dataStart + compressedSize);
        if (method === 0) return decoder.decode(compressed);
        if (method !== 8 || typeof DecompressionStream === "undefined") throw new Error("This browser cannot read this Excel compression format. Save as CSV and try again.");
        try {
          const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
          return await new Response(stream).text();
        } catch (_) { throw new Error("Could not decompress the Excel workbook. Save it again as .xlsx or export it as CSV."); }
      }
      at += 46 + nameLength + extraLength + commentLength;
    }
    return null;
  }

  /* A relationship target can be "worksheets/sheet1.xml", "/xl/worksheets/…"
     or "../worksheets/…"; all three address the same place inside the package. */
  function sheetPathFor(target) {
    const clean = String(target || "").replace(/^\/+/, "").replace(/^(\.\.\/)+/, "").replace(/^xl\//, "");
    return clean ? `xl/${clean}` : "";
  }

  /* Words that appear in the header of an exam roster. A workbook that opens on
     a cover or instructions tab is still read from the tab that carries them. */
  const HEADER_HINTS = ["email", "emailaddress", "firstname", "middlename", "lastname", "eligibility", "certificationprograms", "certificationprogram", "exambatch", "examdate"];

  function firstSheetWithData(sheets) {
    return (sheets || []).find(rows => rows.some(row => row.some(cell => String(cell == null ? "" : cell).trim()))) || [];
  }

  function rosterSheetScore(rows) {
    const headerRow = (rows || []).find(row => row.some(cell => String(cell == null ? "" : cell).trim())) || [];
    return headerRow.map(normalizeHeader).filter(name => HEADER_HINTS.includes(name)).length;
  }

  /* The tab with the most roster headings wins; with none at all, the first tab
     that has any value is used so the error still names the columns that are
     missing. */
  function pickRosterSheet(sheets) {
    let best = [], bestScore = 0;
    for (const rows of sheets || []) {
      const score = rosterSheetScore(rows);
      if (score > bestScore) { best = rows; bestScore = score; }
    }
    return bestScore >= 3 ? best : firstSheetWithData(sheets);
  }

  function columnIndexOf(reference) {
    const letters = (String(reference || "").match(/^[A-Z]+/) || ["A"])[0];
    let column = 0;
    for (const ch of letters) column = column * 26 + ch.charCodeAt(0) - 64;
    return column - 1;
  }

  function cellValue(cellNode, strings) {
    const type = cellNode.getAttribute("t");
    if (type === "inlineStr") return Array.from(cellNode.getElementsByTagName("t")).map(t => t.textContent || "").join("");
    const valueNode = cellNode.getElementsByTagName("v")[0];
    const raw = valueNode ? valueNode.textContent || "" : "";
    if (type === "s") return strings[Number(raw)] || "";
    if (type === "b") return raw === "1" ? "TRUE" : "FALSE";
    if (type === "e") return "";
    return raw;
  }

  async function parseXlsx(arrayBuffer) {
    const sharedXml = await readZipEntry(arrayBuffer, "xl/sharedStrings.xml");
    const strings = [];
    if (sharedXml) {
      const doc = new DOMParser().parseFromString(sharedXml, "application/xml");
      for (const si of Array.from(doc.getElementsByTagName("si"))) strings.push(Array.from(si.getElementsByTagName("t")).map(t => t.textContent || "").join(""));
    }
    const workbookXml = await readZipEntry(arrayBuffer, "xl/workbook.xml");
    if (!workbookXml) throw new Error("The workbook has no readable worksheets.");
    const workbookDoc = new DOMParser().parseFromString(workbookXml, "application/xml");
    const sheetNodes = Array.from(workbookDoc.getElementsByTagName("sheet"));
    if (!sheetNodes.length) throw new Error("The workbook has no worksheet.");
    const relXml = await readZipEntry(arrayBuffer, "xl/_rels/workbook.xml.rels");
    const relDoc = relXml ? new DOMParser().parseFromString(relXml, "application/xml") : null;
    const sheets = [];
    for (const [index, sheet] of sheetNodes.entries()) {
      const relId = sheet.getAttribute("r:id");
      const rel = relDoc && relId ? Array.from(relDoc.getElementsByTagName("Relationship")).find(item => item.getAttribute("Id") === relId) : null;
      const path = sheetPathFor((rel && rel.getAttribute("Target")) || `worksheets/sheet${index + 1}.xml`);
      const sheetXml = path ? await readZipEntry(arrayBuffer, path) : null;
      if (!sheetXml) continue;
      const sheetDoc = new DOMParser().parseFromString(sheetXml, "application/xml");
      sheets.push(Array.from(sheetDoc.getElementsByTagName("row")).map(rowNode => {
        const cells = [];
        for (const cellNode of Array.from(rowNode.getElementsByTagName("c"))) {
          cells[columnIndexOf(cellNode.getAttribute("r"))] = cellValue(cellNode, strings);
        }
        return cells.map(value => value == null ? "" : String(value));
      }));
    }
    if (!sheets.length) throw new Error("The workbook has no readable worksheet.");
    const rows = pickRosterSheet(sheets);
    if (!rows.length) throw new Error("The workbook has no values in any worksheet.");
    return rows;
  }

  function setExamRoster(rows) { importedExamRows = Array.isArray(rows) ? rows : []; }

  /* The standalone preview can be pointed at another address with
     preview/exam-membership.html?demo=someone@example.invalid — useful for
     showing the portal to a different reviewer. Nothing leaves the browser. */
  function setDemoEmail(value) {
    const email = String(value || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return false;
    DEMO_STUDENT.email = email;
    PHASE2_DEMO_RESULTS[0].email = email;
    demoRoster[0].email = email;
    membershipPassers = sampleMembershipPreview();
    return true;
  }

  /* ---------- reading a file a browser produced ----------
     "Excel" from a bookmarklet is usually not a workbook at all: it is an HTML
     table saved with an .xls name, which Excel opens happily. A real .xls (the
     old binary format) cannot be read here. The J&T export and the roster are
     both read through this one door, by content rather than by the name. */
  const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  function decodeEntities(value) {
    return String(value || "").replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, body) => {
      if (body.charAt(0) === "#") {
        const code = body.charAt(1).toLowerCase() === "x" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
      }
      const named = ENTITIES[body.toLowerCase()];
      return named === undefined ? whole : named;
    });
  }
  function cellText(html) {
    return decodeEntities(String(html || "")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]*>/g, ""))
      .replace(/\s+/g, " ")
      .trim();
  }
  function htmlTableRows(text) {
    /* a plain HTML table, as an .xls the courier portal exports */
    const rows = [];
    const rowPattern = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let row;
    while ((row = rowPattern.exec(text))) {
      const cells = [];
      const cellPattern = /<(td|th)\b[^>]*>([\s\S]*?)<\/\1>/gi;
      let cell;
      while ((cell = cellPattern.exec(row[1]))) cells.push(cellText(cell[2]));
      if (cells.length) rows.push(cells);
    }
    return rows;
  }
  function spreadsheetMlRows(text) {
    /* Excel 2003 XML: <Row><Cell><Data>value</Data></Cell></Row> */
    const rows = [];
    const rowPattern = /<Row\b[^>]*>([\s\S]*?)<\/Row>/gi;
    let row;
    while ((row = rowPattern.exec(text))) {
      const cells = [];
      const cellPattern = /<Cell\b[^>]*>([\s\S]*?)<\/Cell>/gi;
      let cell;
      while ((cell = cellPattern.exec(row[1]))) {
        const data = /<Data\b[^>]*>([\s\S]*?)<\/Data>/i.exec(cell[1]);
        cells.push(cellText(data ? data[1] : cell[1]));
      }
      if (cells.length) rows.push(cells);
    }
    return rows;
  }
  function parseLooseTable(text) {
    const input = String(text || "").replace(/^\uFEFF/, "");
    if (/<table\b|<tr\b/i.test(input)) {
      const rows = htmlTableRows(input);
      if (rows.length) return rows;
    }
    if (/<worksheet\b|<ss:worksheet\b/i.test(input)) {
      const rows = spreadsheetMlRows(input);
      if (rows.length) return rows;
    }
    /* Excel writes "sep=," above a comma-separated file it saved as text */
    const body = input.replace(/^\s*sep=([;,\t])\r?\n/i, "");
    const firstLine = body.split(/\r?\n/, 1)[0] || "";
    if ((body.match(/\t/g) || []).length > (body.match(/,/g) || []).length || (firstLine.includes("\t") && !firstLine.includes(","))) {
      return body.split(/\r?\n/).filter(line => line.trim()).map(line => line.split("\t").map(cell => cell.trim()));
    }
    return parseCsv(body);
  }
  async function readTabularFile(file) {
    const name = String(file && file.name || "").toLowerCase();
    if (name.endsWith(".xlsx")) return parseXlsx(await file.arrayBuffer());
    if (name.endsWith(".xls")) {
      const buffer = await file.arrayBuffer();
      const head = new Uint8Array(buffer, 0, Math.min(8, buffer.byteLength || 0));
      /* D0 CF 11 E0 — the old binary workbook, which no browser-side parser here reads */
      if (head[0] === 0xD0 && head[1] === 0xCF && head[2] === 0x11 && head[3] === 0xE0) {
        throw new Error("That is an old binary Excel workbook (.xls). Open it in Excel and choose Save As → .xlsx or .csv, then upload it again.");
      }
      return parseLooseTable(new TextDecoder().decode(buffer));
    }
    if (name.endsWith(".csv") || name.endsWith(".tsv") || name.endsWith(".txt")) return parseLooseTable(await file.text());
    throw new Error("Upload the export as .xlsx, .xls, .csv or .tsv — the file the J&T portal downloads is fine as it is.");
  }

  function mapExamRoster(rows) {
    if (!rows || rows.length < 2) throw new Error("The file needs a header row and at least one student.");
    const headers = rows[0].map(normalizeHeader);
    const aliases = {
      email: ["emailaddress", "email"], program: ["certificationprograms", "certificationprogram", "program"],
      firstName: ["firstname"], middleName: ["middlename"], lastName: ["lastname"], eligibility: ["eligibility", "title"],
      school: ["school", "collegeuniversity", "college", "university"], schoolAddress: ["schooladdress"],
      homeAddress: ["address", "homeaddress", "completeaddress"], dateOfBirth: ["dateofbirth", "dob"], gender: ["gender"], civilStatus: ["civilstatus"],
      contact: ["contactnumber", "mobilenumber", "mobile"], shippingAddress: ["completeshippingaddress", "shippingaddress"],
      course: ["course", "degree", "programofstudy"], yearGraduated: ["yeargraduated", "yeargraduation"],
      batch: ["exambatch", "batch"], examDate: ["examdate", "dateofexam"]
    };
    const columns = {};
    for (const [key, names] of Object.entries(aliases)) columns[key] = headers.findIndex(h => names.includes(h));
    const required = ["email", "program", "firstName", "lastName", "eligibility", "batch"];
    const missing = required.filter(key => columns[key] < 0);
    if (missing.length) throw new Error(`Missing required column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}. Download the template for exact headings.`);
    const seen = new Set();
    const parsed = rows.slice(1).filter(row => row.some(v => String(v || "").trim())).map((row, idx) => {
      const item = {};
      for (const [key, index] of Object.entries(columns)) item[key] = index < 0 ? "" : String(row[index] || "").trim();
      item.email = item.email.toLowerCase(); item.sourceRow = idx + 2;
      item.dateOfBirth = excelSerialToIso(item.dateOfBirth); item.examDate = excelSerialToIso(item.examDate);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item.email)) item.rowError = "Invalid email";
      else if (seen.has(item.email + "|" + item.program.toLowerCase() + "|" + item.batch.toLowerCase())) item.rowError = "Duplicate email/program/batch";
      seen.add(item.email + "|" + item.program.toLowerCase() + "|" + item.batch.toLowerCase());
      return item;
    });
    if (!parsed.length) throw new Error("No student rows found.");
    return parsed;
  }

  /* ---------- proposed name corrections (mock) ----------
     A student may ask for a name correction; the verified result never changes.
     Staff approve or reject it. Nothing is stored or e-mailed in this
     prototype: the request lives in the browser for the length of the visit. */
  function proposeCorrection(passer, values) {
    if (!passer) return { ok: false, error: "No demo passer is loaded." };
    const read = key => String((values && values[key]) || "").trim().slice(0, 80);
    const firstName = read("firstName"), middleName = read("middleName"), lastName = read("lastName");
    const reason = String((values && values.reason) || "").trim().slice(0, 300);
    if (!firstName || !lastName) return { ok: false, error: "First name and last name are required." };
    if (passer.correction && passer.correction.status === "pending") return { ok: false, error: "A correction is already waiting for the staff." };
    if (firstName === passer.firstName && lastName === passer.lastName && middleName === (passer.middleName || "")) {
      return { ok: false, error: "That is already the name on your result." };
    }
    passer.correction = { firstName, middleName, lastName, reason, status: "pending", at: new Date().toISOString() };
    return { ok: true, correction: passer.correction };
  }

  function decideCorrection(passer, decision) {
    if (!passer || !passer.correction || passer.correction.status !== "pending") {
      return { ok: false, error: "There is no correction waiting." };
    }
    const at = new Date().toISOString();
    if (decision === "approve") {
      passer.firstName = passer.correction.firstName || passer.firstName;
      passer.middleName = passer.correction.middleName || passer.middleName;
      passer.lastName = passer.correction.lastName || passer.lastName;
      passer.correction = { ...passer.correction, status: "approved", decidedAt: at };
    } else {
      passer.correction = { ...passer.correction, status: "rejected", decidedAt: at };
    }
    return { ok: true, correction: passer.correction };
  }

  function membershipPasserFor(email) {
    const wanted = String(email || "").toLowerCase();
    return membershipPassers.find(row => String(row.email || "").toLowerCase() === wanted) || null;
  }

  const RECORD_METHODS = ["applications", "application", "createApplication", "setApplicationStatus", "askApplicationCorrection", "decideApplicationCorrection", "reuseApplicationProfile", "applicationSignIn", "uploadApplicationPdf", "studentSignIn", "studentApplications", "studentAskCorrection"];
  function setRecordApi(client) {
    recordApi = client && RECORD_METHODS.some(name => typeof client[name] === "function") ? client : null;
  }

  /* The staff list. A page without an admin session is told so plainly instead
     of being shown a list it is not allowed to read. */
  async function refreshOffice(force) {
    if (!force && office.state !== "unknown") return office;
    const client = recordApi;
    if (!client || typeof client.listAdmins !== "function") {
      office = { admins: [], state: "off", message: "" };
      return office;
    }
    try {
      const list = await client.listAdmins();
      office = { admins: Array.isArray(list) ? list : [], state: "on", message: "" };
    } catch (error) {
      office = { admins: [], state: "error", message: String((error && error.message) || error || "Unknown error") };
    }
    return office;
  }

  async function refreshSaved(force) {
    if (!force && saved.state === "on") return saved;
    if (!recordApi) {
      saved = { exam: [], membership: [], totals: { exam: 0, membership: 0 }, state: "off", message: "" };
      return saved;
    }
    try {
      const [exam, membership] = await Promise.all([
        recordApi.applications("exam"),
        recordApi.applications("membership")
      ]);
      saved = {
        exam: (exam && exam.applications) || [],
        membership: (membership && membership.applications) || [],
        totals: {
          exam: Number(exam && exam.total) || (exam && exam.applications ? exam.applications.length : 0),
          membership: Number(membership && membership.total) || (membership && membership.applications ? membership.applications.length : 0)
        },
        state: "on",
        message: ""
      };
    } catch (error) {
      const switchedOff = error && error.status === 501;
      saved = {
        exam: [], membership: [], totals: { exam: 0, membership: 0 },
        state: switchedOff ? "off" : "error",
        message: String((error && error.message) || error || "Unknown error")
      };
    }
    return saved;
  }

  /* ---------- writing to the records API ----------
     Staff-side only for now: a student session does not exist yet, so these two
     calls are what the module permission already allows (save a roster row,
     move a record along its status path). */
  function recordFailure(error) {
    const status = error && error.status;
    const message = String((error && error.message) || error || "Unknown error");
    if (status === 501) return "The records API is switched off in this deployment (EXAM_MEMBERSHIP_API).";
    if (status === 401) return "This page has no staff session; sign in again.";
    if (status === 403) return "This account does not have access to that module.";
    return message;
  }

  async function saveApplication(type, values) {
    if (!recordApi || typeof recordApi.createApplication !== "function") {
      return { ok: false, error: "The records API is switched off in this deployment (EXAM_MEMBERSHIP_API)." };
    }
    const payload = { type, ...values };
    try {
      const res = await recordApi.createApplication(payload);
      /* the claim code exists only in this answer: staff write it down here */
      return { ok: true, application: (res && res.application) || null, claimCode: (res && res.claimCode) || "" };
    } catch (error) {
      return { ok: false, error: recordFailure(error), status: error && error.status };
    }
  }

  /* Bulk save: one click for a whole imported batch. Rows already saved come
     back 409 and are counted as skipped, so a second click cannot duplicate
     anything. Bulk saving never shows claim codes — they are only ever shown one
     at a time — so it is allowed only where students can sign in with Google. */
  async function bulkSaveApplications(type, rows) {
    if (!recordApi || typeof recordApi.createApplication !== "function") {
      return { ok: false, error: "The records API is switched off in this deployment (EXAM_MEMBERSHIP_API)." };
    }
    let google = false;
    try {
      if (typeof recordApi.applicationSignIn === "function") {
        const flags = await recordApi.applicationSignIn();
        google = Boolean(flags && flags.googleSignIn);
      }
    } catch (_) { google = false; }
    if (!google) {
      return {
        ok: false,
        error: "Google sign-in is off in this deployment, so a bulk save would leave students with no way in. Save one row at a time so each claim code can be written down, or switch student Google sign-in on first."
      };
    }
    const savedRows = [];
    const skipped = [];
    const failed = [];
    /* a row the import flagged is not sent: the office fixes it first */
    for (const row of (rows || []).filter(item => item && !item.rowError)) {
      const payload = applicationPayload(type, row);
      if (!payload || !payload.email) { failed.push({ email: "(row without an e-mail)", error: "missing e-mail" }); continue; }
      try {
        await recordApi.createApplication(payload);
        savedRows.push(payload.email);
      } catch (error) {
        if (error && error.status === 409) { skipped.push(payload.email); continue; }
        failed.push({ email: payload.email, error: recordFailure(error) });
      }
    }
    return { ok: failed.length === 0, saved: savedRows, skipped, failed };
  }

  async function changeApplicationStatus(id, next, note, extra) {
    if (!recordApi || typeof recordApi.setApplicationStatus !== "function") {
      return { ok: false, error: "The records API is switched off in this deployment (EXAM_MEMBERSHIP_API)." };
    }
    try {
      const res = await recordApi.setApplicationStatus(id, next || "", Object.assign({}, extra || {}, note ? { note } : {}));
      return { ok: true, application: (res && res.application) || null };
    } catch (error) {
      return { ok: false, error: recordFailure(error), status: error && error.status };
    }
  }

  async function askCorrectionRecord(id, values) {
    if (!recordApi || typeof recordApi.askApplicationCorrection !== "function") {
      return { ok: false, error: "The records API is switched off; the request stays in this browser." };
    }
    try {
      const res = await recordApi.askApplicationCorrection(id, values);
      return { ok: true, application: (res && res.application) || null };
    } catch (error) {
      return { ok: false, error: recordFailure(error), status: error && error.status };
    }
  }

  async function decideCorrectionRecord(id, decision, note) {
    if (!recordApi || typeof recordApi.decideApplicationCorrection !== "function") {
      return { ok: false, error: "The records API is switched off in this deployment (EXAM_MEMBERSHIP_API)." };
    }
    try {
      const res = await recordApi.decideApplicationCorrection(id, decision, note);
      return { ok: true, application: (res && res.application) || null };
    } catch (error) {
      return { ok: false, error: recordFailure(error), status: error && error.status };
    }
  }

  async function reuseProfileRecord(id) {
    if (!recordApi || typeof recordApi.reuseApplicationProfile !== "function") {
      return { ok: false, error: "The records API is switched off in this deployment (EXAM_MEMBERSHIP_API)." };
    }
    try {
      const res = await recordApi.reuseApplicationProfile(id);
      const copied = (res && res.copied) || [];
      return { ok: true, application: (res && res.application) || null, copied };
    } catch (error) {
      return { ok: false, error: recordFailure(error), status: error && error.status };
    }
  }

  /* the roster row, in the shape the API accepts */
  function applicationPayload(type, row) {
    if (!row) return null;
    const values = {
      email: row.email, program: row.program, batch: row.batch,
      firstName: row.firstName, middleName: row.middleName, lastName: row.lastName
    };
    if (type === "membership") {
      values.certificateNumber = row.certificateNumber;
      return values;
    }
    for (const key of ["eligibility", "homeAddress", "dateOfBirth", "gender", "civilStatus", "school", "schoolAddress", "course", "yearGraduated", "contact", "shippingAddress", "examDate"]) {
      if (row[key]) values[key] = row[key];
    }
    return values;
  }

  const NEXT_STEPS = {
    submitted: [["needs_correction", "Needs correction"], ["approved", "Approve"], ["rejected", "Reject"]],
    needs_correction: [["reopened", "Reopen"]],
    reopened: [["submitted", "Mark resubmitted"]],
    invite_ready: [["submitted", "Mark started"], ["rejected", "Reject"]],
    approved: [],
    rejected: []
  };

  /* Which documents a record has, and which the student still owes. */
  function documentChips(row) {
    const files = (row && row.files) || {};
    const wanted = row && row.type === "membership" ? ["payment"] : ["signature", "photo"];
    return `<span class="appx-docs">${wanted.map(kind => `<span class="appx-doc ${files[kind] ? "sent" : "missing"}">${esc(kind)}: ${files[kind] ? "sent" : "missing"}</span>`).join("")}</span>`;
  }

  /* Where a membership record got its result from. A record built without a
     saved Phase 2 batch is a promise the office has not checked yet, so the
     staff list says so instead of letting it look like a verified passer. */
  const RESULT_SOURCE = {
    unverified: { label: "result unverified", note: "No saved Phase 2 batch covered this program and batch." },
    unavailable: { label: "results unreadable", note: "The saved Phase 2 results could not be read." }
  };

  function resultChip(row) {
    const source = row && row.resultSource && row.resultSource.source;
    const known = RESULT_SOURCE[source];
    if (!known) return "";
    const note = esc((row.resultSource && row.resultSource.note) || known.note);
    return `<span class="appx-docs"><span class="appx-doc missing" title="${note}">${esc(known.label)}</span></span>`;
  }

  /* Where the program and batch came from. A membership is made for the program
     and batch on the student's exam application, so the row says so; a record
     with no exam list behind it says that instead of pretending. */
  function batchChip(row) {
    const source = row && row.batchSource && row.batchSource.source;
    if (source === "exam-list") {
      return `<span class="appx-docs"><span class="appx-doc" title="Program and batch read from exam application ${esc(row.batchSource.applicationId || "")}">exam list</span></span>`;
    }
    if (source === "phase2") {
      return `<span class="appx-docs"><span class="appx-doc missing" title="${esc(row.batchSource.note || "No exam application for this student")}">no exam list</span></span>`;
    }
    return "";
  }

  /* The same thing in words, for the printed sheet: the staff must be able to
     read on paper that this result was not confirmed by a Phase 2 batch. */
  function resultSourceNote(record) {
    const source = record && record.resultSource && record.resultSource.source;
    if (source === "phase2") return " · phase 2 batch";
    const known = RESULT_SOURCE[source];
    return known ? ` · ${known.label}` : "";
  }

  /* The institute that awards this program's designation. The record carries it
     from the API (the same table the result e-mails use), so the seal on the page
     can never name a different institute than the letter. */
  function awardingSeal(record) {
    const award = record && record.awarding;
    if (!award || !award.seal) return "";
    return `<img class="appx-institute-seal" src="/${esc(award.seal)}" alt="${esc(award.institute || "")} seal" width="20" height="20" loading="lazy">`;
  }

  function awardingLine(record) {
    const award = record && record.awarding;
    if (!award) return "";
    return `<span class="appx-institute">${awardingSeal(record)}<span>${esc(award.instituteName || award.institute || "")}</span></span>`;
  }

  function savedActionButtons(row) {
    const steps = NEXT_STEPS[row.status] || [];
    const reuse = row && row.type === "membership"
      ? `<button class="appx-text-btn" data-action="saved-reuse" data-id="${esc(row.id)}">Reuse exam profile</button>`
      : "";
    if (!steps.length) return `<span class="appx-muted">final</span>${reuse}`;
    return `<div class="appx-actions">${steps.map(([next, label]) => `<button class="appx-btn secondary" data-action="saved-status" data-id="${esc(row.id)}" data-next="${esc(next)}">${esc(label)}</button>`).join("")}<button class="appx-text-btn" data-action="saved-pdf" data-id="${esc(row.id)}">PDF</button>${row.pdf && row.pdf.url ? `<a class="appx-text-btn" href="${esc(row.pdf.url)}" target="_blank" rel="noopener">Saved PDF</a>` : `<button class="appx-text-btn" data-action="saved-pdf-store" data-id="${esc(row.id)}">Store PDF</button>`}<button class="appx-text-btn" data-action="saved-history" data-id="${esc(row.id)}">History</button>${reuse}</div>`;
  }

  /* one record, as the paper-like sheet the staff reads. The shape follows the
     printed application the office already uses — applicant, education, then the
     examination — and the staff can decide from here without going back to the
     list: approve, reject, or ask for a correction. */
  function sheetField(label, value) {
    const text = String(value == null ? "" : value).trim();
    return `<div class="appx-sheet-field"><span>${esc(label)}</span><b>${esc(text || "—")}</b></div>`;
  }

  function sheetSection(title, fields) {
    const filled = fields.filter(([, value]) => String(value == null ? "" : value).trim());
    if (!filled.length) return "";
    return `<h3 class="appx-sheet-section">${esc(title)}</h3><div class="appx-sheet-grid">${filled.map(([label, value]) => sheetField(label, value)).join("")}</div>`;
  }

  const DECISION_LABELS = {
    approved: "Approve",
    rejected: "Reject",
    needs_correction: "Request corrections",
    reopened: "Reopen",
    submitted: "Mark resubmitted",
    invite_ready: "Mark started"
  };

  /* ---------- the courier export ----------
     The J&T export has one row per parcel: Barcode, Tracking No, Sender, Recipient
     Name, Recipient Phone, Recipient Address. A row is matched to a membership by
     the recipient's whole name — every token, in any order — so "CRUZ, ANA MARIA"
     finds "Ana Maria Cruz" and nothing is guessed. A row that matches no record, or
     more than one, is listed and left alone. */
  const COURIER_HEADERS = {
    barcode: ["barcode"],
    trackingNumber: ["trackingno", "trackingnumber", "tracking", "waybill", "waybillno", "awb"],
    sender: ["sender", "sendername", "shipper"],
    recipientName: ["recipientname", "consigneename", "receivername", "receiver", "recipient"],
    recipientPhone: ["recipientphone", "recipientcontact", "receiverphone", "phone", "contactnumber"],
    recipientAddress: ["recipientaddress", "receiveraddress", "deliveryaddress", "address"]
  };

  function mapCourierRows(rows) {
    if (!rows || rows.length < 2) throw new Error("The export needs a header row and at least one parcel.");
    /* The courier portal sometimes exports a title or a printed-at line above the
       headings. The header row is the first row that names a parcel column. */
    const looksLikeHeader = row => {
      const cells = row.map(normalizeHeader);
      return cells.some(cell => ["trackingno", "trackingnumber", "barcode", "recipientname", "consigneename"].includes(cell));
    };
    const headerIndex = rows.slice(0, 8).findIndex(looksLikeHeader);
    if (headerIndex < 0) throw new Error("No heading row with Tracking No or Recipient Name was found in this file.");
    const headers = rows[headerIndex].map(normalizeHeader);
    const columns = {};
    for (const [key, names] of Object.entries(COURIER_HEADERS)) columns[key] = headers.findIndex(header => names.includes(header));
    /* J&T prints the number in the barcode column as well, so either one is
       enough to identify the parcel. */
    const missing = ["trackingNumber", "recipientName"]
      .filter(key => columns[key] < 0 && !(key === "trackingNumber" && columns.barcode >= 0));
    if (missing.length) {
      throw new Error(`The export has no ${missing.map(key => (key === "trackingNumber" ? "Tracking No" : "Recipient Name")).join(" or ")} column. Upload the J&T export as it was downloaded.`);
    }
    return rows.slice(headerIndex + 1)
      .filter(row => row.some(value => String(value || "").trim()))
      .map(row => {
        const item = {};
        for (const [key, index] of Object.entries(columns)) item[key] = index < 0 ? "" : String(row[index] || "").trim();
        if (!item.trackingNumber) item.trackingNumber = item.barcode;
        /* A parcel with no number yet is kept and shown, so the office sees that
           it was in the export and was left alone — only J&T can issue the number. */
        if (!item.trackingNumber) item.missingTracking = true;
        return item;
      });
  }

  function nameTokens(value) {
    return String(value || "").toUpperCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Z\s]/g, " ").split(/\s+/).filter(token => token.length > 1);
  }

  function sameName(left, right) {
    const a = nameTokens(left).sort().join(" ");
    const b = nameTokens(right).sort().join(" ");
    return Boolean(a) && a === b;
  }

  function matchCourierRows(parsed) {
    const records = (saved.membership || []).filter(row => ["approved", "shipped"].includes(String(row.status || "")));
    return parsed.map(row => {
      const full = record => [record.firstName, record.middleName, record.lastName].filter(Boolean).join(" ");
      if (row.missingTracking) {
        return { ...row, recordId: "", recordName: "", recordProgram: "", recordStatus: "", why: "the export has no tracking number for this parcel" };
      }
      const hits = records.filter(record => sameName(row.recipientName, full(record)));
      const match = hits.length === 1 ? hits[0] : null;
      return {
        ...row,
        recordId: match ? match.id : "",
        recordName: match ? full(match) : "",
        recordProgram: match ? `${match.program || ""}${match.batch ? ` · ${match.batch}` : ""}` : "",
        recordStatus: match ? String(match.status || "") : "",
        why: match ? "" : hits.length ? "more than one membership carries that name" : "no approved membership with that name"
      };
    });
  }

  function postagePanel() {
    if (saved.state !== "on") return "";
    const matched = jtPreview.filter(row => row.recordId);
    const unmatched = jtPreview.filter(row => !row.recordId);
    return `<div class="appx-postage">
      <div class="appx-panel-head"><div><h2>Courier export</h2><p>Upload the J&amp;T export for the parcels that left the office. One row per parcel: Barcode, Tracking No, Sender, Recipient Name, Recipient Phone, Recipient Address.</p></div><div class="appx-actions"><label class="appx-btn primary" for="jtFile">Upload</label><input id="jtFile" type="file" accept=".xlsx,.csv" hidden></div></div>
      <div class="appx-upload-hint">A row is matched by the recipient's whole name. Nothing is written until you press the button below, and only an approved or shipped membership is touched.</div>
      <div id="jtMessage" aria-live="polite"></div>
      ${jtPreview.length ? `<div class="appx-import-footer"><span>${jtPreview.length} parcel(s) read · ${matched.length} matched · ${unmatched.length} left alone${jtPreview.some(row => row.missingTracking) ? ` · ${jtPreview.filter(row => row.missingTracking).length} with no tracking number` : ""}.</span><button class="appx-btn primary" data-action="jt-write"${matched.length ? "" : " disabled"}>Write ${matched.length} tracking number(s)</button><button class="appx-btn secondary" data-action="jt-clear">Clear</button></div>
      <div class="appx-table-wrap"><table class="appx-table"><thead><tr><th>Recipient</th><th>Tracking no.</th><th>Membership</th><th>Address on the export</th><th>Match</th></tr></thead><tbody>${jtPreview.map(row => `<tr><td><strong>${esc(row.recipientName || "—")}</strong><small>${esc(row.recipientPhone || "")}</small></td><td>${row.missingTracking ? `<span class="appx-muted">no number in the export</span>` : esc(row.trackingNumber)}${row.barcode && row.barcode !== row.trackingNumber ? `<small>barcode ${esc(row.barcode)}</small>` : ""}</td><td>${row.recordId ? `${esc(row.recordName)}<small>${esc(row.recordProgram)} · ${esc(row.recordStatus)}</small>` : "—"}</td><td><small>${esc(row.recipientAddress || "—")}</small></td><td><span class="appx-status ${row.recordId ? "success" : "warning"}">${row.recordId ? "MATCHED" : "NOT WRITTEN"}</span>${row.why ? `<small>${esc(row.why)}</small>` : ""}</td></tr>`).join("")}</tbody></table></div>` : ""}
    </div>`;
  }

  /* The office writes the tracking notice itself: a subject and a body with
     {{placeholders}}. The default is already the wording the office asked for —
     the number, then "You may track this package here" and the track-and-trace
     page — and can be changed without a deployment. */
  function trackingTemplatePanel() {
    if (saved.state !== "on") {
      return `<div class="appx-template"><div class="appx-panel-head"><div><h2>Tracking e-mail</h2><p>The words the member receives with the tracking number. Available once the records API is on.</p></div></div></div>`;
    }
    const placeholders = trackingForm.placeholders.length
      ? trackingForm.placeholders
      : [{ key: "member", about: "the member's full name" }, { key: "tracking", about: "the tracking number" }, { key: "link", about: "the courier's track-and-trace page" }];
    return `<div class="appx-template">
      <div class="appx-panel-head"><div><h2>Tracking e-mail</h2><p>What the member reads when the parcel is on its way: the tracking number, and the courier's track-and-trace page. Saved on the server, so it survives a deployment.</p></div><div class="appx-actions"><button class="appx-btn secondary" data-action="tmpl-default">Insert the default wording</button><button class="appx-btn primary" data-action="tmpl-save"${trackingForm.state === "loading" ? " disabled" : ""}>Save the template</button></div></div>
      <div class="appx-upload-hint">Placeholders: ${placeholders.map(item => `<code>{{${esc(item.key)}}}</code>`).join(" ")}. A line whose placeholder has no value is left out of the letter, never printed half finished.</div>
      <div id="tmplMessage" aria-live="polite">${trackingForm.message || ""}</div>
      <label class="appx-template-field"><span>Subject</span><input data-tmpl="subject" value="${esc(trackingForm.subject)}" placeholder="Your ACTI membership card is on its way"></label>
      <label class="appx-template-field"><span>Body</span><textarea data-tmpl="body" rows="12">${esc(trackingForm.body)}</textarea></label>
      ${trackingForm.preview ? `<div class="appx-template-preview"><b>Preview with a sample member</b><div>${esc(trackingForm.preview.subject)}</div><pre>${esc(trackingForm.preview.text)}</pre>${trackingForm.preview.link ? `<small>Track link: ${esc(trackingForm.preview.link)}</small>` : ""}</div>` : ""}
    </div>`;
  }

  /* A membership card leaves the office through a courier. The courier and the
     tracking number are kept on the record, so "where is my ID?" is answered from
     the record and not from a spreadsheet beside it. This module never sends
     e-mail: "tracking sent" is the office's own note that it went out. */
  const SHIP_COURIERS = ["J&T", "LBC", "Lalamove", "2GO", "DHL", "Philpost", "Pickup", "Other"];

  function shippingBlock(record) {
    const status = String((record && record.status) || "");
    if (status !== "approved" && status !== "shipped") return "";
    const ship = record && record.shipping && typeof record.shipping === "object" ? record.shipping : {};
    const lines = [
      ["Courier", ship.courier],
      ["Tracking no.", ship.trackingNumber],
      ["Handed over", ship.shippedAt ? String(ship.shippedAt).slice(0, 10) : ""],
      ["Membership no.", record.membershipNumber],
      ["E-mailed", ship.emailedAt ? `${String(ship.emailedAt).slice(0, 10)} · ${record.email || ""}` : ""]
    ].filter(pair => pair[1]);
    const needsMail = status === "shipped" && Boolean(ship.trackingNumber) && !ship.emailedAt;
    const waitingForNumber = status === "shipped" && !ship.trackingNumber;
    return `<div class="appx-sheet-ship">
      <h3 class="appx-sheet-section">${status === "shipped" ? "Postage" : "Hand the card to a courier"}</h3>
      ${lines.length
        ? `<dl class="appx-sheet-ship-list">${lines.map(pair => `<div><dt>${esc(pair[0])}</dt><dd>${esc(pair[1])}</dd></div>`).join("")}</dl>`
        : `<p class="appx-muted">${status === "shipped" ? "No courier details were recorded on this record yet." : "The card is printed and ready. Record the courier and the tracking number here and the member is told by e-mail, once."}</p>`}
      ${ship.emailError ? `<div class="appx-alert warning">The e-mail did not go out: ${esc(ship.emailError)}</div>` : ""}
      ${waitingForNumber ? `<div class="appx-alert warning">No tracking number yet. Only the courier issues one — leave this record as it is, and when J&amp;T gives the number, write it here and the member is e-mailed at once.</div>` : ""}
      <div class="appx-sheet-ship-form">
        <label>Courier<select data-ship-courier>${["", ...SHIP_COURIERS].map(name => `<option value="${esc(name)}"${ship.courier === name ? " selected" : ""}>${esc(name || "Choose a courier")}</option>`).join("")}</select></label>
        <label>Tracking no.<input data-ship-tracking value="${esc(ship.trackingNumber || "")}" placeholder="e.g. JT0012345678" autocomplete="off"></label>
        <label>Membership no.<input data-ship-membership value="${esc(record.membershipNumber || "")}" placeholder="from the institute" autocomplete="off"></label>
      </div>
      <div class="appx-sheet-ship-actions">
        <button class="appx-btn primary" data-sheet-ship>${status === "shipped" ? "Save courier details" : "Mark shipped & e-mail the tracking"}</button>
        ${needsMail ? `<button class="appx-btn secondary" data-sheet-mail>Send the tracking e-mail</button>` : ""}
        <small>One e-mail, to the address on the record, when the tracking number is written. Nothing is sent twice.</small>
      </div>
    </div>`;
  }

  function historySheet(record) {
    const rows = Array.isArray(record && record.history) ? record.history : [];
    const lines = rows.map(entry => `<tr><td>${esc(entry.at || "")}</td><td>${esc(String(entry.from || "").replace(/_/g, " "))} → ${esc(String(entry.to || "").replace(/_/g, " "))}</td><td>${esc(entry.note || "—")}<small>${esc(entry.by || "")}</small></td></tr>`).join("");
    const membership = record && record.type === "membership";
    const name = [record && record.firstName, record && record.middleName, record && record.lastName].filter(Boolean).join(" ") || "Application";
    const correction = record && record.nameCorrection && record.nameCorrection.status === "pending"
      ? `<div class="appx-sheet-flag">Name correction waiting: ${esc([record.nameCorrection.firstName, record.nameCorrection.middleName, record.nameCorrection.lastName].filter(Boolean).join(" "))}${record.nameCorrection.reason ? ` — ${esc(record.nameCorrection.reason)}` : ""}</div>`
      : "";
    const steps = NEXT_STEPS[record && record.status] || [];
    const decisions = steps.length
      ? `<div class="appx-sheet-decide"><label class="appx-sheet-note">Note for the record (a rejection needs one)<textarea data-sheet-note rows="2" placeholder="Why is this the decision?"></textarea></label><div class="appx-actions">${steps.map(([next]) => `<button class="appx-btn ${next === "approved" ? "primary" : "secondary"}" data-sheet-next="${esc(next)}" data-id="${esc(record.id)}">${esc(DECISION_LABELS[next] || next)}</button>`).join("")}</div></div>`
      : `<div class="appx-sheet-final">This record is final at <b>${esc(String((record && record.status) || "").replace(/_/g, " "))}</b>; it cannot move again.</div>`;
    return `<div class="appx-modal" role="dialog" aria-modal="true"><header><div><small>SAVED RECORD · SERVER COPY</small><h2>${esc(name)}</h2></div><button aria-label="Close" class="appx-close">×</button></header><div class="appx-pdf-sheet appx-sheet">
      <div class="appx-sheet-head">
        <img src="/assets/acti-logo.png" alt="ACTI seal" class="appx-sheet-logo" width="54" height="54">
        <div class="appx-sheet-id">
          <span class="appx-pdf-brand">ACTI · Control Center</span>
          <h1>${esc(String((record && record.type) || "").toUpperCase())} APPLICATION</h1>
          <small>Accounting Certification &amp; Training Institute · record ${esc((record && record.id) || "—")}</small>
        </div>
        <span class="appx-status ${statusClass(record && record.status)}">${esc(String((record && record.status) || "").replace(/_/g, " "))}</span>
      </div>
      ${correction}
      ${sheetSection("Applicant", [
        ["Name", name],
        ["Date of birth", record.dateOfBirth],
        ["Gender", record.gender],
        ["Civil status", record.civilStatus],
        ["Mobile number", record.contact],
        ["Personal e-mail", record.email],
        ["Home address", record.homeAddress]
      ])}
      ${sheetSection("Educational background", [
        ["School / university", record.school],
        ["Course", record.course],
        ["School address", record.schoolAddress],
        ["Year graduated", record.yearGraduated]
      ])}
      ${membership ? `<div class="appx-sheet-award">${awardingSeal(record)}<span><small>Awarding institute</small><b>${esc((record.awarding && (record.awarding.instituteName || record.awarding.institute)) || "—")}</b></span></div>` : ""}
      ${sheetSection(membership ? "Membership" : "Examination", membership ? [
        ["Program", record.program],
        ["Batch", record.batch],
        ["Verified result", record.result ? `${record.result}${resultSourceNote(record)}` : "PASSED"],
        ["Certificate no.", record.certificateNumber],
        ["Note", record.note]
      ] : [
        ["Program", record.program],
        ["Batch", record.batch],
        ["Eligibility", record.eligibility],
        ["Exam date", record.examDate],
        ["Note", record.note]
      ])}
      <h3 class="appx-sheet-section">History</h3>${rows.length ? `<div class="appx-table-wrap"><table class="appx-table"><thead><tr><th>When</th><th>Change</th><th>Note</th></tr></thead><tbody>${lines}</tbody></table></div>` : `<div class="appx-empty"><b>No change yet</b><span>The record was saved and has not moved.</span></div>`}
      ${membership ? shippingBlock(record) : ""}
      ${decisions}
      <footer>Saved by the Control Center API · prototype record, not an official ACTI form</footer></div>
    <div class="appx-modal-actions"><div id="sheetMessage" aria-live="polite" class="appx-sheet-message"></div><button class="appx-btn secondary appx-close">Close</button><button class="appx-btn primary appx-print">Print / Save as PDF</button></div></div>`;
  }

  /* The sheet is a dialog, so its decision buttons are bound here and not by the
     page: the list redraws underneath when a decision is saved. */
  async function openSavedRecord(area, id, el) {
    const record = await readApplication(id);
    if (!record) return;
    const modal = document.createElement("div");
    modal.className = "appx-modal-backdrop";
    modal.innerHTML = historySheet(record);
    mountAppxModal(modal);
    const say = html => {
      const box = modal.querySelector("#sheetMessage");
      if (box) box.innerHTML = html;
    };
    const fieldValue = selector => {
      const field = modal.querySelector(selector);
      return field ? String(field.value || "").trim() : "";
    };
    /* What the office should read after a save: the write, then the e-mail. */
    const mailLine = emailed => {
      if (!emailed) return "";
      return emailed.ok
        ? `<div class="appx-alert success">The tracking was e-mailed to ${esc(emailed.to || record.email || "the member")}.</div>`
        : `<div class="appx-alert warning">The tracking is saved, but the e-mail did not go out: ${esc(emailed.error || "unknown reason")}</div>`;
    };

    const shipButton = modal.querySelector("[data-sheet-ship]");
    if (shipButton) shipButton.addEventListener("click", async () => {
      const courier = fieldValue("[data-ship-courier]");
      const trackingNumber = fieldValue("[data-ship-tracking]");
      const membershipNumber = fieldValue("[data-ship-membership]");
      const unchangedNumber = String(record.membershipNumber || "") === membershipNumber;
      if (!courier && !trackingNumber && unchangedNumber) {
        say(`<div class="appx-alert warning">Choose the courier, write the tracking number, or record the membership number.</div>`);
        return;
      }
      shipButton.disabled = true;
      /* An approved card moves to "shipped" by the same call — and the server
         e-mails the tracking once; a record already shipped only has its details
         corrected. */
      /* Only what the staff actually changed is sent: an untouched box must not
         overwrite what is on the record. */
      const extra = {};
      if (courier || trackingNumber) extra.shipping = { courier, trackingNumber };
      if (!unchangedNumber && membershipNumber) extra.membershipNumber = membershipNumber;
      const result = await changeApplicationStatus(id, record.status === "approved" && trackingNumber ? "shipped" : "", "", extra);
      if (!result.ok) {
        say(`<div class="appx-alert warning">${esc(result.error)}</div>`);
        shipButton.disabled = false;
        return;
      }
      if (result.emailed && !result.emailed.ok) {
        say(mailLine(result.emailed));
        shipButton.disabled = false;
        await mountWithRecords(area, el, recordApi);
        return;
      }
      modal.remove();
      document.body.classList.remove("appx-modal-open");
      await mountWithRecords(area, el, recordApi);
      showSavedMessage(el, result, [
        record.status === "approved"
          ? `${record.email || "The card"} is on its way${trackingNumber ? ` · ${trackingNumber}` : ""}.`
          : `Courier details updated for ${record.email || "the record"}.`,
        result.emailed && result.emailed.ok ? `Tracking e-mailed to ${result.emailed.to || record.email}.` : ""
      ].filter(Boolean).join(" "));
    });

    const mailButton = modal.querySelector("[data-sheet-mail]");
    if (mailButton) mailButton.addEventListener("click", async () => {
      mailButton.disabled = true;
      const result = await changeApplicationStatus(id, "", "", { sendTracking: true });
      if (!result.ok) {
        say(`<div class="appx-alert warning">${esc(result.error)}</div>`);
        mailButton.disabled = false;
        return;
      }
      if (!result.emailed || !result.emailed.ok) {
        say(mailLine(result.emailed || { ok: false, error: "The server did not report a send" }));
        mailButton.disabled = false;
        return;
      }
      modal.remove();
      document.body.classList.remove("appx-modal-open");
      await mountWithRecords(area, el, recordApi);
      showSavedMessage(el, result, `Tracking e-mailed to ${result.emailed.to || record.email}.`);
    });

    Array.prototype.forEach.call(modal.querySelectorAll("[data-sheet-next]") || [], button => {
      button.addEventListener("click", async () => {
        const next = button.getAttribute("data-sheet-next");
        const noteField = modal.querySelector("[data-sheet-note]");
        const note = String((noteField && noteField.value) || "").trim();
        if (next === "rejected" && !note) {
          say(`<div class="appx-alert warning">Write why it is rejected: the note is kept with the record.</div>`);
          return;
        }
        button.disabled = true;
        const result = await changeApplicationStatus(id, next, note);
        if (!result.ok) {
          say(`<div class="appx-alert warning">${esc(result.error)}</div>`);
          button.disabled = false;
          return;
        }
        modal.remove();
        document.body.classList.remove("appx-modal-open");
        await mountWithRecords(area, el, recordApi);
        showSavedMessage(el, result, `${record.email || "The record"} is now ${String(next).replace(/_/g, " ")}.`);
      });
    });
  }

  /* ---------- the student session ----------
     The office gives the student a claim code; the code is traded here for a
     token that reaches only that student's records. The token lives in
     sessionStorage, so closing the tab ends it. */
  const STUDENT_STORE_KEY = "acti.student.session";
  let studentSession = readStudentSession();

  function readStudentSession() {
    try {
      const raw = typeof sessionStorage === "undefined" ? null : sessionStorage.getItem(STUDENT_STORE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && parsed.token && parsed.email && (!parsed.expiresAt || Date.parse(parsed.expiresAt) > Date.now())) return parsed;
    } catch (_) {}
    return null;
  }

  function writeStudentSession(value) {
    studentSession = value;
    try {
      if (typeof sessionStorage === "undefined") return;
      if (value) sessionStorage.setItem(STUDENT_STORE_KEY, JSON.stringify(value));
      else sessionStorage.removeItem(STUDENT_STORE_KEY);
    } catch (_) {}
  }

  function studentCorrectionText(record) {
    const correction = record && record.nameCorrection;
    if (!correction) return "None";
    const names = [correction.firstName, correction.middleName, correction.lastName].filter(Boolean).join(" ");
    return `${names} · ${String(correction.status || "").toUpperCase()}`;
  }

  function studentRecordRows(area) {
    const rows = (studentSession && Array.isArray(studentSession.applications) ? studentSession.applications : [])
      .filter(row => row && (!area || row.type === area));
    if (!rows.length) {
      return `<div class="appx-empty"><div class="appx-empty-icon">◻</div><b>No saved application for this e-mail</b><span>The session is real, but this account has no ${area} record in the API yet.</span></div>`;
    }
    return `<div class="appx-table-wrap"><table class="appx-table"><thead><tr><th>Record</th><th>Status</th><th>Name correction</th><th>Ask for a correction</th></tr></thead><tbody>${rows.map(row => `<tr>
      <td><strong>${esc(row.program || "—")}</strong><small>${esc(row.batch || "—")}</small><small>${esc(row.id)}</small></td>
      <td><span class="appx-status ${statusClass(row.status)}">${esc(String(row.status || "").replace(/_/g, " "))}</span>${documentChips(row)}</td>
      <td>${esc(studentCorrectionText(row))}</td>
      <td class="appx-ask-cell"><input data-student-first="${esc(row.id)}" value="${esc(row.firstName || "")}" aria-label="First name"><input data-student-middle="${esc(row.id)}" value="${esc(row.middleName || "")}" aria-label="Middle name"><input data-student-last="${esc(row.id)}" value="${esc(row.lastName || "")}" aria-label="Last name"><input data-student-reason="${esc(row.id)}" placeholder="Why is the name wrong?" aria-label="Reason"><button class="appx-text-btn" data-action="student-ask" data-id="${esc(row.id)}">Send request</button></td>
    </tr>`).join("")}</tbody></table></div>`;
  }

  /* Shown inside the Student view only. It says what it is: a prototype
     session backed by a code from the office, not a student portal login. */
  function studentAuthPanel(area) {
    const signedIn = !!(studentSession && studentSession.email);
    const body = signedIn
      ? `<div class="appx-session-line"><div><b>${esc(studentSession.email)}</b><span>Session ends ${esc(String(studentSession.expiresAt || "—").replace("T", " ").slice(0, 16))}</span></div><div><button class="appx-text-btn" data-action="student-refresh">Refresh my records</button><button class="appx-btn secondary" data-action="student-signout">Sign out</button></div></div>${studentRecordRows(area)}`
      : `<div class="appx-form-grid"><label>E-mail on your application<input id="studentSignInEmail" type="email" placeholder="you@example.invalid" autocomplete="username"></label><label>Claim code from the office<input id="studentSignInCode" placeholder="ABCD-EFGH" autocomplete="one-time-code"></label></div><div class="appx-form-actions"><button class="appx-btn primary" data-action="student-signin">Sign in</button><span class="appx-muted">No password, and nothing is e-mailed in this prototype.</span></div>`;
    return `<section class="appx-panel appx-student-auth"><div class="appx-panel-head"><div><h2>Student sign-in</h2><p>Prototype session: the office gives you a claim code with your saved record. It only opens your own application and only lets you ask for a name correction.</p></div><span class="appx-pill">${signedIn ? "SIGNED IN" : "PROTOTYPE AUTH"}</span></div><div id="studentAuthMessage" aria-live="polite"></div>${body}</section>`;
  }

  /* A student error is not a staff error: a 401 here means the code or the
     session is wrong, not that an admin cookie is missing. */
  function studentFailure(error) {
    const status = error && error.status;
    const message = String((error && error.message) || error || "Unknown error");
    if (status === 501) return "The records API is switched off in this deployment (EXAM_MEMBERSHIP_API).";
    if (status === 503) return message;
    if (status === 429) return message;
    if (status === 403) return message;
    return message;
  }

  /* One handler for both modules: the panel is the same, the record type is not. */
  async function handleStudentAction(area, action, button, el) {
    const message = el.querySelector("#studentAuthMessage");
    const say = (ok, text) => { if (message) message.innerHTML = `<div class="appx-alert ${ok ? "success" : "warning"}">${esc(text)}</div>`; };

    if (action === "student-signin") {
      if (!recordApi || typeof recordApi.studentSignIn !== "function") {
        say(false, "Student sign-in is switched off in this deployment (the records API is not loaded).");
        return true;
      }
      const emailInput = el.querySelector("#studentSignInEmail");
      const codeInput = el.querySelector("#studentSignInCode");
      const email = String((emailInput && emailInput.value) || "").trim();
      const code = String((codeInput && codeInput.value) || "").trim();
      if (!email || !code) { say(false, "Type the e-mail on your application and the claim code."); return true; }
      try {
        const res = await recordApi.studentSignIn(email, code);
        writeStudentSession({ token: res.token, email: res.email, expiresAt: res.expiresAt, applications: res.applications || [] });
        await mountWithRecords(area, el, recordApi);
        const after = el.querySelector("#studentAuthMessage");
        if (after) after.innerHTML = `<div class="appx-alert success">Signed in as ${esc(res.email)}. Only your own records are shown.</div>`;
      } catch (error) {
        say(false, studentFailure(error));
      }
      return true;
    }

    if (action === "student-signout") {
      writeStudentSession(null);
      await mountWithRecords(area, el, recordApi);
      return true;
    }

    if (action === "student-refresh") {
      if (!studentSession) { say(false, "Sign in again."); return true; }
      try {
        const res = await recordApi.studentApplications(studentSession.token);
        writeStudentSession({ ...studentSession, applications: res.applications || [] });
        await mountWithRecords(area, el, recordApi);
        const after = el.querySelector("#studentAuthMessage");
        if (after) after.innerHTML = `<div class="appx-alert success">${(res.applications || []).length} record(s) read with your session.</div>`;
      } catch (error) {
        if (error && error.status === 401) writeStudentSession(null);
        say(false, studentFailure(error));
      }
      return true;
    }

    if (action === "student-ask") {
      if (!studentSession) { say(false, "Sign in again."); return true; }
      const id = button.getAttribute("data-id");
      const value = name => String((el.querySelector(`[data-student-${name}="${id}"]`) || {}).value || "").trim();
      const nameCorrection = {
        firstName: value("first"),
        middleName: value("middle"),
        lastName: value("last"),
        reason: value("reason")
      };
      try {
        const res = await recordApi.studentAskCorrection(studentSession.token, id, nameCorrection);
        const refreshed = await recordApi.studentApplications(studentSession.token);
        writeStudentSession({ ...studentSession, applications: refreshed.applications || [] });
        await mountWithRecords(area, el, recordApi);
        const after = el.querySelector("#studentAuthMessage");
        if (after) {
          after.innerHTML = `<div class="appx-alert success">Sent: ${esc([nameCorrection.firstName, nameCorrection.middleName, nameCorrection.lastName].filter(Boolean).join(" "))}. The staff still decides; your verified result and status do not change.</div>`;
        }
        return res ? true : true;
      } catch (error) {
        say(false, studentFailure(error));
      }
      return true;
    }

    return false;
  }

  /* ---------- the PDF of one record ----------
     js/pdf.js (MiniPDF) is loaded before this file on the dashboard, and is
     required directly by the tests. The type is Helvetica: a core PDF font, so
     the file opens anywhere without embedding Poppins. */
  const PDF_TEAL = [0.055, 0.565, 0.635];
  const PDF_GRAY = [0.38, 0.47, 0.51];

  function pdfWriter() {
    if (bundledPdfWriter) return bundledPdfWriter;
    if (typeof MiniPDF !== "undefined" && MiniPDF) return MiniPDF;
    if (typeof window !== "undefined" && window.MiniPDF) return window.MiniPDF;
    return null;
  }

  function pdfFileName(record) {
    const type = String((record && record.type) || "application").toUpperCase();
    const id = String((record && record.id) || "").replace(/[^A-Za-z0-9_-]/g, "") || "record";
    return `ACTI-${type}-${id}.pdf`;
  }

  function buildApplicationPdf(record) {
    const Writer = pdfWriter();
    if (!Writer) throw new Error("The PDF writer (js/pdf.js) is not loaded on this page.");
    const row = record || {};
    const membership = row.type === "membership";
    const title = membership ? "MEMBERSHIP APPLICATION" : "EXAM APPLICATION";
    const name = [row.firstName, row.middleName, row.lastName].filter(Boolean).join(" ") || "Applicant";
    const doc = new Writer({
      width: 595.28, height: 841.89, margin: 48,
      title: `ACTI ${title} · ${name}`,
      author: "ACTI Control Center",
      subject: `${row.program || ""} ${row.batch || ""}`.trim()
    });
    const body = doc.pageWidth - doc.margin * 2;
    doc.footerText = "ACTI Control Center · prototype record · not an official ACTI form";

    doc.text("ACTI · APPLICATION RECORD", doc.margin, doc.y, { size: 7.5, bold: true, color: PDF_TEAL });
    doc.y += 13;
    doc.heading(title, { size: 16, spaceBefore: 0, keep: 10 });
    doc.paragraph(`${row.program || "—"} · ${row.batch || "—"}`, doc.margin, undefined, body, { size: 9, color: PDF_GRAY });
    doc.y += 4;
    doc.cards([
      { label: "Status", value: String(row.status || "—").replace(/_/g, " ") },
      { label: membership ? "Verified result" : "Exam date", value: membership ? (row.result || "PASSED") : (formatIsoDate(row.examDate) || "—") },
      { label: "Record", value: row.id || "—" }
    ], { width: body });

    const rows = [];
    const push = (label, value) => { const text = String(value == null ? "" : value).trim(); if (text) rows.push([label, text]); };
    push("Name", name);
    push("E-mail", row.email);
    if (membership) push("Certificate no.", row.certificateNumber);
    else push("Eligibility / professional title", row.eligibility);
    push("Date of birth", formatIsoDate(row.dateOfBirth));
    push("Gender · civil status", [row.gender, row.civilStatus].filter(Boolean).join(" · "));
    push("Mobile number", row.contact);
    push("Home address", row.homeAddress);
    push("Shipping address", row.shippingAddress);
    push("University / college", row.school);
    push("School address", row.schoolAddress);
    push("Course · year graduated", [row.course, row.yearGraduated].filter(Boolean).join(" · "));
    push("Note", row.note);

    doc.heading("Applicant", { size: 9.5, color: PDF_TEAL });
    doc.table({
      columns: [{ title: "Field", width: 168 }, { title: "Value" }],
      rows, x: doc.margin, width: body, fontSize: 8.5, padding: 5
    });

    if (row.nameCorrection) {
      const correction = row.nameCorrection;
      doc.heading("Name correction", { size: 9.5, color: PDF_TEAL });
      doc.paragraph(
        `${[correction.firstName, correction.middleName, correction.lastName].filter(Boolean).join(" ")} · ${String(correction.status || "").toUpperCase()}${correction.reason ? ` · “${correction.reason}”` : ""}`,
        doc.margin, undefined, body, { size: 8.5 }
      );
    }

    doc.heading(membership ? "Declaration" : "Certification & consent", { size: 9.5, color: PDF_TEAL });
    doc.paragraph(
      membership
        ? "The verified result, program, batch and certificate number above come from the official Phase 2 result and are locked. Only the name on the membership record may be corrected, and only by the staff."
        : "I hereby certify that the information and statements in this application, including supporting documents submitted, are true and correct to the best of my knowledge. The signature I submit may be used on my Membership ID if I pass the exam.",
      doc.margin, undefined, body, { size: 8.5 }
    );

    const history = Array.isArray(row.history) ? row.history : [];
    doc.heading("History", { size: 9.5, color: PDF_TEAL });
    doc.table({
      columns: [{ title: "When", width: 118 }, { title: "Change", width: 132 }, { title: "Note · by" }],
      rows: history.map(entry => [
        String(entry.at || "").replace("T", " ").slice(0, 16),
        `${String(entry.from || "").replace(/_/g, " ")} -> ${String(entry.to || "").replace(/_/g, " ")}`,
        `${entry.note || "—"}${entry.by ? ` · ${entry.by}` : ""}`
      ]),
      emptyText: "Saved and not moved yet.",
      x: doc.margin, width: body, fontSize: 8, padding: 5, maxLines: 4
    });

    return doc.output();
  }

  /* The browser download; in the tests the bytes are returned and nothing else
     happens because there is no document. */
  function downloadApplicationPdf(record) {
    const bytes = buildApplicationPdf(record);
    if (typeof document === "undefined" || typeof Blob === "undefined" || typeof URL === "undefined" || !URL.createObjectURL) return bytes;
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = pdfFileName(record);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_) {} }, 4000);
    return bytes;
  }

  /* base64 without a dependency: chunked so a large file does not blow the
     argument list of String.fromCharCode. */
  function pdfBase64(bytes) {
    const source = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < source.length; i += chunk) {
      binary += String.fromCharCode.apply(null, source.subarray(i, i + chunk));
    }
    if (typeof btoa === "function") return btoa(binary);
    if (typeof Buffer !== "undefined") return Buffer.from(source).toString("base64");
    throw new Error("This page cannot encode the PDF.");
  }

  /* Stores the PDF of a record and keeps the link on it. The server decides
     where: without APPLICATIONS_DRIVE_FOLDER_ID it answers 503 and nothing is
     written, which is what the message under the table shows. */
  async function storeRecordPdf(id) {
    if (!recordApi || typeof recordApi.uploadApplicationPdf !== "function") {
      return { ok: false, error: "The records API is switched off in this deployment (EXAM_MEMBERSHIP_API)." };
    }
    const record = await readApplication(id);
    if (!record) return { ok: false, error: "The record could not be read." };
    let bytes;
    try { bytes = buildApplicationPdf(record); }
    catch (error) { return { ok: false, error: String((error && error.message) || error) }; }
    try {
      const res = await recordApi.uploadApplicationPdf(id, pdfBase64(bytes), pdfFileName(record));
      return { ok: true, pdf: (res && res.pdf) || null, size: bytes.length };
    } catch (error) {
      return { ok: false, error: recordFailure(error), status: error && error.status };
    }
  }

  async function readApplication(id) {
    if (!recordApi || typeof recordApi.application !== "function") return null;
    try {
      const res = await recordApi.application(id);
      return (res && res.application) || null;
    } catch (_) { return null; }
  }

  function showSavedMessage(el, result, okText) {
    const box = el.querySelector && el.querySelector("#savedRecordsMessage");
    if (!box) return;
    box.innerHTML = result && result.ok
      ? `<div class="appx-alert success">${esc(okText)}</div>`
      : `<div class="appx-alert warning">${esc((result && result.error) || "The change was not saved.")}</div>`;
  }

  /* Draws the screen, reads the saved records once, then draws again so the
     panel is current. The dashboard calls this; the standalone page does not. */
  async function mountWithRecords(area, el, client) {
    setRecordApi(client);
    const draw = () => (area === "membership" ? renderMembership(el) : renderExam(el));
    draw();
    await Promise.all([refreshSaved(true), refreshOffice(true)]);
    draw();
    return savedState();
  }

  function savedState() {
    return {
      state: saved.state,
      counts: { exam: saved.exam.length, membership: saved.membership.length },
      totals: { exam: saved.totals.exam, membership: saved.totals.membership },
      message: saved.message
    };
  }

  function savedRecordsPanel(area) {
    const rows = area === "membership" ? saved.membership : saved.exam;
    const total = (saved.totals && (area === "membership" ? saved.totals.membership : saved.totals.exam)) || rows.length;
    const label = area === "membership" ? "Membership" : "Exam";
    if (saved.state === "off") {
      return `<div class="appx-note appx-saved"><b>Saved records:</b> the records API is switched off in this deployment (<code>EXAM_MEMBERSHIP_API</code>), or this page has no staff session. Everything on this page is demo data kept in the browser.</div>`;
    }
    if (saved.state === "error") {
      return `<div class="appx-alert warning">Saved records could not be read: ${esc(saved.message)}</div>`;
    }
    if (saved.state !== "on") return "";
    if (!rows.length) {
      return `<div class="appx-empty appx-saved"><div class="appx-empty-icon">▤</div><b>No ${label.toLowerCase()} record saved yet</b><span>The API is on, but no application has been written to it. The demo rows above are not saved anywhere.</span></div>`;
    }
    const correctionCell = row => {
      const correction = row.nameCorrection;
      if (!correction) return `<span class="appx-muted">—</span>`;
      const name = esc([correction.firstName, correction.middleName, correction.lastName].filter(Boolean).join(" "));
      if (correction.status === "pending") {
        return `<span class="appx-status warning">PENDING</span><small>${name}</small><div class="appx-actions"><button class="appx-btn secondary" data-action="saved-correction" data-id="${esc(row.id)}" data-decision="approve">Approve</button><button class="appx-btn secondary" data-action="saved-correction" data-id="${esc(row.id)}" data-decision="reject">Reject</button></div>`;
      }
      return `<span class="appx-status ${correction.status === "approved" ? "success" : ""}">${esc(String(correction.status).toUpperCase())}</span><small>${name}</small>`;
    };
    const line = row => `<tr><td><strong>${esc([row.firstName, row.middleName, row.lastName].filter(Boolean).join(" "))}</strong><small>${esc(row.email)}</small></td><td>${esc(row.program)}<small>${esc(row.batch)}</small>${awardingLine(row)}</td><td><span class="appx-status ${statusClass(row.status)}">${esc(String(row.status || "").replace(/_/g, " "))}</span>${documentChips(row)}${resultChip(row)}${batchChip(row)}</td><td>${correctionCell(row)}</td><td>${savedActionButtons(row)}<input class="appx-row-note" data-note="${esc(row.id)}" placeholder="note (optional)" aria-label="Note for this change"></td><td>${esc(row.updatedAt || row.createdAt || "")}<small>${esc(row.id)}</small></td></tr>`;
    return `<div class="appx-saved"><div class="appx-panel-head"><div><h2>Saved ${label.toLowerCase()} records</h2><p>Read from <code>/api/applications</code> — the server copy, not the demo rows. A note typed beside a record travels with the change.</p></div><span class="appx-pill">${rows.length} SAVED${total > rows.length ? ` OF ${total}` : ""}</span></div><div class="appx-table-wrap"><table class="appx-table"><thead><tr><th>Student</th><th>Program / batch</th><th>Status</th><th>Name correction</th><th>Move</th><th>Updated</th></tr></thead><tbody>${rows.map(line).join("")}</tbody></table></div>${total > rows.length ? `<div class="appx-note"><b>Showing ${rows.length} of ${total}.</b> One list answer carries up to 500 records; narrow this list with the search box to reach the rest.</div>` : ""}<div id="savedRecordsMessage" aria-live="polite"></div></div>`;
  }

  function sampleMembershipPreview() {
    return PHASE2_DEMO_RESULTS.filter(row => row.result === "PASSED").map(row => ({ ...row, status: "Invite ready" }));
  }

  function filterBar(area, rows, shown) {
    const state = listFilter[area];
    const options = statusOptions(rows)
      .map(name => `<option value="${esc(name)}"${state.status === name ? " selected" : ""}>${esc(name)}</option>`)
      .join("");
    return `<div class="appx-filter">
      <label class="appx-filter-search"><span>Search</span><input type="search" data-filter-q="${area}" value="${esc(state.q)}" placeholder="Name, email, program or batch"></label>
      <label class="appx-filter-status"><span>Status</span><select data-filter-status="${area}"><option value="">All statuses</option>${options}</select></label>
      <span class="appx-filter-count" data-filter-count="${area}">${shown.length} of ${rows.length}</span>
      ${(state.q || state.status) ? `<button class="appx-text-btn" data-action="filter-clear" data-area="${area}">Clear</button>` : ""}
      ${shown.length ? "" : `<span class="appx-filter-empty">No row matches this search.</span>`}
    </div>`;
  }

  /* The lists are plain HTML strings, so a search re-renders the page. The caret
     is put back afterwards, otherwise typing would jump to the end every key. */
  function restoreSearchCaret(el, area, caret) {
    const field = el.querySelector && el.querySelector(`[data-filter-q="${area}"]`);
    if (!field) return;
    if (typeof field.focus === "function") field.focus();
    if (caret != null && typeof field.setSelectionRange === "function") {
      try { field.setSelectionRange(caret, caret); } catch (_) { /* type=search in some engines */ }
    }
  }

  function renderExam(el) {
    const rows = activeRoster();
    const applicants = rows.filter(hasApplication);
    const record = demoExamRecord();
    const currentTab = activeTab.exam;
    const isStudentView = viewMode.exam === "student";
    el.innerHTML = `
      <div class="appx-page">
        <div class="appx-prototype-banner"><strong>TEST PROTOTYPE</strong><span>Demo data only. Uploads are read in this browser and are not saved to ACTI Drive, Sheets, database, Canva or email.</span></div>
        <section class="appx-hero">
          <div class="appx-hero-id"><img src="/assets/acti-logo.png" alt="ACTI seal" width="54" height="54" class="appx-hero-seal"><div><div class="appx-eyebrow">Separate student portal · exam workflow</div><h1>Exam Applications</h1><p>Exam roster is imported per program and batch. Eligibility is locked; only name corrections are editable in the student form.</p></div></div>
          <span class="appx-pill">${isStudentView ? "STUDENT PREVIEW" : "EXAM ADMIN"}</span>
        </section>
        <div class="appx-view-switch" role="tablist" aria-label="Exam app preview mode"><button data-view="admin" class="${isStudentView ? "" : "active"}">Admin dashboard</button><button data-view="student" class="${isStudentView ? "active" : ""}">Student view</button></div>
        ${isStudentView ? examStudentPortal(record) : `<div class="appx-stats"><div><span>Roster entries</span><b>${rows.length}</b></div><div><span>No application</span><b>${rows.filter(r => (r.status || "No application") === "No application").length}</b></div><div><span>Pending review</span><b>${applicants.filter(r => r.status === "Pending review").length}</b></div><div><span>Needs correction</span><b>${applicants.filter(r => r.status === "Needs correction").length}</b></div></div>
        <div class="appx-tabs" role="tablist"><button data-tab="roster" class="${currentTab === "roster" ? "active" : ""}">Exam roster</button><button data-tab="applications" class="${currentTab === "applications" ? "active" : ""}">Applications & PDF</button></div>
        <section class="appx-panel">${currentTab === "roster" ? rosterPanel(rows) : applicationsPanel(applicants)}</section>`}
        ${isStudentView ? "" : savedStatusCards("exam")}
        ${isStudentView ? "" : savedRecordsPanel("exam")}
        <div class="appx-note"><b>Preview only:</b> Student View is a staff-side look at the student portal, signed in as the demo email shown below. It does not create a separate student login or save a real enrollment.</div>
      </div>`;
    bindViewTabs(el, "exam");
    if (!isStudentView) bindTabs(el, "exam");
    bindExamActions(el);
  }

  function examStudentPortal(record) {
    const row = record || demoRoster[0];
    const name = [formDraft.firstName, formDraft.middleName, formDraft.lastName].filter(Boolean).join(" ");
    const examDate = formatIsoDate(row.examDate);
    return `<div class="appx-student-portal"><section class="appx-portal-hero"><div><div class="appx-eyebrow">STUDENT PORTAL · PREVIEW MODE</div><h2>Welcome, ${esc(name)}</h2><p>Demo account: <b>${esc(DEMO_STUDENT.email)}</b></p></div><span class="appx-status success">ELIGIBLE · ${esc(row.program || "—")}</span></section><div class="appx-portal-summary"><div><span>Exam batch</span><b>${esc(row.batch || "—")}</b></div><div><span>Exam date</span><b>${esc(examDate || "—")}</b></div><div><span>Application status</span><b>${esc(hasApplication(row) ? row.status : "Not submitted")}</b></div></div><div class="appx-panel-head appx-student-portal-actions"><div><h2>Your exam application</h2><p>Review your prefilled profile, edit name fields only, attach your signature and record the separate consent.</p></div><button class="appx-btn secondary" data-action="pdf-preview">View sample exam PDF</button></div>${studentAuthPanel("exam")}${studentPreviewPanel(row)}</div>`;
  }

  function rosterPanel(rows) {
    const visible = filterRows(rows, listFilter.exam.q, listFilter.exam.status);
    return `<div class="appx-panel-head"><div><h2>Upload exam list</h2><p>Import a separate list for each program and batch. Eligibility values are displayed, never edited here.</p></div><div class="appx-actions"><button class="appx-btn secondary" data-action="template-exam">Download CSV template</button><label class="appx-btn primary" for="examRosterFile">Choose Excel / CSV</label><input id="examRosterFile" type="file" accept=".xlsx,.csv" hidden></div></div>
      <div class="appx-upload-hint">Required columns: Email Address, Certification Programs, First Name, Last Name, Eligibility, Exam Batch. Add approved form details (address, birth date, gender, civil status, school, school address, course, year graduated, contact, shipping address and exam date) to prefill the application. No 2×2 photo is collected.</div>
      <div id="examImportMessage" aria-live="polite"></div>
      ${saved.state === "on" ? `<div class="appx-form-actions"><button class="appx-btn primary" data-action="save-all" data-type="exam">Save all ${rows.length} roster row(s)</button><span class="appx-muted">Students sign in with Google, so no claim code is printed here. Already-saved rows are skipped.</span></div>` : ""}
      ${filterBar("exam", rows, visible)}
      <div class="appx-table-wrap"><table class="appx-table"><thead><tr><th>Student</th><th>Email</th><th>Program / batch</th><th>Eligibility <span class="lock-tag">LOCKED</span></th><th>Exam date</th><th>Status</th><th>Records API</th></tr></thead><tbody>${visible.map(r => `<tr><td><strong>${esc([r.firstName, r.middleName, r.lastName].filter(Boolean).join(" "))}</strong>${r.rowError ? `<small class="appx-row-error">${esc(r.rowError)}</small>` : ""}</td><td>${esc(r.email)}</td><td>${esc(r.program)}<small>${esc(r.batch)}</small></td><td>${esc(r.eligibility)}</td><td>${esc(r.examDate || "—")}</td><td><span class="appx-status ${statusClass(r.status || "Eligible")}">${esc(r.status || "Eligible")}</span></td><td>${saved.state === "on" ? `<button class="appx-text-btn" data-action="save-application" data-email="${esc(r.email)}">Save record</button>` : `<span class="appx-muted">API off</span>`}</td></tr>`).join("")}</tbody></table></div>
      ${importedExamRows.length ? `<div class="appx-import-footer"><span>${importedExamRows.length} row(s) parsed for this test; no save to server.</span><button class="appx-btn secondary" data-action="clear-import">Clear preview</button></div>` : ""}`;
  }

  function applicationsPanel(rows) {
    const visible = filterRows(rows, listFilter.exam.q, listFilter.exam.status);
    return `<div class="appx-panel-head"><div><h2>Application monitoring</h2><p>One application record per eligible student, program and batch. PDF preview uses fictional data.</p></div><button class="appx-btn secondary" data-action="pdf-preview">Open sample PDF preview</button></div>
      ${filterBar("exam", rows, visible)}
      ${visible.length ? `<div class="appx-table-wrap"><table class="appx-table"><thead><tr><th>Student</th><th>Program / batch</th><th>Submitted</th><th>Status</th><th>PDF</th></tr></thead><tbody>${visible.map((r, i) => `<tr><td><strong>${esc([r.firstName, r.middleName, r.lastName].filter(Boolean).join(" "))}</strong><small>${esc(r.email)}</small></td><td>${esc(r.program)}<small>${esc(r.batch)}</small></td><td>${i ? "Demo · 2026-12-18" : "—"}</td><td><span class="appx-status ${statusClass(r.status)}">${esc(r.status)}</span>${r.status === "Needs correction" ? `<small>Admin correction note is shown in portal; no email in this scope.</small>` : ""}</td><td><button class="appx-text-btn" data-action="pdf-preview">View PDF</button></td></tr>`).join("")}</tbody></table></div>` : `<div class="appx-empty"><div class="appx-empty-icon">◻</div><b>No submission yet</b><span>Every student on this roster is still at “No application”. A submitted application appears here with its PDF.</span></div>`}
      <div class="appx-locked-callout"><b>Review rule</b><span>Pending and approved applications are read-only for students. The admin can reopen only a Needs correction application. Eligibility, email, program and batch remain system-locked.</span></div>`;
  }

  function studentPreviewPanel(record) {
    const row = record || demoRoster[0];
    const examDate = formatIsoDate(row.examDate);
    const locked = (label, value) => `<label>${label}<input value="${esc(value || "—")}" disabled></label>`;
    return `<div class="appx-student-form"><div><div class="appx-eyebrow">Student portal preview</div><h2>Review your exam application</h2><p>Prefilled details are shown for confirmation. In the agreed scope, names are the only editable profile fields.</p>
      <div class="appx-form-grid"><label>First name<input data-field="firstName" value="${esc(formDraft.firstName)}"></label><label>Middle name<input data-field="middleName" value="${esc(formDraft.middleName)}"></label><label>Last name<input data-field="lastName" value="${esc(formDraft.lastName)}"></label>${locked("Personal email", DEMO_STUDENT.email)}${locked("Certification program", row.program)}${locked("Exam batch / date", [row.batch, examDate].filter(Boolean).join(" · "))}<label>Eligibility / professional title<input value="${esc(row.eligibility || "—")}" disabled><small>Locked — not editable by student.</small></label>${locked("Home address", row.homeAddress)}${locked("Date of birth", formatIsoDate(row.dateOfBirth))}${locked("Gender", row.gender)}${locked("Civil status", row.civilStatus)}${locked("Mobile number", row.contact)}${locked("University / college", row.school)}${locked("School address", row.schoolAddress)}${locked("Course", row.course)}${locked("Year graduated", row.yearGraduated)}<label class="span-2">Complete shipping address<input value="${esc(row.shippingAddress || "—")}" disabled></label></div>
      <label class="appx-consent"><input type="checkbox" data-field="consent" ${formDraft.consent ? "checked" : ""}><span>I agree that the signature I submit may be used on my Membership ID if I pass the exam.</span></label>
      <div class="appx-form-actions"><label class="appx-btn secondary" for="signatureDemo">Attach signature (test only)</label><input id="signatureDemo" type="file" accept="image/png,image/jpeg" hidden><span id="signatureName" class="appx-muted">No signature selected</span><button class="appx-btn primary" data-action="student-submit">Preview submission</button></div>
      <div id="studentPreviewMessage" aria-live="polite"></div></div><aside class="appx-form-aside"><div class="appx-mini-doc">ACTI<br><b>EXAM APPLICATION</b><hr><span>Signature is separate from 2×2 photo.</span><span>One submission PDF per application.</span><button class="appx-text-btn" data-action="pdf-preview">View sample PDF layout</button></div></aside></div>`;
  }

  /* The five awarding institutes, for the strip at the top of Membership. The
     names and seals are the ones api/_awarding.js hands out with every record;
     a test compares this list with that one, so the strip cannot drift. */
  const INSTITUTE_STRIP = [
    { key: "NCBI", name: "National Certified Bookkeepers Institute, Inc. (NCBI)", seal: "assets/institutes/ncbi.png" },
    { key: "IAT", name: "Institute of Accounting Technologists, Inc. (IAT)", seal: "assets/institutes/iat.png" },
    { key: "IBPTP", name: "Institute of Business Paralegals & Tax Professionals, Inc. (IBPTP)", seal: "assets/institutes/ibptp.png" },
    { key: "ACIAS", name: "Association of Certified Internal Audit Specialists, Inc. (ACIAS, Inc.)", seal: "assets/institutes/acias.png" },
    { key: "CAIP", name: "Cost Accounting Institute of the Philippines, Inc. (CAIP)", seal: "assets/institutes/caip.png" }
  ];

  function instituteStrip() {
    return `<div class="appx-institutes"><span class="appx-institutes-label">Awarding institutes</span><div class="appx-institutes-row">${INSTITUTE_STRIP.map(inst => `<span class="appx-institutes-item" title="${esc(inst.name)}"><img src="/${esc(inst.seal)}" alt="" width="26" height="26" loading="lazy"><b>${esc(inst.key)}</b></span>`).join("")}</div></div>`;
  }

  /* The saved records, counted by status: the same numbers the queue carries,
     so the staff can see what is waiting without reading the table first. */
  const SAVED_STATUS_CARDS = [
    { key: "invite_ready", label: "Invite ready", tone: "" },
    { key: "submitted", label: "Submitted", tone: "pending" },
    { key: "needs_correction", label: "Needs correction", tone: "warning" },
    { key: "approved", label: "Approved · print & ship", tone: "success" },
    { key: "shipped", label: "Shipped", tone: "success", membershipOnly: true },
    { key: "tracking", label: "Tracking emailed", tone: "success", membershipOnly: true, of: row => Boolean(row && row.shipping && row.shipping.emailedAt) },
    { key: "rejected", label: "Rejected", tone: "warning" }
  ];

  function savedStatusCards(area) {
    const rows = area === "membership" ? saved.membership : saved.exam;
    if (saved.state !== "on" || !rows.length) return "";
    const cards = SAVED_STATUS_CARDS.filter(card => !card.membershipOnly || area === "membership");
    const count = card => card.of ? rows.filter(card.of).length : rows.filter(row => row.status === card.key).length;
    return `<div class="appx-status-cards">${cards.map(card => `<div class="appx-status-card ${card.tone}"><span>${esc(card.label)}</span><b>${count(card)}</b></div>`).join("")}<div class="appx-status-card total"><span>All saved</span><b>${rows.length}</b></div></div>`;
  }

  /* The staff tabs, in the order the office asked for: the queue first, then
     who still has to apply, then the people who work the page, then what has
     happened on it. The layout sample stays last. */
  const MEMBERSHIP_TABS = [
    ["membershipApps", "Applications"],
    ["passers", "Not Yet Applied (Passed)"],
    ["admins", "Admins"],
    ["activity", "Activity log"],
    ["membershipPdf", "PDF sample"]
  ];

  function membershipTabs() {
    return `<div class="appx-tabs" role="tablist" aria-label="Membership staff tabs">${MEMBERSHIP_TABS
      .map(([key, label]) => `<button data-tab="${key}" class="${activeTab.membership === key ? "active" : ""}">${label}</button>`)
      .join("")}</div>`;
  }

  /* A page that was never handed the records client (the standalone preview,
     for one) is not "still reading" — it simply has nothing to read. */
  function officeView() {
    if (!recordApi || typeof recordApi.listAdmins !== "function") return { admins: [], state: "off", message: "" };
    return office;
  }
  function savedView() {
    return recordApi ? saved : { ...saved, state: "off", message: "" };
  }

  /* Admins: the same people the Admin Controls page lists, read here and
     nothing more. One row per e-mail address, whatever the records say. */
  function adminsPanel() {
    const view = officeView();
    const manage = `<div class="appx-form-actions"><button class="appx-btn secondary" data-action="open-admin-controls">Open Admin Controls</button><span class="appx-muted">These are the people who may open the Control Center, not the students.</span></div>`;
    const head = `<div class="appx-panel-head"><div><h2>Admins</h2><p>Who may open the staff dashboard and this Membership page.</p></div><span class="appx-pill">${view.state === "on" ? `${view.admins.length} LISTED` : "NOT READ"}</span></div>`;
    const note = `<div class="appx-note"><b>Read-only here.</b> Adding an admin, blocking one and choosing their menus happen in <b>Admin Controls</b>, so there is one place that decides who opens what.</div>`;
    if (view.state === "off") {
      return `${head}<div class="appx-empty"><div class="appx-empty-icon">🔐</div><b>No staff list</b><span>The list is read from <code>/api/admins</code>; this page has no staff session, or the records API is switched off. The demo rows above are not a staff list.</span></div>${manage}`;
    }
    if (view.state === "error") {
      return `${head}<div class="appx-alert warning">The staff list could not be read: ${esc(view.message)}</div>${manage}`;
    }
    if (view.state !== "on") return `${head}<div class="appx-empty"><b>Reading the staff list…</b><span>This takes a moment after the page opens.</span></div>`;
    if (!view.admins.length) {
      return `${head}<div class="appx-empty"><div class="appx-empty-icon">▤</div><b>No admin listed</b><span>The server answered, and the list is empty.</span></div>${manage}`;
    }
    const seen = new Set();
    const people = view.admins.filter(admin => {
      const key = String(admin.email || "").trim().toLowerCase() || String(admin.id || "");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const line = admin => {
      const blocked = String(admin.status || "").toLowerCase() === "blocked";
      const menus = Array.isArray(admin.permissions) && admin.permissions.length
        ? admin.permissions.map(name => String(name === "staff" ? "leave" : name)).join(", ")
        : "All menus";
      return `<tr><td><strong>${esc(admin.name || admin.email || "—")}</strong><small>${esc(admin.id || "")}</small></td><td>${esc(admin.email || "—")}</td><td><span class="appx-status ${blocked ? "warning" : "success"}">${esc(blocked ? "BLOCKED" : String(admin.status || "active").toUpperCase())}</span></td><td>${esc(admin.role || "staff")}</td><td>${esc(menus)}</td><td>${esc(admin.createdAt || admin.joinedAt || "—")}</td></tr>`;
    };
    return `${head}<div class="appx-table-wrap"><table class="appx-table"><thead><tr><th>Name</th><th>E-mail</th><th>Status</th><th>Role</th><th>Allowed menus</th><th>Added</th></tr></thead><tbody>${people.map(line).join("")}</tbody></table></div>${manage}${note}`;
  }

  /* Activity log: every move the saved records carry, newest first, so a
     question about "who approved this" is answered from the records
     themselves rather than from memory. */
  function activityLogPanel() {
    const head = `<div class="appx-panel-head"><div><h2>Activity log</h2><p>Every status move, correction and courier detail saved on a record, newest first.</p></div></div>`;
    const view = savedView();
    if (view.state === "off") {
      return `${head}<div class="appx-empty"><div class="appx-empty-icon">🕘</div><b>Nothing to read</b><span>The log is built from the saved records, and the records API is switched off or this page has no staff session.</span></div>`;
    }
    if (view.state === "error") {
      return `${head}<div class="appx-alert warning">The saved records could not be read, so the log is empty: ${esc(view.message)}</div>`;
    }
    if (view.state !== "on") return `${head}<div class="appx-empty"><b>Reading the records…</b><span>The log appears once the saved records are in.</span></div>`;
    const entries = [];
    [["membership", "Membership"], ["exam", "Exam"]].forEach(([key, label]) => {
      (saved[key] || []).forEach(row => {
        (Array.isArray(row.history) ? row.history : []).forEach(entry => entries.push({ label, row, entry }));
      });
    });
    if (!entries.length) {
      return `${head}<div class="appx-empty"><div class="appx-empty-icon">🕘</div><b>No move recorded yet</b><span>A record writes its first line here when it is saved, approved, corrected or shipped.</span></div>`;
    }
    entries.sort((a, b) => String(b.entry.at || "").localeCompare(String(a.entry.at || "")));
    const shown = entries.slice(0, 200);
    const line = ({ label, row, entry }) => {
      const name = [row.firstName, row.middleName, row.lastName].filter(Boolean).join(" ") || "Application";
      const move = entry.from || entry.to
        ? `${esc(String(entry.from || "—").replace(/_/g, " "))} → ${esc(String(entry.to || "—").replace(/_/g, " "))}`
        : "—";
      return `<tr><td>${esc(entry.at || "—")}</td><td><strong>${esc(name)}</strong><small>${esc(row.email || "")}</small></td><td>${esc(label)}</td><td>${move}</td><td>${esc(entry.note || "—")}<small>${esc(entry.by || "")}</small></td><td>${esc(row.id || "")}</td></tr>`;
    };
    return `${head}<div class="appx-table-wrap"><table class="appx-table"><thead><tr><th>When</th><th>Student</th><th>Type</th><th>Move</th><th>Note</th><th>Record</th></tr></thead><tbody>${shown.map(line).join("")}</tbody></table></div>${entries.length > shown.length ? `<div class="appx-note"><b>Showing ${shown.length} of ${entries.length}.</b> Older moves are still on each record — open it and press <b>History</b>.</div>` : `<div class="appx-note"><b>From the records.</b> Every line here was written by the server when the change was saved; nothing is kept twice.</div>`}`;
  }

  function renderMembership(el) {
    const rows = membershipPassers.length ? membershipPassers : [];
    const isStudentView = viewMode.membership === "student";
    const demoPasser = rows.find(row => row.email.toLowerCase() === DEMO_STUDENT.email.toLowerCase());
    const visiblePassers = filterRows(rows, listFilter.membership.q, listFilter.membership.status);
    el.innerHTML = `<div class="appx-page"><div class="appx-prototype-banner"><strong>TEST PROTOTYPE</strong><span>Membership is separate from Exam. The provided email is seeded only as a fictional Phase 2 passer for this preview.</span></div>
      <section class="appx-hero appx-hero-membership">
        <div class="appx-hero-id"><img src="/assets/acti-logo.png" alt="ACTI seal" width="54" height="54" class="appx-hero-seal"><div><div class="appx-eyebrow">Separate student portal · membership workflow</div><h1>Membership Applications</h1><p>Membership eligibility comes from saved official results in Blogger Phase 2. It is locked and not editable by students.</p></div></div>
        <span class="appx-pill membership">${isStudentView ? "STUDENT PREVIEW" : "MEMBERSHIP ADMIN"}</span>
      </section>
      ${isStudentView ? "" : instituteStrip()}
      <div class="appx-view-switch" role="tablist" aria-label="Membership app preview mode"><button data-view="admin" class="${isStudentView ? "" : "active"}">Admin dashboard</button><button data-view="student" class="${isStudentView ? "active" : ""}">Student view</button></div>
      ${isStudentView ? membershipStudentPortal(demoPasser) : `<div class="appx-stats"><div><span>Passers imported</span><b>${rows.length}</b></div><div><span>Invites ready</span><b>${rows.filter(r => r.status === "Invite ready").length}</b></div><div><span>Applications submitted</span><b>0</b></div><div><span>Needs review</span><b>0</b></div></div>
      ${membershipTabs()}
      <section class="appx-panel">${["membershipPdf", "admins", "activity"].includes(activeTab.membership) ? "" : filterBar("membership", rows, visiblePassers)}${activeTab.membership === "admins" ? adminsPanel() : activeTab.membership === "activity" ? activityLogPanel() : ""}${activeTab.membership === "passers" ? `${saved.state === "on" ? `<div class="appx-form-actions"><button class="appx-btn primary" data-action="save-all" data-type="membership">Save all ${rows.length} passer(s)</button><span class="appx-muted">Only a PASSED Phase 2 result can become a membership record; the certificate number comes from the batch.</span></div>` : ""}<div class="appx-panel-head"><div><h2>Import passers from Phase 2</h2><p>Only confirmed PASSED results are imported. This prototype starts with the provided email as a demo passer.</p></div><button class="appx-btn primary" data-action="phase2-import">Import Phase 2 passers (demo)</button></div>
        ${rows.length ? `<div class="appx-import-footer"><span>${rows.length} passers in demo memory · failed result excluded · not saved.</span><button class="appx-btn secondary" data-action="clear-membership">Clear demo import</button></div>` : `<div class="appx-empty"><div class="appx-empty-icon">⇣</div><b>No passers imported yet</b><span>Use “Import Phase 2 passers” to test the handoff. Failed and duplicate results are excluded.</span></div>`}
        ${rows.length ? membershipTable(visiblePassers) : ""}` : activeTab.membership === "membershipApps" ? `<div class="appx-panel-head"><div><h2>Membership application queue</h2><p>Student invitations and submitted forms will be monitored here. Name corrections wait for a decision.</p></div></div>${postagePanel()}${trackingTemplatePanel()}${rows.length ? membershipTable(visiblePassers) : `<div class="appx-empty"><b>Queue is empty</b><span>Import saved Phase 2 passers first.</span></div>`}${rows.length ? `<div class="appx-correction-wrap"><h3 class="appx-subhead">Name corrections</h3>${membershipCorrectionPanel(rows)}</div>` : ""}` : activeTab.membership === "membershipPdf" ? `<div class="appx-panel-head"><div><h2>Membership Application · sample PDF</h2><p>Open a fictional layout sample now, then mark any fields you want changed.</p></div><button class="appx-btn primary" data-action="membership-pdf-preview">Open sample PDF preview</button></div><div class="appx-locked-callout"><b>Profile reuse proposal</b><span>The reviewed example includes personal and education details already collected in the Exam workflow. This draft previews those fields as reused profile data—not a second data-entry form. Please confirm which are needed for Membership. No fee, payment condition, or bank details are invented here.</span></div><div class="appx-note"><b>Review status:</b> fictional sample for visual review only. Exact official Membership form wording and final field list still need confirmation. Font: Poppins throughout.</div>` : ""}</section>`}
      ${isStudentView ? "" : savedStatusCards("membership")}
      ${isStudentView ? "" : savedRecordsPanel("membership")}
      <div class="appx-note"><b>Preview only:</b> the provided email is not actually registered or written to Phase 2. This test does not send email or save data to Drive/Sheets/database.</div></div>`;
    bindViewTabs(el, "membership");
    if (!isStudentView) bindTabs(el, "membership");
    bindMembershipActions(el);
  }

  function membershipStudentPortal(passer) {
    if (!passer) return `<div class="appx-student-portal"><section class="appx-portal-hero"><div><div class="appx-eyebrow">STUDENT PORTAL · PREVIEW MODE</div><h2>Demo membership account</h2><p>${esc(DEMO_STUDENT.email)}</p></div><span class="appx-status warning">NO DEMO RESULT LOADED</span></section><div class="appx-empty"><b>Import the demo passer first</b><span>Return to Admin dashboard and choose “Import Phase 2 passers (demo)”.</span></div></div>`;
    return `<div class="appx-student-portal"><section class="appx-portal-hero"><div><div class="appx-eyebrow">STUDENT PORTAL · PREVIEW MODE</div><h2>Welcome, ${esc([passer.firstName, passer.middleName, passer.lastName].filter(Boolean).join(" "))}</h2><p>Demo account: <b>${esc(passer.email)}</b></p></div><span class="appx-status success">PASSED · PHASE 2</span></section><div class="appx-portal-summary"><div><span>Certification program</span><b>${esc(passer.program)}</b></div><div><span>Exam batch</span><b>${esc(passer.batch)}</b></div><div><span>Membership application</span><b>${esc(passer.status || "Invite ready")}</b></div></div><section class="appx-panel appx-student-card"><div class="appx-panel-head"><div><h2>Your Membership Application</h2><p>Your passing result is verified from the Phase 2 demo import. Eligibility is locked; profile details can be reused from your Exam record rather than entered twice.</p></div><button class="appx-btn primary" data-action="membership-pdf-preview">View sample Membership PDF</button></div><div class="appx-locked-callout"><b>Student preview only</b><span>This page lets staff review the student experience. It is not a real sign-in and this demo record is not saved or enrolled in production.</span></div>${studentAuthPanel("membership")}${membershipCorrectionBlock(passer)}</section></div>`;
  }

  /* What the student sees under their name: ask for a correction, or the state
     of the one they already sent. */
  function membershipCorrectionBlock(passer) {
    const correction = passer && passer.correction;
    const state = correction && correction.status;
    const line = correction
      ? `${esc([correction.firstName, correction.middleName, correction.lastName].filter(Boolean).join(" "))}${correction.reason ? ` · “${esc(correction.reason)}”` : ""}`
      : "";
    if (state === "pending") {
      return `<div class="appx-correction"><div class="appx-panel-head"><div><h2>Name correction · waiting for staff</h2><p>Your verified result stays locked. Only the staff can accept a name change.</p></div><span class="appx-status warning">PENDING REVIEW</span></div><div class="appx-correction-state">${line}</div><div class="appx-locked-callout"><b>Not saved</b><span>This request lives in this browser only; nothing was e-mailed or stored.</span></div></div>`;
    }
    return `<div class="appx-correction"><div class="appx-panel-head"><div><h2>Name correction</h2><p>The name on your result comes from Blogger Phase 2 and cannot be edited here. You may ask the staff for a correction.</p></div>${state ? `<span class="appx-status ${state === "approved" ? "success" : ""}">${esc(state.toUpperCase())}</span>` : ""}</div>${line ? `<div class="appx-correction-state">${line}</div>` : ""}
      <div class="appx-correction-form"><label>First name<input data-correction="firstName" value="${esc(passer && passer.firstName)}"></label><label>Middle name<input data-correction="middleName" value="${esc(passer && passer.middleName)}"></label><label>Last name<input data-correction="lastName" value="${esc(passer && passer.lastName)}"></label><label class="appx-correction-reason">What should be corrected?<input data-correction="reason" placeholder="Example: the last name has an extra letter"></label><button class="appx-btn primary" data-action="propose-correction" data-email="${esc(passer && passer.email)}">Send to staff (demo)</button></div>
      <div id="membershipCorrectionMessage" aria-live="polite"></div></div>`;
  }

  /* The staff side: what is waiting, with the verified result beside it. */
  function membershipCorrectionPanel(rows) {
    const waiting = (rows || []).filter(row => row.correction && row.correction.status === "pending");
    const decided = (rows || []).filter(row => row.correction && row.correction.status !== "pending");
    const line = row => `<tr><td><strong>${esc([row.correction.firstName, row.correction.middleName, row.correction.lastName].filter(Boolean).join(" "))}</strong><small>${esc(row.correction.reason || "no reason given")}</small></td><td>${esc([row.firstName, row.middleName, row.lastName].filter(Boolean).join(" "))}<small>${esc(row.certificateNumber || "—")} · locked result</small></td><td><span class="appx-status ${row.correction.status === "approved" ? "success" : row.correction.status === "rejected" ? "warning" : "pending"}">${esc(row.correction.status.toUpperCase())}</span></td><td>${row.correction.status === "pending" ? `<div class="appx-actions"><button class="appx-btn secondary" data-action="correction-approve" data-email="${esc(row.email)}">Approve</button><button class="appx-btn secondary" data-action="correction-reject" data-email="${esc(row.email)}">Reject</button></div>` : "—"}</td></tr>`;
    if (!waiting.length && !decided.length) {
      return `<div class="appx-empty"><div class="appx-empty-icon">✎</div><b>No name correction asked</b><span>The Student view has a “Name correction” form; a request would appear here with the verified result beside it.</span></div>`;
    }
    return `<div class="appx-table-wrap appx-correction-table"><table class="appx-table"><thead><tr><th>Proposed name</th><th>Verified result</th><th>State</th><th>Decision</th></tr></thead><tbody>${[...waiting, ...decided].map(line).join("")}</tbody></table></div><div class="appx-note"><b>Rule:</b> approving a correction changes the name on the membership record only; the Phase 2 result, program and batch stay as they are. No e-mail is sent in this prototype.</div>`;
  }

  /* What the exam list holds for this student, so a wrong batch is visible
     before Save is pressed rather than after the server refuses it. */
  function examListNote(row) {
    const email = String((row && row.email) || "").toLowerCase();
    if (!email || savedView().state !== "on") return "";
    const exams = saved.exam.filter(exam => String((exam && exam.email) || "").toLowerCase() === email);
    if (!exams.length) return `<small class="appx-batch-source">not on the exam list · batch from Phase 2</small>`;
    const same = exams.find(exam =>
      String(exam.program || "").toLowerCase() === String(row.program || "").toLowerCase() &&
      String(exam.batch || "").toLowerCase() === String(row.batch || "").toLowerCase());
    if (same) return `<small class="appx-batch-source">batch on the exam list</small>`;
    return `<small class="appx-batch-source warn">exam list says ${esc(exams.map(exam => `${exam.program} · ${exam.batch}`).join("; "))}</small>`;
  }

  function membershipTable(rows) {
    return `<div class="appx-table-wrap"><table class="appx-table"><thead><tr><th>Passer</th><th>Program / batch</th><th>Official result ID</th><th>Membership eligibility <span class="lock-tag">LOCKED</span></th><th>Status</th><th>Records API</th></tr></thead><tbody>${rows.map(r => `<tr><td><strong>${esc([r.firstName, r.middleName, r.lastName].filter(Boolean).join(" "))}</strong><small>${esc(r.email)}</small></td><td>${esc(r.program)}<small>${esc(r.batch)}</small>${examListNote(r)}</td><td>${esc(r.certificateNumber || "—")}</td><td><span class="appx-status success">PASSED · Phase 2</span></td><td><span class="appx-status">${esc(r.status || "Invite ready")}</span></td><td>${saved.state === "on" ? `<button class="appx-text-btn" data-action="save-application" data-email="${esc(r.email)}">Save record</button>` : `<span class="appx-muted">API off</span>`}</td></tr>`).join("")}</tbody></table></div>`;
  }

  function renderCanva(el) {
    el.innerHTML = `<div class="appx-page"><div class="appx-prototype-banner future"><strong>FUTURE PROJECT</strong><span>Canva integration is planned separately; no Canva account or designs are connected.</span></div><div class="appx-heading"><div><div class="appx-eyebrow">Poster production</div><h1>Make Canva Poster</h1><p>Future module: reviewed student details → poster draft → staff approval → export/update.</p></div><span class="appx-pill future">NOT CONNECTED</span></div><div class="appx-future-grid"><article><b>1 · Select verified student</b><p>Pull approved name, program, eligibility, school and consent status from the application record.</p></article><article><b>2 · Preview poster draft</b><p>Render a template and show changes before any public poster is created.</p></article><article><b>3 · Staff approval</b><p>Do not publish student-edited details automatically. Staff approves before Canva/Blogger export.</p></article></div><div class="appx-locked-callout"><b>Integration decision pending</b><span>We can first build ACTI-branded poster preview/export in Control Center. Direct editing of an editable Canva design requires approved Canva API/account access; no connection has been made.</span></div></div>`;
  }

  function showMembershipPdfPreview() {
    const modal = document.createElement("div"); modal.className = "appx-modal-backdrop";
    modal.innerHTML = `<div class="appx-modal" role="dialog" aria-modal="true"><header><div><small>FICTIONAL SAMPLE · FOR YOUR REVIEW</small><h2>Membership Application Preview</h2></div><button aria-label="Close" class="appx-close">×</button></header><div class="appx-pdf-sheet appx-membership-sheet"><div class="appx-pdf-watermark">SAMPLE</div><div class="appx-pdf-brand">ACTI · MEMBERSHIP</div><h1>MEMBERSHIP APPLICATION</h1><div class="appx-pdf-meta"><span>Program: CFMA · sample data</span><span>Result source: Phase 2 · PASSED (demo)</span></div><h3>Applicant information</h3><div class="appx-pdf-grid"><span>Applicant name</span><b>${esc([DEMO_STUDENT.firstName, DEMO_STUDENT.middleName, DEMO_STUDENT.lastName].filter(Boolean).join(" "))}</b><span>Home address</span><b>123 Demo Street, Sample City</b><span>Date of birth</span><b>01 January 1990</b><span>Gender · civil status</span><b>Sample value · Sample value</b><span>Personal email</span><b>${esc(DEMO_STUDENT.email)}</b><span>Mobile number</span><b>09XX XXX XXXX</b></div><h3>Educational information</h3><div class="appx-pdf-grid"><span>University / college</span><b>Sample College</b><span>School address</span><b>Sample Campus, Sample City</b><span>Course</span><b>Sample Course</b><span>Year graduated</span><b>2020</b></div><div class="appx-pdf-declaration"><b>Signature</b><p>Signature over printed name of applicant</p><div class="appx-pdf-sign"><span class="appx-signature-placeholder">Sample signature area</span><span>Date accomplished: 19 December 2026</span></div></div><footer>Draft layout for review · fictional data · no fees or payment details shown · Poppins typeface</footer></div><div class="appx-modal-actions"><button class="appx-btn secondary appx-close">Close preview</button><button class="appx-btn primary appx-print">Print / Save as PDF</button></div></div>`;
    document.body.appendChild(modal);
    modal.querySelectorAll(".appx-close").forEach(button => button.addEventListener("click", () => modal.remove()));
    modal.querySelector(".appx-print").addEventListener("click", async () => { if (document.fonts && document.fonts.ready) await document.fonts.ready; window.print(); });
    modal.addEventListener("click", event => { if (event.target === modal) modal.remove(); });
  }

  function statusClass(value) {
    const s = String(value || "").toLowerCase();
    return s.includes("approved") || s.includes("ship") || s.includes("invite ready") || s.includes("eligible") ? "success" : s.includes("correction") || s.includes("reject") ? "warning" : "pending";
  }
  function bindViewTabs(el, area) {
    el.querySelectorAll("[data-view]").forEach(button => button.addEventListener("click", () => {
      viewMode[area] = button.getAttribute("data-view");
      area === "exam" ? renderExam(el) : renderMembership(el);
    }));
  }
  /* Which tab a page opens on; the tab buttons call this too, and the tests use
     it to stand on the tab they are checking. */
  function setActiveTab(area, tab) {
    const key = area === "exam" ? "exam" : "membership";
    activeTab[key] = String(tab || "");
    return activeTab[key];
  }

  function bindTabs(el, area) {
    el.querySelectorAll("[data-tab]").forEach(button => button.addEventListener("click", () => {
      setActiveTab(area, button.getAttribute("data-tab"));
      area === "exam" ? renderExam(el) : renderMembership(el);
    }));
  }
  function bindExamActions(el) {
    el.querySelectorAll("[data-filter-q]").forEach(input => input.addEventListener("input", () => {
      const caret = typeof input.selectionStart === "number" ? input.selectionStart : null;
      setListFilter("exam", { q: input.value });
      renderExam(el);
      restoreSearchCaret(el, "exam", caret);
    }));
    el.querySelectorAll("[data-filter-status]").forEach(select => select.addEventListener("change", () => {
      setListFilter("exam", { status: select.value });
      renderExam(el);
    }));
    const file = el.querySelector("#examRosterFile");
    if (file) file.addEventListener("change", async () => {
      const message = el.querySelector("#examImportMessage");
      try {
        const rows = await readTabularFile(file.files[0]);
        setExamRoster(mapExamRoster(rows));
        renderExam(el);
        const target = el.querySelector("#examImportMessage");
        if (target) target.innerHTML = `<div class="appx-alert ${importedExamRows.some(r => r.rowError) ? "warning" : "success"}">${importedExamRows.length} row(s) parsed. ${importedExamRows.filter(r => r.rowError).length} row(s) need review. No data was sent or saved.</div>`;
      } catch (error) { if (message) message.innerHTML = `<div class="appx-alert warning">${esc(error.message)}</div>`; }
    });
    el.querySelectorAll("[data-action]").forEach(button => button.addEventListener("click", async () => {
      const action = button.getAttribute("data-action");
      if (action === "template-exam") downloadCsvTemplate();
      if (action === "filter-clear") { setListFilter("exam", { q: "", status: "" }); renderExam(el); }
      if (action === "clear-import") { setExamRoster([]); renderExam(el); }
      if (action === "pdf-preview") showPdfPreview();
      if (action === "save-application") {
        const email = String(button.getAttribute("data-email") || "").toLowerCase();
        const row = activeRoster().find(item => String(item.email || "").toLowerCase() === email);
        const result = await saveApplication("exam", applicationPayload("exam", row));
        await mountWithRecords("exam", el, recordApi);
        showSavedMessage(el, result, `Saved ${row ? row.email : "the row"} to the records API. The roster copy stays in this browser.${result.claimCode ? ` Claim code: ${result.claimCode} — shown once, write it down for the student.` : ""}`);
      }
      if (action === "save-all") {
        const rows = activeRoster();
        const result = await bulkSaveApplications("exam", rows);
        await mountWithRecords("exam", el, recordApi);
        showSavedMessage(el, result, result.ok
          ? `Saved ${result.saved.length} row(s); ${result.skipped.length} were already saved and skipped.`
          : result.error || `Saved ${result.saved.length}, skipped ${result.skipped.length}, and ${result.failed.length} failed: ${result.failed.map(row => row.email).join(", ")}.`);
      }
      if (action === "saved-status") {
        const id = button.getAttribute("data-id");
        const next = button.getAttribute("data-next");
        const noteInput = el.querySelector && el.querySelector(`[data-note="${id}"]`);
        const result = await changeApplicationStatus(id, next, noteInput ? String(noteInput.value || "").trim() : "");
        await mountWithRecords("exam", el, recordApi);
        showSavedMessage(el, result, `Moved ${id} to ${String(next).replace(/_/g, " ")}.`);
      }
      if (action === "saved-correction") {
        const id = button.getAttribute("data-id");
        const decision = button.getAttribute("data-decision");
        const noteInput = el.querySelector && el.querySelector(`[data-note="${id}"]`);
        const result = await decideCorrectionRecord(id, decision, noteInput ? String(noteInput.value || "").trim() : "");
        await mountWithRecords("exam", el, recordApi);
        showSavedMessage(el, result, `Name correction ${decision === "approve" ? "approved" : "rejected"} on ${id}.`);
      }
      if (action.indexOf("student-") === 0 && await handleStudentAction("exam", action, button, el)) return;
      if (action === "saved-pdf") {
        const record = await readApplication(button.getAttribute("data-id"));
        if (record) {
          const bytes = downloadApplicationPdf(record);
          showSavedMessage(el, { ok: true }, `The PDF of ${record.id} was made in this browser (${bytes.length} bytes). Nothing was uploaded.`);
        }
      }
      if (action === "saved-pdf-store") {
        const result = await storeRecordPdf(button.getAttribute("data-id"));
        await mountWithRecords("exam", el, recordApi);
        showSavedMessage(el, result, `The PDF was stored (${result.size} bytes) and its link is on the record.`);
      }
      if (action === "saved-history") await openSavedRecord("exam", button.getAttribute("data-id"), el);
      if (action === "student-submit") {
        const names = [...el.querySelectorAll("[data-field]")];
        names.forEach(input => { if (input.type === "checkbox") formDraft.consent = input.checked; else if (input.dataset.field) formDraft[input.dataset.field] = input.value; });
        const msg = el.querySelector("#studentPreviewMessage");
        const signatureFile = el.querySelector("#signatureDemo") && el.querySelector("#signatureDemo").files[0];
        if (!signatureFile) { if (msg) msg.innerHTML = `<div class="appx-alert warning">Attach your signature image before continuing. This demo keeps it in the browser only.</div>`; return; }
        if (!formDraft.consent) { if (msg) msg.innerHTML = `<div class="appx-alert warning">Please review the signature-for-ID consent for this prototype.</div>`; return; }
        if (msg) msg.innerHTML = `<div class="appx-alert success">Demo submission preview ready. In production this would create one private PDF and one application record; no email is sent from this prototype.</div>`;
        showPdfPreview(signatureFile);
      }
    }));
    const signature = el.querySelector("#signatureDemo");
    if (signature) signature.addEventListener("change", () => {
      const label = el.querySelector("#signatureName");
      if (label) label.textContent = signature.files[0] ? `${signature.files[0].name} · test only` : "No signature selected";
    });
    el.querySelectorAll("[data-field]").forEach(input => input.addEventListener("input", () => {
      if (input.type === "checkbox") formDraft[input.dataset.field] = input.checked;
      else formDraft[input.dataset.field] = input.value;
    }));
  }
  /* The tracking e-mail's words, read from the server. Called the first time the
     page is drawn, and by the editor when it wants them fresh. */
  async function loadTrackingTemplate() {
    trackingForm = { ...trackingForm, state: "loading" };
    try {
      const value = recordApi && typeof recordApi.trackingTemplate === "function" ? await recordApi.trackingTemplate() : null;
      trackingForm = value
        ? { state: "ready", subject: value.subject || "", body: value.body || "", defaults: value.defaults || { subject: "", body: "" }, placeholders: value.placeholders || [], preview: value.preview || null, message: "" }
        : { ...trackingForm, state: "ready" };
    } catch (_) {
      trackingForm = { ...trackingForm, state: "ready" };
    }
    return trackingForm;
  }

  function bindMembershipActions(el) {
    /* Read once, so the editor shows the office's own words rather than the
       default. After the first read the boxes are what the staff typed. */
    if (saved.state === "on" && trackingForm.state === "unknown") {
      loadTrackingTemplate().then(() => renderMembership(el));
    }
    const jtFile = el.querySelector("#jtFile");
    if (jtFile) jtFile.addEventListener("change", async () => {
      const message = el.querySelector("#jtMessage");
      try {
        const parsed = mapCourierRows(await readTabularFile(jtFile.files[0]));
        jtPreview = matchCourierRows(parsed);
        renderMembership(el);
        const box = el.querySelector("#jtMessage");
        if (box) {
          const matched = jtPreview.filter(row => row.recordId).length;
          box.innerHTML = `<div class="appx-alert ${matched ? "success" : "warning"}">${jtPreview.length} parcel(s) read from the export · ${matched} matched a membership. Nothing is written yet.</div>`;
        }
      } catch (error) { if (message) message.innerHTML = `<div class="appx-alert warning">${esc(error.message)}</div>`; }
    });
    el.querySelectorAll("[data-filter-q]").forEach(input => input.addEventListener("input", () => {
      const caret = typeof input.selectionStart === "number" ? input.selectionStart : null;
      setListFilter("membership", { q: input.value });
      renderMembership(el);
      restoreSearchCaret(el, "membership", caret);
    }));
    el.querySelectorAll("[data-filter-status]").forEach(select => select.addEventListener("change", () => {
      setListFilter("membership", { status: select.value });
      renderMembership(el);
    }));
    el.querySelectorAll("[data-action]").forEach(button => button.addEventListener("click", async () => {
      const action = button.getAttribute("data-action");
      if (action === "phase2-import") { membershipPassers = sampleMembershipPreview(); renderMembership(el); }
      if (action === "open-admin-controls") {
        if (typeof window !== "undefined" && typeof window.appNavigate === "function") window.appNavigate("admin");
        return;
      }
      if (action === "jt-clear") { jtPreview = []; renderMembership(el); }
      if (action === "tmpl-default") {
        trackingForm = { ...trackingForm, subject: trackingForm.defaults.subject || trackingForm.subject, body: trackingForm.defaults.body || trackingForm.body, message: `<div class="appx-alert success">The default wording is in the boxes. Press <b>Save the template</b> to keep it.</div>` };
        renderMembership(el);
        return;
      }
      if (action === "tmpl-save") {
        const subject = String((el.querySelector("[data-tmpl=\"subject\"]") || {}).value || "").trim();
        const body = String((el.querySelector("[data-tmpl=\"body\"]") || {}).value || "").trim();
        if (!subject || !body) {
          trackingForm = { ...trackingForm, subject, body, message: `<div class="appx-alert warning">The subject and the body both need words.</div>` };
          renderMembership(el);
          return;
        }
        const answer = recordApi && typeof recordApi.saveTrackingTemplate === "function"
          ? await recordApi.saveTrackingTemplate(subject, body).then(value => ({ ok: true, value })).catch(error => ({ ok: false, error }))
          : { ok: false, error: "The records API is switched off." };
        trackingForm = answer.ok
          ? { ...trackingForm, state: "ready", subject: answer.value.subject, body: answer.value.body, placeholders: answer.value.placeholders || [], preview: answer.value.preview || null, message: `<div class="appx-alert success">Saved. The next tracking e-mail uses these words.</div>` }
          : { ...trackingForm, subject, body, message: `<div class="appx-alert warning">${esc(String(answer.error && answer.error.message || answer.error || "The template could not be saved"))}</div>` };
        renderMembership(el);
        return;
      }
      if (action === "jt-write") {
        const targets = jtPreview.filter(row => row.recordId);
        if (!targets.length) return;
        button.disabled = true;
        const written = [];
        const refused = [];
        for (const row of targets) {
          const result = await changeApplicationStatus(row.recordId, "", "", {
            shipping: { courier: "J&T", trackingNumber: row.trackingNumber }
          });
          if (result.ok) {
            written.push(row);
            lastEmailedByRecord[row.recordId] = result.emailed || null;
          }
          else refused.push(`${row.recipientName || row.trackingNumber}: ${result.error}`);
        }
        const mailed = targets.map(row => lastEmailedByRecord[row.recordId]).filter(Boolean);
        const sentOk = mailed.filter(entry => entry.ok).length;
        const sentFailed = mailed.filter(entry => !entry.ok);
        const left = jtPreview.filter(row => !row.recordId).length;
        jtPreview = [];
        await mountWithRecords("membership", el, recordApi);
        const box = el.querySelector && el.querySelector("#jtMessage");
        if (box) {
          box.innerHTML = `<div class="appx-alert ${refused.length || sentFailed.length ? "warning" : "success"}">${written.length} membership(s) marked shipped with their J&amp;T tracking number.${sentOk ? ` ${sentOk} tracking e-mail(s) sent.` : ""}${sentFailed.length ? ` ${sentFailed.length} e-mail(s) failed: ${esc(sentFailed.map(entry => entry.error).join(" · "))}` : ""}${left ? ` ${left} parcel(s) matched nobody and were left alone.` : ""}${refused.length ? ` ${esc(refused.join(" · "))}` : ""}</div>`;
        }
      }
      if (action === "filter-clear") { setListFilter("membership", { q: "", status: "" }); renderMembership(el); }
      if (action === "clear-membership") { membershipPassers = []; renderMembership(el); }
      if (action === "membership-pdf-preview") showMembershipPdfPreview();
      if (action === "propose-correction") {
        const passer = membershipPasserFor(button.getAttribute("data-email"));
        const values = {};
        el.querySelectorAll("[data-correction]").forEach(input => { values[input.getAttribute("data-correction")] = input.value; });
        const result = proposeCorrection(passer, values);
        const message = el.querySelector && el.querySelector("#membershipCorrectionMessage");
        if (!result.ok) {
          if (message) message.innerHTML = `<div class="appx-alert warning">${esc(result.error)}</div>`;
          return;
        }
        /* With the records API on, the same request is written to the saved
           record so the staff decision can be made from the table below. */
        const record = saved.state === "on"
          ? saved.membership.find(item => String(item.email || "").toLowerCase() === String(passer.email || "").toLowerCase())
          : null;
        const written = record ? await askCorrectionRecord(record.id, result.correction) : null;
        await mountWithRecords("membership", el, recordApi);
        const box = el.querySelector && el.querySelector("#membershipCorrectionMessage");
        if (box && written) {
          box.innerHTML = written.ok
            ? `<div class="appx-alert success">Saved for staff review through the records API (${esc(record.id)}).</div>`
            : `<div class="appx-alert warning">${esc(written.error)}</div>`;
        }
      }
      if (action === "save-application") {
        const email = String(button.getAttribute("data-email") || "").toLowerCase();
        const row = membershipPassers.find(item => String(item.email || "").toLowerCase() === email);
        const result = await saveApplication("membership", applicationPayload("membership", row));
        await mountWithRecords("membership", el, recordApi);
        showSavedMessage(el, result, `Saved ${row ? row.email : "the passer"} to the records API.${result.claimCode ? ` Claim code: ${result.claimCode} — shown once, write it down for the student.` : ""}`);
      }
      if (action === "save-all") {
        const rows = membershipPassers;
        const result = await bulkSaveApplications("membership", rows);
        await mountWithRecords("membership", el, recordApi);
        showSavedMessage(el, result, result.ok
          ? `Saved ${result.saved.length} passer(s); ${result.skipped.length} were already saved and skipped.`
          : result.error || `Saved ${result.saved.length}, skipped ${result.skipped.length}, and ${result.failed.length} failed: ${result.failed.map(row => row.email).join(", ")}.`);
      }
      if (action === "saved-status") {
        const id = button.getAttribute("data-id");
        const next = button.getAttribute("data-next");
        const noteInput = el.querySelector && el.querySelector(`[data-note="${id}"]`);
        const result = await changeApplicationStatus(id, next, noteInput ? String(noteInput.value || "").trim() : "");
        await mountWithRecords("membership", el, recordApi);
        showSavedMessage(el, result, `Moved ${id} to ${String(next).replace(/_/g, " ")}.`);
      }
      if (action === "saved-reuse") {
        const id = button.getAttribute("data-id");
        const result = await reuseProfileRecord(id);
        await mountWithRecords("membership", el, recordApi);
        showSavedMessage(el, result, result.ok
          ? `Reused ${result.copied.length} field(s) from the exam record on ${id}: ${result.copied.join(", ") || "none"}.`
          : "");
      }
      if (action === "saved-correction") {
        const id = button.getAttribute("data-id");
        const decision = button.getAttribute("data-decision");
        const noteInput = el.querySelector && el.querySelector(`[data-note="${id}"]`);
        const result = await decideCorrectionRecord(id, decision, noteInput ? String(noteInput.value || "").trim() : "");
        await mountWithRecords("membership", el, recordApi);
        showSavedMessage(el, result, `Name correction ${decision === "approve" ? "approved" : "rejected"} on ${id}.`);
      }
      if (action.indexOf("student-") === 0 && await handleStudentAction("membership", action, button, el)) return;
      if (action === "saved-pdf") {
        const record = await readApplication(button.getAttribute("data-id"));
        if (record) {
          const bytes = downloadApplicationPdf(record);
          showSavedMessage(el, { ok: true }, `The PDF of ${record.id} was made in this browser (${bytes.length} bytes). Nothing was uploaded.`);
        }
      }
      if (action === "saved-pdf-store") {
        const result = await storeRecordPdf(button.getAttribute("data-id"));
        await mountWithRecords("membership", el, recordApi);
        showSavedMessage(el, result, `The PDF was stored (${result.size} bytes) and its link is on the record.`);
      }
      if (action === "saved-history") await openSavedRecord("membership", button.getAttribute("data-id"), el);
      if (action === "correction-approve" || action === "correction-reject") {
        const passer = membershipPasserFor(button.getAttribute("data-email"));
        decideCorrection(passer, action === "correction-approve" ? "approve" : "reject");
        renderMembership(el);
      }
    }));
  }
  function downloadCsvTemplate() {
    const rows = [EXAM_HEADERS, ["student@example.com", "CFMA", "First", "Middle", "Last", "Eligibility", "Home Address", "1998-04-18", "Not specified", "Not specified", "School", "School Address", "Course", "2020", "09xxxxxxxx", "Complete shipping address", "CFMA BATCH 42", "2027-02-15"]];
    const csv = rows.map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })); a.download = "ACTI-exam-roster-template.csv"; a.click(); URL.revokeObjectURL(a.href);
  }
  function readFileDataUrl(file) {
    return new Promise((resolve, reject) => {
      if (!file) return resolve("");
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("The signature image could not be previewed."));
      reader.readAsDataURL(file);
    });
  }
  /* Every PDF sample opens the same way: a backdrop over the page, Escape or a
     click outside closes it, and body.appx-modal-open makes the print stylesheet
     print the paper only. */
  function mountAppxModal(modal) {
    document.body.appendChild(modal);
    document.body.classList.add("appx-modal-open");
    const close = () => {
      modal.remove();
      document.body.classList.remove("appx-modal-open");
      document.removeEventListener("keydown", onKey);
    };
    const onKey = event => { if (event.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    modal.querySelectorAll(".appx-close").forEach(button => button.addEventListener("click", close));
    modal.addEventListener("click", event => { if (event.target === modal) close(); });
    const print = modal.querySelector(".appx-print");
    if (print) print.addEventListener("click", async () => {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      window.print();
    });
    return { close };
  }

  function signedOn() {
    return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" }).format(new Date());
  }

  async function showPdfPreview(signatureFile) {
    const row = demoExamRecord();
    let signatureMarkup = `<span class="appx-signature-placeholder">No signature image attached in this sample preview.</span>`;
    if (signatureFile) {
      try { signatureMarkup = `<img class="appx-signature-image" src="${esc(await readFileDataUrl(signatureFile))}" alt="Applicant signature, demo preview">`; }
      catch (_) { signatureMarkup = `<span class="appx-signature-placeholder">Signature image could not be previewed.</span>`; }
    }
    const name = [formDraft.firstName || row.firstName || "DEMO", formDraft.middleName || row.middleName, formDraft.lastName || row.lastName || "APPLICANT"].filter(Boolean).join(" ");
    const modal = document.createElement("div"); modal.className = "appx-modal-backdrop";
    modal.innerHTML = `<div class="appx-modal" role="dialog" aria-modal="true"><header><div><small>DEMO PDF · NOT OFFICIAL</small><h2>Exam Application Preview</h2></div><button aria-label="Close" class="appx-close">×</button></header><div class="appx-pdf-sheet"><div class="appx-pdf-watermark">DEMO PREVIEW</div><div class="appx-pdf-brand">ASSOCIATION OF CERTIFIED TRAINING INSTITUTES</div><h1>EXAM APPLICATION FORM</h1><div class="appx-pdf-meta"><span>Certification program: ${esc(row.program || "—")}</span><span>Examination date: ${esc(formatIsoDate(row.examDate) || "—")}</span></div><h3>Personal information</h3><div class="appx-pdf-grid"><span>Applicant name</span><b>${esc(name)}</b><span>Professional title / eligibility</span><b>${esc(row.eligibility || "—")}</b><span>Home address</span><b>${esc(row.homeAddress || "—")}</b><span>Date of birth · gender · civil status</span><b>${esc([formatIsoDate(row.dateOfBirth), row.gender, row.civilStatus].filter(Boolean).join(" · ") || "—")}</b><span>Personal email · mobile number</span><b>${esc(row.email || DEMO_STUDENT.email)} · ${esc(row.contact || "—")}</b><span>Shipping address</span><b>${esc(row.shippingAddress || "—")}</b></div><h3>Educational information</h3><div class="appx-pdf-grid"><span>University / college</span><b>${esc(row.school || "—")}</b><span>School address</span><b>${esc(row.schoolAddress || "—")}</b><span>Course · year graduated</span><b>${esc([row.course, row.yearGraduated].filter(Boolean).join(" · ") || "—")}</b></div><div class="appx-pdf-declaration"><b>Applicant certification</b><p>I hereby certify that the information and statements in this application, including supporting documents submitted, are true and correct to the best of my knowledge.</p></div><div class="appx-pdf-consent"><b>Separate signature-use consent for Membership ID</b><p>${formDraft.consent ? "CONSENT RECORDED (DEMO):" : "CONSENT NOT YET RECORDED (DEMO):"} If I pass, ACTI may use the signature submitted with this exam application on my Membership ID. This does not authorize public posting of my photo.</p></div><div class="appx-pdf-sign"><span>${signatureMarkup}<small>Applicant signature · separate from photo</small></span><span>Date accomplished: ${esc(signedOn())}</span></div><footer>Private application record · fictional test data · no 2×2 photo collected</footer></div><div class="appx-modal-actions"><button class="appx-btn secondary appx-close">Close preview</button><button class="appx-btn primary appx-print">Print / Save as PDF</button></div></div>`;
    mountAppxModal(modal);
  }

  function showMembershipPdfPreview() {
    const passer = membershipPassers.find(row => String(row.email || "").toLowerCase() === DEMO_STUDENT.email.toLowerCase()) || membershipPassers[0] || PHASE2_DEMO_RESULTS[0];
    const examRow = demoRoster[0];
    const name = [passer.firstName, passer.middleName, passer.lastName].filter(Boolean).join(" ");
    const modal = document.createElement("div"); modal.className = "appx-modal-backdrop";
    modal.innerHTML = `<div class="appx-modal" role="dialog" aria-modal="true"><header><div><small>FICTIONAL SAMPLE · FOR YOUR REVIEW</small><h2>Membership Application Preview</h2></div><button aria-label="Close" class="appx-close">×</button></header><div class="appx-pdf-sheet appx-membership-sheet"><div class="appx-pdf-watermark">SAMPLE</div><div class="appx-pdf-brand">ACTI · MEMBERSHIP</div><h1>MEMBERSHIP APPLICATION</h1><div class="appx-pdf-meta"><span>Program: ${esc(passer.program || "—")} · sample data</span><span>Result source: Phase 2 · ${esc(passer.result || "PASSED")} (demo)</span></div><h3>Applicant information</h3><div class="appx-pdf-grid"><span>Applicant name</span><b>${esc(name || "—")}</b><span>Home address</span><b>${esc(examRow.homeAddress || "123 Demo Street, Sample City")}</b><span>Date of birth</span><b>${esc(formatIsoDate(examRow.dateOfBirth) || "01 January 1990")}</b><span>Gender · civil status</span><b>${esc([examRow.gender, examRow.civilStatus].filter(Boolean).join(" · ") || "Sample value · Sample value")}</b><span>Personal email</span><b>${esc(passer.email || DEMO_STUDENT.email)}</b><span>Mobile number</span><b>${esc(examRow.contact || "09XX XXX XXXX")}</b></div><h3>Educational information</h3><div class="appx-pdf-grid"><span>University / college</span><b>${esc(examRow.school || "Sample College")}</b><span>School address</span><b>${esc(examRow.schoolAddress || "Sample Campus, Sample City")}</b><span>Course</span><b>${esc(examRow.course || "Sample Course")}</b><span>Year graduated</span><b>${esc(examRow.yearGraduated || "2020")}</b></div><div class="appx-pdf-declaration"><b>Signature</b><p>Signature over printed name of applicant</p><div class="appx-pdf-sign"><span class="appx-signature-placeholder">Sample signature area</span><span>Date accomplished: ${esc(signedOn())}</span></div></div><footer>Draft layout for review · fictional data · no fees or payment details shown · Poppins typeface</footer></div><div class="appx-modal-actions"><button class="appx-btn secondary appx-close">Close preview</button><button class="appx-btn primary appx-print">Print / Save as PDF</button></div></div>`;
    mountAppxModal(modal);
  }

  function mountStandalone(el, page) {
    if (page === "membership") renderMembership(el);
    else if (page === "canva") renderCanva(el);
    else renderExam(el);
  }

  return { EXAM_HEADERS, parseCsv, parseXlsx, sheetPathFor, firstSheetWithData, rosterSheetScore, pickRosterSheet, readTabularFile, setExamRoster, setDemoEmail, setRecordApi, refreshSaved, savedState, mountWithRecords, saveApplication, bulkSaveApplications, changeApplicationStatus, askCorrectionRecord, decideCorrectionRecord, applicationPayload, historySheet, buildApplicationPdf, downloadApplicationPdf, pdfFileName, pdfBase64, storeRecordPdf, studentAuthPanel, studentRecordRows, handleStudentAction, readStudentSession, writeStudentSession, mapExamRoster, sampleMembershipPreview, proposeCorrection, decideCorrection, excelSerialToIso, formatIsoDate, renderExam, renderMembership, renderCanva, mountStandalone, filterRows, statusOptions, setListFilter, listFilter, setActiveTab, membershipTabs, batchChip, examListNote, adminsPanel, activityLogPanel, refreshOffice, loadTrackingTemplate, mapCourierRows, matchCourierRows, nameTokens, shippingBlock, SHIP_COURIERS, readTabularFile, parseLooseTable };
});
