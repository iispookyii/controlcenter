/* The Student Concerns summary report: the KPI per staff, the lists for a date
   range, and the PDF file itself (js/concernsReport.js + js/pdf.js).
   Run with:  node --test tests/*.test.js */

const test = require("node:test");
const assert = require("node:assert/strict");
const MiniPDF = require("../js/pdf.js");
const Report = require("../js/concernsReport.js");

const ticket = (over) => Object.assign({
  ticketId: "TKT-2026-0001", status: "Pending", submitted: "2026-12-01 09:00", student: "Juan Dela Cruz",
  concerns: "Learning Management System (LMS)", handlers: "Ten / Sarah", answers: [], attachments: [],
  resolvedBy: "", resolvedAt: "", complexity: ""
}, over);

const pdfText = (bytes) => Buffer.from(bytes).toString("latin1");

/* A PDF is only useful if a reader can find every object: check the cross-reference table */
function assertValidPdf(bytes) {
  const text = pdfText(bytes);
  assert.ok(text.startsWith("%PDF-1.4\n"), "header");
  assert.ok(text.trimEnd().endsWith("%%EOF"), "end of file");
  const start = /startxref\n(\d+)\n%%EOF/.exec(text);
  assert.ok(start, "startxref");
  const xref = Number(start[1]);
  assert.equal(text.slice(xref, xref + 4), "xref", "startxref points at the table");
  const head = /xref\n0 (\d+)\n/.exec(text.slice(xref));
  assert.ok(head, "xref header");
  const count = Number(head[1]);
  const entries = text.slice(xref + head[0].length).split("\n");
  assert.equal(entries[0], "0000000000 65535 f ", "free object");
  for (let i = 1; i < count; i++) {
    const m = /^(\d{10}) 00000 n $/.exec(entries[i]);
    assert.ok(m, `xref entry ${i}: ${JSON.stringify(entries[i])}`);
    const at = Number(m[1]);
    assert.equal(text.slice(at, at + String(i).length + 6), `${i} 0 obj`, `object ${i} is at its offset`);
  }
  const pages = /\/Type \/Pages \/Kids \[([^\]]*)\] \/Count (\d+)/.exec(text);
  assert.ok(pages, "page tree");
  const kids = pages[1].trim().split(/\s+/).filter(Boolean);
  assert.equal(kids.length, Number(pages[2]) * 3, "every page is listed");
  assert.ok(kids.every((token, i) => (i % 3 === 2 ? token === "R" : /^\d+$/.test(token))), "each reference is 'n 0 R'");
  return { text, pageCount: Number(pages[2]) };
}

/* ---------- levels and points ---------- */

test("complexity: Low = 1, Medium = 2, High = 3, whatever the case", () => {
  assert.deepEqual(Report.complexityLevel("Low"), { level: "Low", points: 1, known: true, missing: false, raw: "Low" });
  assert.equal(Report.complexityLevel("medium").points, 2);
  assert.equal(Report.complexityLevel(" HIGH ").level, "High");
});

test("complexity: an empty or unknown cell is Medium, and says so", () => {
  const blank = Report.complexityLevel("");
  assert.equal(blank.level, "Medium");
  assert.equal(blank.points, 2);
  assert.equal(blank.known, false);
  assert.equal(blank.missing, true);
  const other = Report.complexityLevel("Very high");
  assert.equal(other.level, "Medium");
  assert.equal(other.known, false);
  assert.equal(other.missing, false);
});

test("urgency: the processing time of the category gives the level", () => {
  assert.equal(Report.processingDays("within 24 hours"), 1);
  assert.equal(Report.processingDays("24 hours"), 1);
  assert.equal(Report.processingDays("within 48 hours"), 2);
  assert.equal(Report.processingDays("2-3 days"), 3);
  assert.equal(Report.processingDays("3-6 weeks"), 42);
  assert.equal(Report.processingDays(""), null);
  assert.equal(Report.processingDays("as soon as possible"), null);
  const level = (processingTime) => Report.urgencyOf(ticket({ processingTime }));
  assert.deepEqual([level("within 24 hours").level, level("within 48 hours").level, level("2-3 days").level, level("3-6 weeks").level],
    ["High", "Medium", "Medium", "Low"]);
  const high = level("within 24 hours");
  assert.deepEqual({ points: high.points, why: high.why, time: high.time }, { points: 3, why: "time", time: "within 24 hours" });
});

test("urgency: words in what the student wrote make it High or Low", () => {
  const level = (over) => Report.urgencyOf(ticket(over));
  // time pressure, exams, blockers, money at risk — in English and in Tagalog
  for (const description of ["I need this today", "ASAP po", "I cannot access the quiz", "can't access my account", "my account is locked",
    "refund not received", "I was charged twice", "board exam next week", "kailangan ko ngayon", "kailangan agad"]) {
    const u = level({ description, processingTime: "2-3 days" });
    assert.equal(u.level, "High", description);
    assert.equal(u.why, "word", description);
  }
  for (const description of ["Not urgent, just asking", "no rush", "inquiry about the schedule", "feedback on the video", "hindi naman urgent", "pwedeng hintayin"]) {
    const u = level({ description, processingTime: "within 24 hours" });
    assert.equal(u.level, "Low", description);
    assert.equal(u.why, "word", description);
  }
  // the sub-categories ticked and the other answers count too
  assert.equal(level({ subCategories: ["Cannot access quiz"], processingTime: "2-3 days" }).level, "High");
  assert.equal(level({ answers: [{ label: "Level of Urgency", value: "Urgent" }] }).level, "High");
  assert.equal(level({ answers: [{ label: "Level of Urgency", value: "Not urgent" }] }).level, "Low");
  // ... but the wording of a question does not: "Quiz number/Module/Video" is not a quiz concern
  assert.equal(level({ answers: [{ label: "Quiz number/Module/Video", value: "Module 3" }], processingTime: "2-3 days" }).level, "Medium");
  // ... and neither is the name of the category: its processing time already speaks for it
  assert.equal(level({ concerns: "Class/Exam", processingTime: "within 48 hours" }).level, "Medium");
  // an urgent word wins over a calm one; a negated urgent word does not count
  assert.equal(level({ description: "not urgent but I cannot access the quiz" }).level, "High");
  assert.equal(level({ description: "hindi naman urgent" }).level, "Low");
  // the word that decided is reported
  assert.equal(level({ description: "I cannot access the quiz" }).word, "quiz");
  assert.equal(level({ description: "no rush" }).word, "no rush");
});

test("urgency: nothing known is Medium, and says so", () => {
  const none = Report.urgencyOf(ticket({}));
  assert.deepEqual({ level: none.level, points: none.points, why: none.why, known: none.known }, { level: "Medium", points: 2, why: "default", known: false });
  // the wording alone ("High", "Low") is not a word of the rules
  assert.equal(Report.urgencyOf(ticket({ answers: [{ label: "Level of Urgency", value: "High" }] })).why, "default");
  assert.equal(Report.urgencyLabel({ urgency: "High", urgencyPoints: 3 }), "High = 3");
  assert.equal(Report.urgencyReason({ urgencyWhy: "word", urgencyWord: "quiz" }), "word \"quiz\"");
  assert.equal(Report.urgencyReason({ urgencyWhy: "time", urgencyTime: "within 24 hours" }), "processing time \"within 24 hours\"");
  assert.equal(Report.urgencyReason({ urgencyWhy: "default" }), "no word, no processing time");
});

/* ---------- dates ---------- */

test("dates are compared as written in the sheet, without a time-zone shift", () => {
  assert.equal(Report.dateOf("2026-12-04 14:48"), "2026-12-04");
  assert.equal(Report.dateOf("2026-12-04"), "2026-12-04");
  assert.equal(Report.dateOf("2026-12-4 9:05"), "2026-12-04");
  assert.equal(Report.dateOf("12/4/2026 14:48:25"), "2026-12-04");
  assert.equal(Report.dateOf("2026-12-04T06:48:29.000Z"), "2026-12-04");
  assert.equal(Report.dateOf(""), "");
  assert.equal(Report.dateOf(null), "");
  assert.equal(Report.inRange("2026-12-01", "2026-12-01", "2026-12-31"), true);
  assert.equal(Report.inRange("2026-11-30", "2026-12-01", "2026-12-31"), false);
  assert.equal(Report.inRange("2027-01-01", "2026-12-01", "2026-12-31"), false);
  assert.equal(Report.inRange("", "2026-12-01", "2026-12-31"), false);
});

test("the default period is the month of today", () => {
  assert.deepEqual(Report.monthRange(new Date(2026, 11, 4)), { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(Report.monthRange(new Date(2026, 1, 10)), { from: "2026-02-01", to: "2026-02-28" });
  assert.deepEqual(Report.monthRange(new Date(2024, 1, 10)), { from: "2024-02-01", to: "2024-02-29" }, "a leap year");
  assert.equal(Report.rangeLabel("2026-12-01", "2026-12-31"), "December 1, 2026 to December 31, 2026");
  assert.equal(Report.rangeLabel("2026-12-04", "2026-12-04"), "December 4, 2026");
  assert.equal(Report.rangeLabel("", ""), "All dates");
  assert.equal(Report.shortDate("2026-12-04 14:48", true), "Dec 4, 2026 14:48");
  assert.equal(Report.shortDate("2026-12-04 14:48"), "Dec 4, 2026");
});

/* ---------- the report ---------- */

const sample = () => [
  ticket({ ticketId: "TKT-2026-0001", status: "Resolved", resolvedBy: "Ten", resolvedAt: "2026-12-02 10:00", complexity: "High", processingTime: "within 24 hours" }),
  ticket({ ticketId: "TKT-2026-0002", status: "Resolved", resolvedBy: "ten", resolvedAt: "2026-12-03 10:00", complexity: "Low", processingTime: "2-3 days", description: "Not urgent, just asking" }),
  ticket({ ticketId: "TKT-2026-0003", status: "Resolved", resolvedBy: "Sarah", resolvedAt: "2026-12-03 15:00", complexity: "", processingTime: "" }),
  ticket({ ticketId: "TKT-2026-0004", status: "Resolved", resolvedBy: "", resolvedAt: "2026-12-04 15:00", complexity: "Medium", processingTime: "3-6 weeks" }),
  ticket({ ticketId: "TKT-2026-0005", status: "Resolved", resolvedBy: "Sarah", resolvedAt: "2026-11-20 10:00", complexity: "High", processingTime: "within 48 hours" }),
  ticket({ ticketId: "TKT-2026-0006", status: "Pending", submitted: "2026-12-04 14:48" }),
  ticket({ ticketId: "TKT-2026-0007", status: "On-Process", submitted: "2026-12-02 09:00", concerns: "Certificate" }),
  ticket({ ticketId: "TKT-2026-0008", status: "Needs More Proof/Details", submitted: "2026-12-03 09:00" }),
  ticket({ ticketId: "TKT-2026-0009", status: "Pending", submitted: "2026-11-15 09:00", concerns: "Refund" }),
  ticket({ ticketId: "TKT-2026-0010", status: "Resolved", resolvedBy: "Ten", complexity: "High", processingTime: "within 48 hours", description: "I cannot access the quiz" })
];

test("the KPI per staff adds complexity points and urgency points of the tickets resolved in the period", () => {
  const report = Report.build(sample(), ["Ten", "Sarah", "Eds"], { from: "2026-12-01", to: "2026-12-31" });
  // Ten: High 3 + High 3 (within 24 hours), Low 1 + Low 1 ("not urgent"), and the ticket
  // without a Resolved At date (High 3 + High 3 for "cannot access"), counted on the day it was submitted
  const ten = report.kpi.find(r => r.name === "Ten");
  assert.deepEqual({ resolved: ten.resolved, complexity: ten.complexity, urgency: ten.urgency, indicator: ten.indicator },
    { resolved: 3, complexity: 7, urgency: 7, indicator: 14 });
  assert.deepEqual(ten.levels, { Low: 1, Medium: 0, High: 2 });
  // Sarah: no Complexity (Medium 2) + nothing known (Medium 2)
  const sarah = report.kpi.find(r => r.name === "Sarah");
  assert.deepEqual({ resolved: sarah.resolved, indicator: sarah.indicator }, { resolved: 1, indicator: 4 });
  // a staff member without a resolved ticket is still listed
  assert.deepEqual(report.kpi.find(r => r.name === "Eds"), { name: "Eds", resolved: 0, shared: 0, complexity: 0, urgency: 0, indicator: 0, levels: { Low: 0, Medium: 0, High: 0 } });
  // "ten" in the sheet is Ten in the staff list, in the KPI and in the list of resolved concerns
  const second = report.groups.resolved.find(r => r.ticketId === "TKT-2026-0002");
  assert.equal(second.resolvedBy, "Ten");
  assert.equal(second.admin, "Ten");
  // sorted by indicator; the ticket without a resolver has its own row
  assert.deepEqual(report.kpi.map(r => r.name), ["Ten", "Sarah", "Not recorded", "Eds"]);
  assert.deepEqual(report.totals, { resolved: 5, shared: 0, complexity: 11, urgency: 10, indicator: 21 });
  assert.equal(report.kpi.reduce((n, r) => n + r.indicator, 0), report.totals.indicator);
});

test("resolved tickets count by the date they were resolved; open tickets by the date they were submitted", () => {
  const report = Report.build(sample(), [], { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(report.groups.resolved.map(r => r.ticketId), ["TKT-2026-0010", "TKT-2026-0001", "TKT-2026-0002", "TKT-2026-0003", "TKT-2026-0004"]);
  assert.equal(report.groups.resolved[0].date, "2026-12-01", "no Resolved At: the day it was submitted");
  assert.equal(report.groups.resolved[1].date, "2026-12-02");
  assert.deepEqual(report.groups.pending.map(r => r.ticketId), ["TKT-2026-0006"]);
  assert.deepEqual(report.groups.onProcess.map(r => r.ticketId), ["TKT-2026-0007"]);
  assert.deepEqual(report.groups.needsInfo.map(r => r.ticketId), ["TKT-2026-0008"]);
  assert.deepEqual(report.groups.otherOpen.map(r => r.ticketId), ["TKT-2026-0009"], "an open ticket from November is not hidden");
  assert.deepEqual(report.counts, { resolved: 5, onProcess: 1, needsInfo: 1, pending: 1, otherOpen: 1, total: 8 });
  assert.equal(report.range.label, "December 1, 2026 to December 31, 2026");
});

test("the admin of an open concern is the category's \"Can be handled by\"", () => {
  const report = Report.build(sample(), [], { from: "2026-12-01", to: "2026-12-31" });
  assert.equal(report.groups.pending[0].admin, "Ten / Sarah");
  assert.equal(report.groups.onProcess[0].admin, "Ten / Sarah");
  assert.equal(report.groups.resolved[0].admin, "Ten");
  assert.equal(report.groups.resolved[0].resolvedBy, "Ten");
});

test("the notes say what was assumed", () => {
  const report = Report.build(sample(), [], { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(report.notes, { assumedComplexity: 1, defaultUrgency: 1, noResolver: 1, resolvedWithoutDate: 0, datedByFallback: 1, shared: 0 });
  assert.deepEqual(report.urgencyLevels, { Low: 2, Medium: 1, High: 2 });
  const lines = Report.methodLines(report);
  assert.match(lines[0], /KPI indicator = complexity points \+ urgency points/);
  assert.match(lines[1], /Urgency is set by the system/);
  assert.match(lines[2], /Urgency levels counted: High = 3 ×2; Medium = 2 ×1; Low = 1 ×2\./);
  assert.equal(lines.length, 7, "KPI, the urgency rule, the levels counted and four notes");
  assert.ok(lines.some(l => /1 resolved ticket\(s\) have no Complexity/.test(l)));
  assert.ok(lines.some(l => /1 resolved ticket\(s\) have no urgency word and no processing time/.test(l)));
  assert.ok(lines.some(l => /no Resolved By/.test(l)));
  assert.ok(lines.some(l => /1 resolved ticket\(s\) have no Resolved At date and are counted on the date they were last updated or submitted/.test(l)));
  assert.ok(!lines.some(l => /no date at all/.test(l)));
});

test("a resolved ticket without any date is left out, and the report says so", () => {
  const report = Report.build([
    ticket({ ticketId: "TKT-2026-0011", status: "Resolved", submitted: "", resolvedBy: "Ten" }),
    ticket({ ticketId: "TKT-2026-0012", status: "Resolved", submitted: "2026-12-01 09:00", statusUpdated: "2026-12-02 17:00", resolvedBy: "Ten" })
  ], [], { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(report.groups.resolved.map(r => r.ticketId), ["TKT-2026-0012"]);
  assert.equal(report.groups.resolved[0].date, "2026-12-02", "no Resolved At: the day the status last changed");
  assert.equal(report.notes.resolvedWithoutDate, 1);
  assert.equal(report.notes.datedByFallback, 1);
  assert.ok(Report.methodLines(report).some(l => /1 resolved ticket\(s\) have no date at all and are not in this report/.test(l)));
});

test("an open range takes everything", () => {
  const report = Report.build(sample(), [], { from: "", to: "" });
  assert.equal(report.counts.resolved, 6);
  assert.equal(report.counts.otherOpen, 0);
  assert.equal(report.counts.total, 10);
  const december = Report.build(sample(), [], { from: "2026-12-02", to: "2026-12-03" });
  assert.deepEqual(december.groups.resolved.map(r => r.ticketId), ["TKT-2026-0001", "TKT-2026-0002", "TKT-2026-0003"]);
  assert.deepEqual(december.groups.onProcess.map(r => r.ticketId), ["TKT-2026-0007"]);
  assert.deepEqual(december.groups.needsInfo.map(r => r.ticketId), ["TKT-2026-0008"]);
  assert.deepEqual(december.groups.otherOpen.map(r => r.ticketId), ["TKT-2026-0009", "TKT-2026-0006"], "oldest first");
  const empty = Report.build([], [], { from: "2026-12-01", to: "2026-12-31" });
  assert.equal(empty.kpi.length, 0);
  assert.deepEqual(empty.totals, { resolved: 0, shared: 0, complexity: 0, urgency: 0, indicator: 0 });
});

/* ---------- the PDF writer ---------- */

test("text is written as WinAnsi; what the font cannot show becomes plain text", () => {
  assert.deepEqual(Array.from(MiniPDF.toBytes("Aé—")), [65, 0xE9, 0x97]);
  assert.deepEqual(Array.from(MiniPDF.toBytes("₱1,500")), Array.from("PHP 1,500", c => c.charCodeAt(0)));
  assert.deepEqual(Array.from(MiniPDF.toBytes("a😀b")), [97, 63, 98]);
  assert.deepEqual(Array.from(MiniPDF.toBytes("tab\there")), Array.from("tab here", c => c.charCodeAt(0)));
  assert.deepEqual(Array.from(MiniPDF.toBytes(null)), []);
});

test("text width uses the Helvetica widths", () => {
  assert.equal(Math.round(MiniPDF.widthOf(MiniPDF.toBytes("A"), 10) * 100) / 100, 6.67);
  assert.equal(Math.round(MiniPDF.widthOf(MiniPDF.toBytes(" "), 10) * 100) / 100, 2.78);
  assert.equal(Math.round(MiniPDF.widthOf(MiniPDF.toBytes("AV"), 10) * 100) / 100, 13.34);
  const doc = new MiniPDF();
  assert.equal(Math.round(doc.textWidth("Hello", 10, true) * 100) / 100, 24.45);
  assert.equal(Math.round(doc.textWidth("Hello", 10, false) * 100) / 100, 22.78);
});

test("wrap keeps words whole, breaks a long word, and cuts with an ellipsis", () => {
  const doc = new MiniPDF();
  assert.deepEqual(doc.wrap("the quick brown fox", 100, 10, false), ["the quick brown fox"]);
  assert.deepEqual(doc.wrap("the quick brown fox", 60, 10, false), ["the quick", "brown fox"]);
  assert.deepEqual(doc.wrap("one\ntwo", 100, 10, false), ["one", "two"]);
  const long = doc.wrap("A".repeat(60), 60, 10, false); // 60 pt hold 8 letters of 6.67 pt
  assert.equal(long.length, 8);
  assert.ok(long.slice(0, 7).every(l => l.length === 8));
  assert.equal(long[7], "AAAA");
  const cut = doc.wrap("the quick brown fox jumps over the lazy dog", 60, 10, false, 2);
  assert.equal(cut.length, 2);
  assert.ok(cut[1].endsWith("…"));
  assert.ok(doc.textWidth(cut[1], 10, false) <= 60);
});

test("the file: objects, cross-reference table, page tree, footer", () => {
  const doc = new MiniPDF({ title: "Report (draft)", author: "ACTI \\ Control", subject: "Ünïcode" });
  doc.footerText = "ACTI Control Center";
  doc.text("Hello (world) \\ end", doc.margin, doc.y, { size: 12, bold: true });
  doc.newPage();
  doc.text("Second page", doc.margin, doc.y, { size: 12 });
  const { text, pageCount } = assertValidPdf(doc.output());
  assert.equal(pageCount, 2);
  assert.ok(text.includes("/Title (Report \\(draft\\))"), "parentheses are escaped");
  assert.ok(text.includes("/Author (ACTI \\\\ Control)"), "a backslash is escaped");
  assert.ok(text.includes("/Subject (\\334n\\357code)"), "Latin-1 letters are octal");
  assert.ok(text.includes("(Hello \\(world\\) \\\\ end) Tj"));
  assert.ok(text.includes("(Page 1 of 2)") && text.includes("(Page 2 of 2)"));
  assert.ok(text.includes("/BaseFont /Helvetica-Bold"));
  assert.ok(text.includes("BT /F2 12.00 Tf"));
});

test("a table breaks across pages and repeats its header", () => {
  const doc = new MiniPDF({ margin: 40 });
  doc.table({
    columns: [{ title: "Ticket", width: 80 }, { title: "Student", width: 120 }, { title: "Pts", width: 40, align: "right" }],
    rows: Array.from({ length: 120 }, (_, i) => [`TKT-${i + 1}`, "Student " + (i + 1), i % 7]),
    boldRows: [119],
    zebra: true
  });
  const { text, pageCount } = assertValidPdf(doc.output());
  assert.ok(pageCount >= 2);
  assert.equal((text.match(/\(Ticket\) Tj/g) || []).length, pageCount, "one header per page");
  assert.equal((text.match(/\(TKT-\d+\) Tj/g) || []).length, 120);
  assert.ok(text.includes("BT /F2 8.00 Tf"), "the totals row is bold");
  assert.equal(doc.pages.length, pageCount);
});

test("an empty table says so", () => {
  const doc = new MiniPDF();
  doc.table({ columns: [{ title: "Ticket", width: 80 }], rows: [], emptyText: "No concern was resolved in this period." });
  const { text } = assertValidPdf(doc.output());
  assert.ok(text.includes("(No concern was resolved in this period.) Tj"));
  assert.ok(!text.includes("(Ticket) Tj"));
});

/* ---------- the report as a PDF ---------- */

test("the report PDF holds the period, the KPI, the three lists and the admins", () => {
  const report = Report.build(sample(), ["Ten", "Sarah"], { from: "2026-12-01", to: "2026-12-31" });
  const bytes = Report.toPdf(report, MiniPDF, { preparedBy: "Charmaine M. Mallillin", generatedAt: new Date(2026, 11, 4, 15, 30) });
  assert.ok(bytes instanceof Uint8Array);
  const { text } = assertValidPdf(bytes);
  assert.ok(text.includes("(Student Concerns Report) Tj"));
  assert.ok(text.includes("(Period: December 1, 2026 to December 31, 2026) Tj"));
  assert.ok(text.includes("(Generated Dec 4, 2026 15:30 by Charmaine M. Mallillin from the Student Concerns Google Sheet.) Tj"));
  assert.ok(text.includes("(KPI per staff) Tj"));
  assert.ok(text.includes("(KPI indicator) Tj"));
  assert.ok(text.includes("(Total) Tj"));
  assert.ok(text.includes("(Resolved concerns \\(5\\)) Tj"));
  assert.ok(text.includes("(On-Process concerns \\(1\\)) Tj"));
  assert.ok(text.includes("(Needs More Proof / Details \\(1\\)) Tj"));
  assert.ok(text.includes("(Pending concerns \\(1\\)) Tj"));
  assert.ok(text.includes("(Open concerns submitted outside this period \\(1\\)) Tj"));
  assert.ok(text.includes("(No concern was resolved in this period.)") === false);
  // the tickets of the period are there, the November one is not
  for (const id of ["TKT-2026-0001", "TKT-2026-0002", "TKT-2026-0003", "TKT-2026-0004", "TKT-2026-0006", "TKT-2026-0007", "TKT-2026-0008", "TKT-2026-0009", "TKT-2026-0010"]) {
    assert.ok(text.includes(`(${id}) Tj`), id);
  }
  assert.ok(!text.includes("(TKT-2026-0005) Tj"), "the ticket resolved in November");
  // the admin columns
  assert.ok(text.includes("(Ten / Sarah) Tj"), "the handlers of the category");
  assert.ok(text.includes("(Not recorded) Tj"));
  // complexity and urgency with their points
  assert.ok(text.includes("(High = 3) Tj") && text.includes("(Low = 1) Tj") && text.includes("(Medium = 2) Tj"));
  assert.ok(text.includes("(Urgency is set by the system, not by staff."), "the PDF says how urgency was decided");
  assert.ok(text.includes("(ACTI Control Center - prepared by Charmaine M. Mallillin) Tj"));
  assert.ok(text.includes("/Title (Student Concerns Report - December 1, 2026 to December 31, 2026)"));
  assert.ok(text.includes("x" + "1000") === false && text.includes("(KPI indicator = complexity points + urgency points"));
});

test("the report PDF needs the PDF writer", () => {
  const report = Report.build([], [], {});
  assert.throws(() => Report.toPdf(report, null), /js\/pdf\.js/);
});

test("an empty period still gives a readable file", () => {
  const report = Report.build([], ["Ten"], { from: "2026-01-01", to: "2026-01-31" });
  const { text, pageCount } = assertValidPdf(Report.toPdf(report, MiniPDF, {}));
  assert.equal(pageCount, 1);
  assert.ok(text.includes("(No concern was resolved in this period.) Tj"));
  assert.ok(text.includes("(Ten) Tj"));
  assert.ok(text.includes("(Period: January 1, 2026 to January 31, 2026) Tj"));
});
