const {test} = require('node:test');
const assert = require('node:assert/strict');
const {HEADERS, pageListPlan} = require('../api/_existing_pages');
const batch = {students:[{email:'one@example.com',fullName:'ADA SANTOS',program:'NCB',batch:'153',result:'PASSED',grade:'88.00%',certNumber:'CERT1'}]};
const row = ['ADA SANTOS, NCB','ADA SANTOS','Published','1234567890123456789','https://www.example.com/p/ada.html','one@example.com','NCB','PASSED'];

test('the eight existing Blogger columns need no batch, poster, QR or new page', () => {
  const plan = pageListPlan([HEADERS,row], batch);
  assert.equal(plan[0].state, 'needs_page_verification');
  assert.deepEqual(plan[0].reasons, []);
});
test('duplicated identities, wrong titles and failed results remain held', () => {
  const other = [...row]; other[0] = 'ADA SANTOS, CBLP'; other[7] = 'FAILED';
  const plan = pageListPlan([HEADERS,row,other], batch);
  assert.ok(plan.every(x => x.state === 'held'));
  assert.ok(plan[0].reasons.includes('duplicate email in uploaded list'));
  assert.ok(plan[1].reasons.includes('duplicate page ID in uploaded list'));
  assert.ok(plan[1].reasons.includes('title differs from student and program'));
  assert.ok(plan[1].reasons.includes('listed result differs from saved result'));
});
test('missing or duplicate header is rejected, including in empty files', () => {
  assert.throws(() => pageListPlan([HEADERS.slice(1)], batch), /TITLE NAME/);
  assert.throws(() => pageListPlan([[...HEADERS, 'EMAIL']], batch), /EMAIL/);
});
