/* The fixed "this concern is overdue" notice (api/_mailer.js).
   Run with:  node --test tests/*.test.js */

const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

process.env.CONCERNS_PUBLIC_URL = "https://controlcenter.acti.ph";
const mailer = require(path.join(__dirname, "..", "api/_mailer.js"));

const TICKET = {
  ticketId: "TKT-2026-0002",
  status: "On-Process",
  student: "Juan Dela Cruz",
  email: "student@example.com",
  phone: "09171234567",
  program: "BSA",
  batch: "12",
  concerns: "Payment",
  description: "I paid twice.",
  subCategories: ["Cannot access quiz"]
};

test("overdueMail: the subject and the text name the ticket, the days and the target date", () => {
  const mail = mailer.overdueMail(TICKET, { targetDate: "2026-12-01", daysOverdue: 3, handlers: ["Abi", "Sarah"] });
  assert.equal(mail.subject, "Ticket #TKT-2026-0002 \u2013 Overdue by 3 days");
  assert.equal(mail.to, undefined, "the caller chooses the recipients");
  assert.match(mail.text, /^This concern is overdue/);
  assert.match(mail.text, /The target date has passed and the concern is still open\./);
  assert.match(mail.text, /Ticket number: TKT-2026-0002/);
  assert.match(mail.text, /Status: On-Process/);
  assert.match(mail.text, /Student: Juan Dela Cruz/);
  assert.match(mail.text, /Email: student@example\.com/);
  assert.match(mail.text, /Phone: 09171234567/);
  assert.match(mail.text, /Program \/ Batch: BSA - Batch 12/);
  assert.match(mail.text, /Concern: Payment/);
  assert.match(mail.text, /Sub-category: Cannot access quiz/);
  assert.match(mail.text, /Description: I paid twice\./);
  assert.match(mail.text, /Target date: Dec 1, 2026/);
  assert.match(mail.text, /Days overdue: 3 days/);
  assert.match(mail.text, /Can be handled by: Abi \/ Sarah/);
  assert.match(mail.text, /Open the dashboard: https:\/\/controlcenter\.acti\.ph\/dashboard\.html#\/studentconcerns/);
  assert.match(mail.html, /TKT-2026-0002/);
  assert.match(mail.html, /Dec 1, 2026/);
});

test("overdueMail: one day reads as a single day and details that are missing are left out", () => {
  const mail = mailer.overdueMail({ ticketId: "TKT-2026-0003" }, { targetDate: "2026-12-03", daysOverdue: 1 });
  assert.equal(mail.subject, "Ticket #TKT-2026-0003 \u2013 Overdue by 1 day");
  assert.match(mail.text, /Days overdue: 1 day/);
  assert.match(mail.text, /Target date: Dec 3, 2026/);
  assert.ok(!/Status:/.test(mail.text));
  assert.ok(!/Student:/.test(mail.text));
  assert.ok(!/Can be handled by:/.test(mail.text));
});

test("overdueMail: nothing a student wrote can break the HTML", () => {
  const mail = mailer.overdueMail(
    { ...TICKET, student: "<script>alert(1)</script>", description: "<b>x</b>" },
    { targetDate: "2026-12-01", daysOverdue: 2 }
  );
  assert.ok(!mail.html.includes("<script>"));
  assert.ok(!mail.html.includes("<b>x</b>"));
  assert.match(mail.html, /&lt;script&gt;/);
  assert.match(mail.text, /Student: <script>alert\(1\)<\/script>/);
});

test("overdueMail: without a public address there is no dashboard button", () => {
  const saved = process.env.CONCERNS_PUBLIC_URL;
  delete process.env.CONCERNS_PUBLIC_URL;
  try {
    const mail = mailer.overdueMail(TICKET, { targetDate: "2026-12-01", daysOverdue: 2 });
    assert.ok(!/Open the dashboard/.test(mail.text));
    assert.ok(!/Open the dashboard/.test(mail.html));
  } finally {
    process.env.CONCERNS_PUBLIC_URL = saved;
  }
});
