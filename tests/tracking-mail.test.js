const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const tracking = require(path.join(ROOT, "api/_tracking-mail.js"));

const RECORD = {
  id: "app_1",
  type: "membership",
  email: "ana@example.invalid",
  firstName: "Ana", middleName: "Maria", lastName: "Cruz",
  program: "CJB", batch: "CJB BATCH 7",
  certificateNumber: "CJB-7",
  shippingAddress: "123 Rizal St, Dagupan City, Pangasinan",
  awarding: {
    program: "CJB", programName: "Certified Junior Bookkeeper", designation: "Certified Junior Bookkeeper",
    institute: "NCBI", instituteName: "National Certified Bookkeepers Institute, Inc."
  },
  shipping: { courier: "J&T", trackingNumber: "JT0012345678", shippedAt: "2026-12-21T02:00:00.000Z" }
};

test("the tracking notice says who, which courier, which number, and where it is going", () => {
  const subject = tracking.subject(RECORD);
  assert.match(subject, /ACTI membership card is on its way/);
  assert.match(subject, /J&T JT0012345678/);

  const text = tracking.text(RECORD);
  assert.match(text, /^Hello Ana Maria Cruz,/m);
  assert.match(text, /handed to J&T\./);
  assert.match(text, /Tracking number: JT0012345678/);
  assert.match(text, /123 Rizal St, Dagupan City/);
  assert.match(text, /Awarded by: National Certified Bookkeepers Institute, Inc\. — Certified Junior Bookkeeper/);
  assert.match(text, /Certificate no\.: CJB-7/);
  assert.match(text, /reply to this message/, "the member is told what to do if nothing arrives");

  const html = tracking.html(RECORD);
  assert.match(html, /assets\/acti-logo\.png/);
  assert.match(html, /JT0012345678/);
  assert.match(html, /Tracking number/);
  assert.match(html, /role="presentation"/, "it is letter-like, not a stray table");
});

test("a notice never invents a line it was not given", () => {
  const bare = require(path.join(ROOT, "api/_tracking-template.js")).valuesFor({ email: "x@example.invalid", firstName: "Ben", lastName: "Reyes" });
  assert.equal(bare.institute, "");
  assert.equal(bare.tracking, "");
  assert.equal(bare.address, "");
  const text = tracking.text({ email: "x@example.invalid", firstName: "Ben", lastName: "Reyes" });
  assert.match(text, /handed to the courier/);
  assert.doesNotMatch(text, /undefined|null/);
  assert.doesNotMatch(text, /Awarded by/);

  /* a member's own words are escaped, never pasted in as markup */
  const html = tracking.html({ ...RECORD, firstName: "<b>Ana</b>", shippingAddress: "A & B <script>" });
  assert.match(html, /&lt;b&gt;Ana&lt;\/b&gt;/);
  assert.match(html, /A &amp; B &lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
});
