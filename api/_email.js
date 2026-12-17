/* ==========================================================================
   CONTROL CENTER — Blogger Automation: the exam-result e-mails

   One PASSED e-mail and one FAILED e-mail for every program. What differs
   from program to program, and from institute to institute, is written in
   square brackets in the template and replaced when the e-mail is made:

     student    [Name] [First Name] [Grade] [Exam Date]
     result     [Result]
     program    [Program] [Program Name] [Exam Name] [Designation]
                [Forms Link] [Membership Email] [Application Subject]
                [FB Group]
     institute  [Institute] [Institute Name] [Bank Name] [Account Name]
                [Account Number]

   A line that uses [FB Group], and the lines after it up to the next blank
   line, are left out when the program has no Facebook group.

   Three tabs of the ACTI workbook hold it:
     EMAIL TEMPLATE    RESULT | SUBJECT | BODY           (PASSED, FAILED)
     EMAIL PROGRAMS    one row per program
     EMAIL INSTITUTES  one row per institute, with its bank account

   The words are those of "EMAIL CONTETNT FAILED-PASSED.docx", the current
   templates (one per program): the wording that most programs share, with
   what differs per program and per institute in the two tables. The tab
   "EMAIL TEMPLATES" of the workbook, which still holds a row per program
   and result, is left as it is.
   Pure helpers, no network.
   ========================================================================== */

const TABS = { template: "EMAIL TEMPLATE", programs: "EMAIL PROGRAMS", institutes: "EMAIL INSTITUTES" };
const RESULTS = ["PASSED", "FAILED"];
/* Two kinds of result e-mail (owner decision D5, 2026-12-17): "instruction"
   is today's wording; "link" is the PASSED e-mail that points the passer at
   the ACTI membership portal. Only PASSED ever gets the link kind — a FAILED
   result must not be sent to the membership portal. */
const KINDS = ["instruction", "link"];

const TEMPLATE_FIELDS = [
  { key: "result", header: "RESULT", max: 10 },
  { key: "subject", header: "SUBJECT", max: 300 },
  { key: "body", header: "BODY", max: 30000 }
];
const PROGRAM_FIELDS = [
  { key: "program", header: "PROGRAM", max: 20 },
  { key: "programName", header: "PROGRAM NAME", max: 120 },
  { key: "examName", header: "EXAM NAME", max: 120 },
  { key: "designation", header: "DESIGNATION", max: 120 },
  { key: "institute", header: "INSTITUTE", max: 20 },
  { key: "formsLink", header: "FORMS LINK", max: 300 },
  { key: "membershipEmail", header: "MEMBERSHIP EMAIL", max: 120 },
  { key: "applicationSubject", header: "APPLICATION SUBJECT", max: 120 },
  { key: "fbGroupLink", header: "FB GROUP LINK", max: 300 }
];
const INSTITUTE_FIELDS = [
  { key: "institute", header: "INSTITUTE", max: 20 },
  { key: "instituteName", header: "INSTITUTE NAME", max: 160 },
  { key: "bankName", header: "BANK NAME", max: 120 },
  { key: "accountName", header: "ACCOUNT NAME", max: 160 },
  { key: "accountNumber", header: "ACCOUNT NUMBER", max: 60 }
];
const HEADERS = {
  template: TEMPLATE_FIELDS.map(f => f.header),
  programs: PROGRAM_FIELDS.map(f => f.header),
  institutes: INSTITUTE_FIELDS.map(f => f.header)
};

/* ---------- the standard text ---------- */

/* The long notice of the document (used by most programs; NCB, CJB and CFRS
   have a shorter one). */
const NOTICE = "CONFIDENTIALITY AND PRIVACY NOTICE: This email message, including the attachments, if any, contains confidential information which may be privileged or otherwise protected from disclosure and intended solely for the use of the individual or entity to whom it is addressed, and others authorized to receive it. If you have received this email by mistake, please notify the sender immediately via return email and delete the document and any copies thereof. This message is protected under R.A. No. 4200 (The Anti-Wire Tapping Law), R.A. No. 8792 (The E-Commerce Law), A.M. No. 01-7-01-SC (Rules on Electronic Evidence), and Republic Act No. 10173 (The Data Privacy Act of 2012).";

const DEFAULT_TEMPLATE = {
  PASSED: {
    subject: "Exam Result — [Program] (PASSED)",
    body: [
      "Dear [Name],",
      "",
      "We are delighted to inform you that you have passed the [Exam Name] with an overall rate including your quizzes and final examination of [Grade] conducted last [Exam Date].",
      "",
      "Congratulations! You are now eligible to apply for the [Designation] awarded by the [Institute Name].",
      "",
      "To apply for the Membership ID and Certification, please submit the following:",
      "",
      "a) Membership ID Application Form",
      "b) Membership Application Form",
      "Note: Download forms here: [Forms Link]",
      "c) Screenshot of accomplished testimonial survey",
      "Testimonial survey link: https://forms.gle/djoiVLtnKMLYEQWb8",
      "d) Proof of Payment of P350 – for Membership ID, Certificate, and shipping fees.",
      "",
      "Bank Details:",
      "Bank Name: [Bank Name]",
      "Account Name: [Account Name]",
      "Account Number: [Account Number]",
      "",
      "Don't forget to join our [Program] FB Group for more updates. FB Group link: [FB Group]",
      "Note: Please answer all the questions provided before you click \"Join request\". Failure to do so will result in the rejection of your request.",
      "",
      "Please submit the above requirements to [Membership Email] with the subject line [Application Subject].",
      "",
      "Kindly complete your membership requirements and submit them within two (2) days from this notification.",
      "",
      "Upon receiving your Membership Certificate and ID, you will find a QR code embedded on them. This code provides convenient access to your membership details. To log in after scanning, please use the following password format: the first three letters of your last name followed by the last three digits of your Membership Number.",
      "",
      "Example: If your name is Juan Dela Cruz with the Membership Number ABC123, your password would be Del123.",
      "",
      "Best Regards,",
      "BOARD OF EXAMINATION",
      "Accounting Certification & Training Institute",
      "examresults@acti.ph",
      "",
      NOTICE
    ].join("\n")
  },
  FAILED: {
    subject: "Exam Result — [Program] (FAILED)",
    body: [
      "Dear [Name],",
      "",
      "The Board extends its appreciation to you for applying to our [Program Name] Program.",
      "",
      "However, we regret to inform you that you did not pass the [Exam Name] held on [Exam Date], as your overall grade of [Grade] was below the required passing grade of 75%. This grade reflects the combined results of your quizzes and exams.",
      "",
      "We understand you may be disappointed with the results. The course of study for which you applied is very competitive. Nevertheless, do not be discouraged; you can apply again and be part of the next batch of our [Program] Program.",
      "",
      "To apply, please register again using this enrollment link:",
      "https://forms.gle/WYc3MCG3iCB78foM9",
      "",
      "The retaker rate for the program is P1,000.00. Please note that retakers follow the same process as new students, including retaking all quizzes and the final exam.",
      "",
      "Please deposit your payment to the following account:",
      "Bank: Bank of the Philippine Islands (BPI / BPI VYBE)",
      "Account Name: Accounting Certification & Training Institute, Inc. (ACTI, INC.)",
      "Account Number: 1231 0014 64",
      "",
      "You'll use your existing login for the LMS. If quizzes haven't been reset, please ask the admins to do so.",
      "",
      "The Board aims to help you Achieve Competence Through Innovations.",
      "",
      "Thanking you for your hard work,",
      "",
      "BOARD OF EXAMINATION",
      "Accounting Certification & Training Institute",
      "examresults@acti.ph",
      "",
      NOTICE
    ].join("\n")
  }
};

/* PASSED · With Link — the same PASSED words with the way to apply online
   (owner D5: this is the ONE template that carries the membership link).
   The URL is plain, visible, editable text in the body — not a hidden
   setting — so "all templates editable" stays literally true. */
DEFAULT_TEMPLATE.PASSED_LINK = {
  subject: DEFAULT_TEMPLATE.PASSED.subject,
  body: DEFAULT_TEMPLATE.PASSED.body.replace(
    "Congratulations! You are now eligible to apply for the [Designation] awarded by the [Institute Name].",
    "Congratulations! You are now eligible to apply for the [Designation] awarded by the [Institute Name].\n\n" +
      "Apply for your Membership ID and Certification online through the ACTI Membership Portal: https://membership.acti.ph/"
  )
};

/* The institutes, their bank account, and what the document says about them. */
const DEFAULT_INSTITUTES = [
  { institute: "NCBI", instituteName: "National Certified Bookkeepers Institute, Inc. (NCBI)",
    bankName: "EastWest Banking Corporation / EastWest Bank", accountName: "National Certified Bookkeepers Institute Inc. or NCBI", accountNumber: "2000 5657 3398" },
  { institute: "IAT", instituteName: "Institute of Accounting Technologists, Inc. (IAT)",
    bankName: "EastWest Bank", accountName: "Institute of Accounting Technologists Inc. or IAT", accountNumber: "2000 5750 7143" },
  { institute: "IBPTP", instituteName: "Institute of Business Paralegals & Tax Professionals, Inc. (IBPTP)",
    bankName: "EastWest Banking Corporation", accountName: "Institute of Business Paralegals and Tax Professionals, Inc. or IBPTP", accountNumber: "2000 6868 6287" },
  { institute: "ACIAS", instituteName: "Association of Certified Internal Audit Specialists, Inc. (ACIAS, Inc.)",
    bankName: "EastWest Bank", accountName: "Association of Certified Internal Audit Specialists Inc. or ACIAS", accountNumber: "2000-5859-3825" },
  { institute: "CAIP", instituteName: "Cost Accounting Institute of the Philippines, Inc. (CAIP)",
    bankName: "EastWest Bank", accountName: "Cost Accounting Institute of the Philippines, Inc. or CAIP", accountNumber: "2000 5659 1728" }
];

/* One row per program: the words of the document, with the names of the
   program as the document writes them. */
const DEFAULT_PROGRAMS = [
  { program: "NCB", programName: "National Certified Bookkeeper", examName: "National Bookkeeping Examination", designation: "NCB Designation",
    institute: "NCBI", formsLink: "http://tinyurl.com/ywyxp6wm", membershipEmail: "ncbi.membership@acti.ph", applicationSubject: "NCBI MEMBERSHIP APPLICATION", fbGroupLink: "" },
  { program: "CJB", programName: "Certified Junior Bookkeeper (CJB)", examName: "Junior Bookkeeping Examination", designation: "CJB Designation",
    institute: "NCBI", formsLink: "http://tinyurl.com/ywyxp6wm", membershipEmail: "ncbi.membership@acti.ph", applicationSubject: "NCBI MEMBERSHIP APPLICATION", fbGroupLink: "" },
  { program: "CFRS", programName: "Certified Financial Reporting Specialist (CFRS)", examName: "CFRS Examination", designation: "CFRS Designation",
    institute: "IAT", formsLink: "https://drive.google.com/drive/folders/1kfUw0Y496JCrDUoaiSwFUjyJmEk5ZdVS", membershipEmail: "iat-cfrs.membership@acti.ph",
    applicationSubject: "CFRS MEMBERSHIP APPLICATION", fbGroupLink: "" },
  { program: "CFMA", programName: "Chartered Financial Management Analyst", examName: "Chartered Financial Management Analyst (CFMA) Examination", designation: "CFMA Designation",
    institute: "IAT", formsLink: "http://tinyurl.com/4u4ufhv2", membershipEmail: "iat-cfma.membership@acti.ph", applicationSubject: "CFMA MEMBERSHIP APPLICATION", fbGroupLink: "" },
  { program: "CPS", programName: "Certified Payroll Specialist", examName: "Certified Payroll Specialist (CPS) Examination", designation: "CPS Designation",
    institute: "IAT", formsLink: "http://tinyurl.com/3h9hakzb", membershipEmail: "iat-cps.membership@acti.ph", applicationSubject: "CPS MEMBERSHIP APPLICATION", fbGroupLink: "" },
  { program: "CTP", programName: "Chartered Tax Professional (CTP)", examName: "Chartered Tax Professional Examination", designation: "Chartered Tax Professional (CTP) Designation",
    institute: "IBPTP", formsLink: "http://tinyurl.com/bdebmvzw", membershipEmail: "ctp.membership@acti.ph", applicationSubject: "CTP Membership Application",
    fbGroupLink: "https://www.facebook.com/groups/1805878252929333/?ref=share" },
  { program: "CBLP", programName: "Certified Business Law Paralegal", examName: "Certified Business Law Paralegal Final Examination", designation: "CBLP Designation",
    institute: "IBPTP", formsLink: "http://tinyurl.com/bdebmvzw", membershipEmail: "cblp.membership@acti.ph", applicationSubject: "CBLP Membership Application", fbGroupLink: "" },
  { program: "CSA", programName: "Certified Accounting System Auditor (CSA)", examName: "Certified Accounting System Auditor (CSA) Examination", designation: "CSA Designation",
    institute: "ACIAS", formsLink: "https://drive.google.com/drive/folders/1fTGXSaoAqPpcxQlru_95adC2L0HlSyBv?usp=sharing", membershipEmail: "acias.membership@acti.ph",
    applicationSubject: "CSA MEMBERSHIP APPLICATION", fbGroupLink: "" },
  { program: "CIAS", programName: "Certified Internal Audit Specialist (CIAS)", examName: "CIAS Examination", designation: "CIAS Designation",
    institute: "ACIAS", formsLink: "http://tinyurl.com/3x4myp7u", membershipEmail: "acias.membership@acti.ph", applicationSubject: "CIAS MEMBERSHIP APPLICATION", fbGroupLink: "" },
  { program: "CAS", programName: "Cost Accounting Specialist", examName: "Cost Accounting Specialist Final Examination", designation: "CAS Designation",
    institute: "CAIP", formsLink: "http://tinyurl.com/zatcrxsk", membershipEmail: "caip.membership@acti.ph", applicationSubject: "CAS MEMBERSHIP APPLICATION", fbGroupLink: "" },
  /* CFAS is not in the document: the bank account is the one of CFMA (IAT),
     and the name is the one of the old EMAIL TEMPLATES tab. The forms link,
     the membership e-mail and the subject are still to be filled in. */
  { program: "CFAS", programName: "Certified Fundamental Accounting Specialist", examName: "Certified Fundamental Accounting Specialist Examination",
    designation: "Certified Fundamental Accounting Specialist Designation",
    institute: "IAT", formsLink: "", membershipEmail: "", applicationSubject: "", fbGroupLink: "" }
];

/* What can be written in square brackets, for the page. */
const PLACEHOLDERS = [
  { name: "Name", group: "student" },
  { name: "First Name", group: "student" },
  { name: "Grade", group: "student" },
  { name: "Exam Date", group: "student" },
  { name: "Result", group: "result" },
  { name: "Program", group: "program" },
  { name: "Program Name", group: "program" },
  { name: "Exam Name", group: "program" },
  { name: "Designation", group: "program" },
  { name: "Forms Link", group: "program" },
  { name: "Membership Email", group: "program" },
  { name: "Application Subject", group: "program" },
  { name: "FB Group", group: "program", optional: true },
  { name: "Institute", group: "institute" },
  { name: "Institute Name", group: "institute" },
  { name: "Bank Name", group: "institute" },
  { name: "Account Name", group: "institute" },
  { name: "Account Number", group: "institute" }
];

/* ---------- reading the tabs ---------- */

const text = (value) => String(value === null || value === undefined ? "" : value).trim();
const head = (value) => text(value).toUpperCase().replace(/\s+/g, " ");

function columnsOf(headerRow, fields) {
  const heads = (Array.isArray(headerRow) ? headerRow : []).map(head);
  const out = {};
  for (const f of fields) out[f.key] = heads.indexOf(head(f.header));
  return out;
}

function parseRows(values, fields, keep) {
  const table = Array.isArray(values) ? values : [];
  const columns = columnsOf(table[0], fields);
  const rows = [];
  for (let i = 1; i < table.length; i++) {
    const cells = table[i] || [];
    const row = { row: i + 1 };
    let any = false;
    for (const f of fields) {
      const index = columns[f.key];
      const raw = index >= 0 ? cells[index] : "";
      row[f.key] = keep && keep[f.key] ? keep[f.key](raw) : text(raw);
      if (text(row[f.key])) any = true;
    }
    if (any) rows.push(row);
  }
  return { columns, rows };
}

const bodyText = (value) => String(value === null || value === undefined ? "" : value).replace(/\r\n/g, "\n");

const parseTemplates = (values) => parseRows(values, TEMPLATE_FIELDS, { body: bodyText });
const parsePrograms = (values) => parseRows(values, PROGRAM_FIELDS);
const parseInstitutes = (values) => parseRows(values, INSTITUTE_FIELDS);

/* The rows a new tab starts with: its headers and the standard text. */
function seedRows(kind) {
  if (kind === "template") {
    return [HEADERS.template, ...RESULTS.map(result => [result, DEFAULT_TEMPLATE[result].subject, DEFAULT_TEMPLATE[result].body])];
  }
  if (kind === "programs") {
    return [HEADERS.programs, ...DEFAULT_PROGRAMS.map(p => PROGRAM_FIELDS.map(f => p[f.key] || ""))];
  }
  if (kind === "institutes") {
    return [HEADERS.institutes, ...DEFAULT_INSTITUTES.map(i => INSTITUTE_FIELDS.map(f => i[f.key] || ""))];
  }
  throw new Error(`Unknown e-mail tab: ${kind}`);
}

/* ---------- what is typed on the page ---------- */

/* One line: no line breaks, no control characters. */
function cleanLine(value, max) {
  return String(value === null || value === undefined ? "" : value)
    .replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max || 300);
}

/* The message: line breaks are kept, everything else that is not printable goes. */
function cleanBody(value, max) {
  return bodyText(value)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .trim().slice(0, max || 30000);
}

function cleanFields(fields, input) {
  const out = {};
  for (const f of fields) out[f.key] = cleanLine(input && input[f.key], f.max);
  return out;
}

/* ---------- making the e-mail ---------- */

const OPTIONAL = new Set(["FB GROUP"]);
/* The words that own a block of lines: when the first of them is empty, the
   labels below it are empty too, so the block goes together. */
const BLOCK_HEADS = new Set(["BANK NAME"]);
const withBlock = (key) => BLOCK_HEADS.has(key);
const TOKEN = /\[([A-Za-z][A-Za-z ]*)\]/g;
const keyOf = (name) => String(name).toUpperCase().replace(/\s+/g, " ").trim();

function valuesOf(ctx) {
  const student = (ctx && ctx.student) || {};
  const program = (ctx && ctx.program) || {};
  const institute = (ctx && ctx.institute) || {};
  return {
    NAME: student.name,
    "FIRST NAME": student.firstName,
    GRADE: student.grade,
    "EXAM DATE": student.examDate,
    RESULT: ctx && ctx.result,
    PROGRAM: program.program,
    "PROGRAM NAME": program.programName,
    "EXAM NAME": program.examName,
    DESIGNATION: program.designation,
    "FORMS LINK": program.formsLink,
    "MEMBERSHIP EMAIL": program.membershipEmail,
    "APPLICATION SUBJECT": program.applicationSubject,
    "FB GROUP": program.fbGroupLink,
    INSTITUTE: program.institute || institute.institute,
    "INSTITUTE NAME": institute.instituteName,
    "BANK NAME": institute.bankName,
    "ACCOUNT NAME": institute.accountName,
    "ACCOUNT NUMBER": institute.accountNumber
  };
}

/* template: { subject, body }; ctx: { result, student, program, institute }
   -> { subject, body, missing, unknown }
     missing  the words of the template that have no value yet
     unknown  words in square brackets that are not placeholders (kept as they are) */
function render(template, ctx) {
  const tpl = template || {};
  const map = valuesOf(ctx || {});
  const missing = [];
  const missingKeys = new Set();
  const unknown = [];
  const unknownKeys = new Set();
  const blank = (key) => !text(map[key]);
  const fill = (source) => String(source === null || source === undefined ? "" : source).replace(TOKEN, (whole, name) => {
    const key = keyOf(name);
    if (!Object.prototype.hasOwnProperty.call(map, key)) {
      if (!unknownKeys.has(key)) { unknownKeys.add(key); unknown.push(name); }
      return whole;
    }
    const value = map[key];
    const out = value === null || value === undefined ? "" : String(value);
    if (!out.trim() && !OPTIONAL.has(key) && !missingKeys.has(key)) { missingKeys.add(key); missing.push(name); }
    return out;
  });
  /* A group of lines that has a word with no value loses the whole group: the
     title above it, the lines it governs, down to the next blank line. An
     optional word is one of these; so is the bank: when a program names an
     institute that has no bank details, "Bank Details: / Bank Name: / Account
     Name: / Account Number:" would otherwise go out as labels with nothing
     after them. The e-mail is still blocked for the missing account number;
     the preview is simply not a torn page. */
  const block = (line) => {
    TOKEN.lastIndex = 0;
    let m;
    while ((m = TOKEN.exec(line))) {
      const key = keyOf(m[1]);
      if ((OPTIONAL.has(key) || withBlock(key)) && blank(key)) return key;
    }
    return "";
  };
  const lines = bodyText(tpl.body).split("\n");
  /* Mark the groups that go: each one runs from the line before the empty
     word (its title, if that line is words and a colon) to the blank line. */
  const gone = new Array(lines.length).fill(false);
  lines.forEach((line, at) => {
    if (!block(line)) return;
    let start = at;
    const above = lines[at - 1];
    if (above && /[A-Za-z][A-Za-z ]*:\s*$/.test(above) && !TOKEN.test(above)) start = at - 1;
    else if (above && /[A-Za-z][A-Za-z ]*:\s*$/.test(above)) start = at - 1;
    TOKEN.lastIndex = 0;
    let end = at;
    while (end + 1 < lines.length && lines[end + 1].trim()) end += 1;
    for (let i = start; i <= end; i += 1) gone[i] = true;
  });
  /* A block that was taken out still owes its words: an e-mail must not go
     quiet about a bank account it forgot to fill. The block goes from the
     preview; its words stay in "missing", so the send is blocked. */
  lines.forEach((line, at) => {
    if (!gone[at]) return;
    TOKEN.lastIndex = 0;
    let m;
    while ((m = TOKEN.exec(line))) {
      const key = keyOf(m[1]);
      if (!Object.prototype.hasOwnProperty.call(map, key)) continue;
      if (blank(key) && !OPTIONAL.has(key) && !missingKeys.has(key)) { missingKeys.add(key); missing.push(m[1]); }
    }
  });
  const kept = lines.filter((line, at) => !gone[at]);
  const body = kept.map(fill).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { subject: fill(tpl.subject), body, missing, unknown };
}

module.exports = {
  TABS,
  RESULTS,
  KINDS,
  TEMPLATE_FIELDS,
  PROGRAM_FIELDS,
  INSTITUTE_FIELDS,
  TEMPLATE_HEADERS: HEADERS.template,
  PROGRAM_HEADERS: HEADERS.programs,
  INSTITUTE_HEADERS: HEADERS.institutes,
  HEADERS,
  DEFAULT_TEMPLATE,
  DEFAULT_PROGRAMS,
  DEFAULT_INSTITUTES,
  PLACEHOLDERS,
  parseTemplates,
  parsePrograms,
  parseInstitutes,
  seedRows,
  cleanLine,
  cleanBody,
  cleanFields,
  render
};
