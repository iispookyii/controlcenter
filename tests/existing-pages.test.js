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

test('held Phase 2 identities and linked email aliases never match saved ready students', () => {
  const saved = {...batch, held:[{email:'held@example.com',fullName:'HELD STUDENT',program:'NCB',batch:'153',reasons:['multiple registration records']}]};
  const held = [...row]; held[0] = 'HELD STUDENT, NCB'; held[1] = 'HELD STUDENT'; held[3] = '2234567890123456789'; held[4] = 'https://www.example.com/p/held.html'; held[5] = 'held@example.com';
  const mismatch = [...row]; mismatch[3] = '3234567890123456789'; mismatch[4] = 'https://www.example.com/p/different.html'; mismatch[5] = 'different@example.com';
  const plan = pageListPlan([HEADERS, held, mismatch], saved);
  assert.equal(plan[0].state, 'held'); assert.equal(plan[0].student, null);
  assert.ok(plan[0].reasons.includes('no matching saved student and program'));
  assert.equal(plan[1].state, 'held'); assert.equal(plan[1].student, null);
  assert.ok(plan[1].reasons.includes('no matching saved student and program'));
});

test('duplicate email in the linked list is detected across programs without guessing a match', () => {
  const other = [...row]; other[0] = 'ADA SANTOS, CIAS'; other[3] = '2234567890123456789'; other[4] = 'https://www.example.com/p/other.html'; other[6] = 'CIAS';
  const plan = pageListPlan([HEADERS, row, other], batch);
  assert.ok(plan.every(x => x.state === 'held' && x.reasons.includes('duplicate email in linked list')));
  assert.ok(plan[1].reasons.includes('no matching saved student and program'));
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

test('a correct email is explicit per shared row and matches saved results by name and program', () => {
  const wrong = [...row]; wrong[5] = 'different@example.com';
  const base = pageListPlan([HEADERS, wrong], batch)[0];
  assert.equal(base.state, 'held'); assert.equal(base.student, null);
  assert.equal(base.sourceEmail, 'different@example.com'); assert.equal(base.email, 'different@example.com');
  assert.deepEqual(base.nameMatch, {email:'one@example.com', fullName:'ADA SANTOS'});
  const corrected = pageListPlan([HEADERS, wrong], batch, {emailOverrides:{[base.rowKey]:'ONE@example.com'}})[0];
  assert.equal(corrected.state, 'needs_page_verification'); assert.equal(corrected.student.email, 'one@example.com');
  assert.equal(corrected.sourceEmail, 'different@example.com'); assert.equal(corrected.email, 'one@example.com'); assert.equal(corrected.emailCorrected, true);
  assert.equal(corrected.rowKey, base.rowKey);
  const stale = pageListPlan([HEADERS, [...wrong.slice(0,4), 'https://www.example.com/p/changed.html', ...wrong.slice(5)]], batch, {emailOverrides:{[base.rowKey]:'one@example.com'}})[0];
  assert.notEqual(stale.rowKey, base.rowKey); assert.equal(stale.email, 'different@example.com'); assert.equal(stale.student, null);
  const legacy = pageListPlan([HEADERS, wrong], batch, {emailOverrides:{'different@example.com':'one@example.com'}})[0];
  assert.equal(legacy.email, 'one@example.com'); assert.equal(legacy.state, 'needs_page_verification');
});

test('blank linked email and row-specific exact IDs can be corrected without guessing or aliasing', () => {
  const blank = [...row]; blank[3] = '1.68783808295618E+18'; blank[5] = '';
  const base = pageListPlan([HEADERS, blank], batch)[0];
  assert.equal(base.state, 'held'); assert.equal(base.exactId, ''); assert.equal(base.email, '');
  assert.deepEqual(base.nameMatch, {email:'one@example.com', fullName:'ADA SANTOS'});
  const fixed = pageListPlan([HEADERS, blank], batch, {emailOverrides:{[base.rowKey]:'one@example.com'}, overrides:{[base.rowKey]:'1687838082956185875'}})[0];
  assert.equal(fixed.state, 'needs_page_verification'); assert.equal(fixed.exactId, '1687838082956185875'); assert.equal(fixed.idSource, 'staff exact ID');
  assert.equal(fixed.sourceEmail, ''); assert.equal(fixed.email, 'one@example.com');
  const invalid = pageListPlan([HEADERS, blank], batch, {emailOverrides:{[base.rowKey]:'not-an-email'}})[0];
  assert.equal(invalid.state, 'held'); assert.equal(invalid.student, null); assert.equal(invalid.email, '');
  assert.ok(invalid.reasons.includes('staff correct email is invalid; enter the email from saved Phase 2 results'));
});

test('held Phase 2 identities and ambiguous names are never bypassed by a correct-email field', () => {
  const heldStudent = {email:'held@example.com',fullName:'ADA SANTOS',program:'NCB',batch:'153',reasons:['multiple registration records']};
  const saved = {...batch, held:[heldStudent]};
  const wrong = [...row]; wrong[5] = 'different@example.com';
  const base = pageListPlan([HEADERS, wrong], saved)[0];
  assert.equal(base.nameMatch, null); assert.equal(base.phase2Held, true);
  const corrected = pageListPlan([HEADERS, wrong], saved, {emailOverrides:{[base.rowKey]:'one@example.com'}})[0];
  assert.equal(corrected.state, 'held'); assert.ok(corrected.reasons.includes('same name is held in Phase 2; resolve the saved registration/result there'));
  const heldEmail = [...row]; heldEmail[5] = 'held@example.com';
  const held = pageListPlan([HEADERS, heldEmail], saved)[0];
  assert.equal(held.state, 'held'); assert.equal(held.student, null); assert.equal(held.phase2Held, true);
  assert.ok(held.reasons.includes('this email is held in Phase 2; resolve the saved registration/result there'));
  const alias = pageListPlan([HEADERS, heldEmail], saved, {emailOverrides:{[held.rowKey]:'one@example.com'}})[0];
  assert.equal(alias.state, 'held'); assert.ok(alias.reasons.includes('this email is held in Phase 2; resolve the saved registration/result there'));
});

test('explicit row corrections cannot redirect an already matched email or collide with another linked row', () => {
  const another = {...batch.students[0], email:'another@example.com'};
  const saved = {students:[...batch.students, another]};
  const base = pageListPlan([HEADERS, row], saved)[0];
  assert.equal(base.nameMatch, null);
  const redirect = pageListPlan([HEADERS, row], saved, {emailOverrides:{[base.rowKey]:'another@example.com'}})[0];
  assert.equal(redirect.state, 'held'); assert.ok(redirect.reasons.includes('linked email already matches a different saved student; review Phase 2 before changing'));
  const second = [...row]; second[3] = '2234567890123456789'; second[4] = 'https://www.example.com/p/second.html'; second[5] = 'wrong@example.com';
  const plan = pageListPlan([HEADERS, row, second], batch);
  const collision = pageListPlan([HEADERS, row, second], batch, {emailOverrides:{[plan[1].rowKey]:'one@example.com'}});
  assert.ok(collision.every(x => x.state === 'held' && x.reasons.includes('duplicate email in linked list')));
});

test('duplicate linked emails cannot use a legacy email-keyed override; row keys disambiguate explicit corrections', () => {
  const second = [...row]; second[3] = '2234567890123456789'; second[4] = 'https://www.example.com/p/second.html';
  const plan = pageListPlan([HEADERS, row, second], batch);
  assert.notEqual(plan[0].rowKey, plan[1].rowKey);
  const legacy = pageListPlan([HEADERS, row, second], batch, {overrides:{'one@example.com':'3234567890123456789'}});
  assert.equal(legacy[0].exactId, row[3]); assert.equal(legacy[1].exactId, second[3]);
  const targeted = pageListPlan([HEADERS, row, second], batch, {overrides:{[plan[1].rowKey]:'3234567890123456789'}});
  assert.equal(targeted[0].exactId, row[3]); assert.equal(targeted[1].exactId, '3234567890123456789');
});

test('a previously confirmed email is reused only for the identical verified row, Page ID and URL', () => {
  const wrong = [...row]; wrong[5] = 'different@example.com';
  const base = pageListPlan([HEADERS, wrong], batch)[0];
  const prior = {status:'VERIFIED',emailCorrected:true,rowKey:base.rowKey,sourceEmail:'different@example.com',email:'one@example.com',pageId:row[3],linkedPageId:row[3],url:row[4]};
  const reused = pageListPlan([HEADERS, wrong], batch, {savedCorrections:[prior]})[0];
  assert.equal(reused.state, 'needs_page_verification'); assert.equal(reused.email, 'one@example.com'); assert.equal(reused.emailCorrectionSource, 'previously verified link');
  for (const changed of [{...prior,status:'REVIEW'}, {...prior,pageId:'2234567890123456789'}, {...prior,url:'https://www.example.com/p/other.html'}, {...prior,rowKey:'wrong_key'}]) {
    const held = pageListPlan([HEADERS, wrong], batch, {savedCorrections:[changed]})[0];
    assert.equal(held.state, 'held'); assert.equal(held.email, 'different@example.com');
  }
  const explicit = pageListPlan([HEADERS, wrong], batch, {savedCorrections:[prior],emailOverrides:{[base.rowKey]:''}})[0];
  assert.equal(explicit.email, 'different@example.com'); assert.equal(explicit.state, 'held');
});

test('repeated header-like rows are not treated as students', () => {
  const repeated = ['TITLE NAME','FULL NAME','PAGE STATUS','PAGE ID','LIVE URL','email','PROGRAM','RESULT'];
  const plan = pageListPlan([HEADERS, repeated, row], batch);
  assert.equal(plan.length, 1); assert.equal(plan[0].fullName, 'ADA SANTOS'); assert.equal(plan[0].line, 3);
});
