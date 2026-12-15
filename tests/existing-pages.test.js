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
  assert.ok(plan[0].reasons.includes('duplicate email in linked list'));
  assert.ok(plan[1].reasons.includes('duplicate page ID in linked list'));
  assert.ok(plan[1].reasons.includes('title differs from student and program'));
  assert.ok(plan[1].reasons.includes('listed result differs from saved result'));
});
test('missing or duplicate header is rejected, including in empty files', () => {
  assert.throws(() => pageListPlan([HEADERS.slice(1)], batch), /TITLE NAME/);
  assert.throws(() => pageListPlan([[...HEADERS, 'EMAIL']], batch), /EMAIL/);
});

test('blank linked RESULT uses the saved Phase 2 result without inferring a pass', () => {
  const blank = [...row]; blank[7] = '';
  assert.equal(pageListPlan([HEADERS, blank], batch)[0].state, 'needs_page_verification');
  const failedBatch = {students:[{...batch.students[0], result:'FAILED'}]};
  const failed = pageListPlan([HEADERS, blank], failedBatch)[0];
  assert.equal(failed.state, 'held');
  assert.ok(failed.reasons.includes('saved result is not PASSED'));
  blank[7] = 'PENDING';
  assert.ok(pageListPlan([HEADERS, blank], batch)[0].reasons.includes('listed result differs from saved result'));
});

test('PAGE ID is exact text only; rounded numeric cells and scientific notation are never expanded', () => {
  const {exactPageId} = require('../api/_existing_pages');
  assert.equal(exactPageId('1687838082956185875'), '1687838082956185875');
  assert.equal(exactPageId('1.68783808295618E+18'), '');
  assert.equal(exactPageId(1687838082956185900), '');
  assert.equal(exactPageId('1687838082956185900', 'n'), '');
  const numeric = [...row]; numeric[3] = '1687838082956185900';
  const held = pageListPlan([HEADERS, numeric], batch, {types:[[],['','','','n']]})[0];
  assert.equal(held.exactId, ''); assert.equal(held.state, 'held');
  const override = pageListPlan([HEADERS, numeric], batch, {types:[[],['','','','n']], overrides:{'one@example.com':'1687838082956185875'}})[0];
  assert.equal(override.exactId, '1687838082956185875'); assert.equal(override.idSource, 'staff exact ID');
  assert.equal(override.state, 'needs_page_verification');
});
