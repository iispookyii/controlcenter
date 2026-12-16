const { test } = require('node:test');
const assert = require('node:assert/strict');
const { planExistingResults, resolveExistingScope, scopeBatch, resultRowKey, resultCorrections } = require('../api/_existing_results');
const scope = {program:'NCB', batch:'153'};
const registration = () => ({byEmail:new Map([
  ['one@example.com', {firstName:'Ada', lastName:'Santos'}],
  ['two@example.com', {firstName:'Ben', lastName:'Cruz'}]
]), duplicates:[]});

test('existing-student results plan does not require a roster, poster, page, QR or consent', () => {
  const rows = [{line:2,sourceEmail:'one@example.com',firstName:'Ada',lastName:'Santos',grade:'90'},
    {line:3,sourceEmail:'two@example.com',firstName:'Ben',lastName:'Cruz',grade:'60'}];
  const result = planExistingResults(rows, registration(), scope);
  assert.equal(result.ready, 2);
  assert.deepEqual(result.students.map(x => x.result), ['PASSED','FAILED']);
  assert.deepEqual(result.students.map(x => x.grade), ['90.00%','60.00%']);
});

test('holds duplicates, missing registration, mismatched scope, names and conflicting results', () => {
  const reg = registration(); reg.duplicates.push('two@example.com');
  const rows = [
    {line:2,sourceEmail:'one@example.com',firstName:'Ada',lastName:'Santos',grade:'90'},
    {line:3,sourceEmail:'one@example.com',firstName:'Ada',lastName:'Other',grade:'60',result:'PASSED'},
    {line:4,sourceEmail:'two@example.com',firstName:'Ben',lastName:'Cruz',program:'CBLP',grade:'110'},
    {line:5,sourceEmail:'missing@example.com',grade:'90'}
  ];
  const p = planExistingResults(rows, reg, scope);
  assert.equal(p.ready, 0); assert.equal(p.held, 4);
  assert.ok(p.students[0].reasons.includes('duplicate email in results'));
  assert.ok(p.students[1].reasons.includes('result name differs from registration'));
  assert.ok(p.students[1].reasons.includes('result conflicts with grade'));
  assert.ok(p.students[2].reasons.includes('multiple registration records'));
  assert.ok(p.students[2].reasons.includes('program differs from selected scope'));
  assert.ok(p.students[2].reasons.includes('grade is invalid or outside 0–100%'));
  assert.ok(p.students[3].reasons.includes('registration match not found'));
});

test('scope detection prioritizes unique row values and recognizes equivalent batches', () => {
  const out = resolveExistingScope([{program:'Certified Business Law Paralegal', batch:'CBLP BATCH 10'}, {program:'CBLP', batch:'10'}], ['Exam results'], {}, []);
  assert.equal(out.program, 'CBLP'); assert.equal(out.batch, '10'); assert.equal(out.from, 'the link'); assert.equal(out.ambiguous, false);
  assert.equal(scopeBatch('NCB BATCH 153'), '153');
});

test('scope detection uses workbook or tab names without guessing unrelated numbers', () => {
  const title = resolveExistingScope([], ['CBLP 10 (1).xlsx', 'PASSED + FAILED'], {}, []);
  assert.equal(title.program, 'CBLP'); assert.equal(title.batch, '10');
  const tab = resolveExistingScope([], ['Exam results', 'NCB BATCH 153'], {}, []);
  assert.equal(tab.program, 'NCB'); assert.equal(tab.batch, '153');
  const generic = resolveExistingScope([], ['01 - Exam List'], {}, []);
  assert.equal(generic.program, ''); assert.equal(generic.batch, ''); assert.equal(generic.missing, true);
});

test('ambiguous and conflicting scope is held instead of silently choosing another cohort', () => {
  const rows = [{program:'NCB',batch:'153'}, {program:'CBLP',batch:'10'}];
  const ambiguous = resolveExistingScope(rows, ['Exam results'], {}, []);
  assert.equal(ambiguous.program, ''); assert.equal(ambiguous.batch, ''); assert.equal(ambiguous.ambiguous, true);
  const selected = resolveExistingScope(rows, ['Exam results'], {program:'NCB',batch:'153'}, []);
  assert.equal(selected.program, 'NCB'); assert.equal(selected.batch, '153'); assert.equal(selected.ambiguous, true);
  const conflict = resolveExistingScope([{program:'CBLP',batch:'10'}], ['Exam results'], {program:'NCB',batch:'153'}, []);
  assert.equal(conflict.conflict, true); assert.equal(conflict.program, ''); assert.equal(conflict.batch, '');
});

test('Phase 2 corrects a result email only against an exact registration name and program and retains the source', () => {
  const reg = {byEmail:new Map([
    ['one@example.com',{firstName:'Ada',lastName:'Santos',program:'NCB - NATIONAL CERTIFIED BOOKKEEPER'}],
    ['two@example.com',{firstName:'Ben',lastName:'Cruz',program:'NCB'}]
  ]), duplicates:[]};
  const row = {line:2,sourceEmail:'wrong@example.com',fullName:'Santos, Ada',grade:'90'};
  const key = resultRowKey(row, scope);
  const base = planExistingResults([row], reg, scope).students[0];
  assert.equal(base.status, 'held'); assert.deepEqual(base.registrationCandidates, [{email:'one@example.com',fullName:'ADA SANTOS'}]);
  const fixed = planExistingResults([row], reg, scope, 75, {emailOverrides:{[key]:'ONE@example.com'}}).students[0];
  assert.equal(fixed.status, 'ready'); assert.equal(fixed.email, 'one@example.com'); assert.equal(fixed.sourceEmail, 'wrong@example.com'); assert.equal(fixed.emailCorrected, true);
  const wrong = planExistingResults([row], reg, scope, 75, {emailOverrides:{[key]:'two@example.com'}}).students[0];
  assert.equal(wrong.status, 'held'); assert.ok(wrong.reasons.includes('correct email belongs to a different registration name'));
  const missing = planExistingResults([row], reg, scope, 75, {emailOverrides:{[key]:'missing@example.com'}}).students[0];
  assert.equal(missing.status, 'held'); assert.ok(missing.reasons.includes('correct email has no registration match'));
  const invalid = planExistingResults([row], reg, scope, 75, {emailOverrides:{[key]:'invalid'}}).students[0];
  assert.equal(invalid.status, 'held'); assert.ok(invalid.reasons.includes('correct email is invalid; enter a registration email'));
  const stale = planExistingResults([{...row,line:3}], reg, scope, 75, {emailOverrides:{[key]:'one@example.com'}}).students[0];
  assert.equal(stale.status, 'held'); assert.equal(stale.email, 'wrong@example.com');
  const correction = resultCorrections({students:[fixed]}, {}, {email:'staff@example.com'})[key];
  assert.equal(correction.sourceEmail, 'wrong@example.com'); assert.equal(correction.email, 'one@example.com'); assert.equal(correction.by, 'staff@example.com');
});

test('a middle initial in a result first-name field is not a different person', () => {
  const reg = {byEmail:new Map([['abo@example.com',{firstName:'Khatrisse Joy',middleName:'Untalan',lastName:'Abo',program:'CBLP - CERTIFIED BUSINESS LAW PARALEGALS'}]]), duplicates:[]};
  const row = {line:2,sourceEmail:'abo@example.com',firstName:'Khatrisse Joy U.',middleName:'Untalan',lastName:'Abo',fullName:'Abo, Khatrisse Joy U.',grade:'88'};
  const p = planExistingResults([row], reg, {program:'CBLP',batch:'10'});
  assert.equal(p.ready, 1); assert.equal(p.students[0].fullName, 'KHATRISSE JOY U. ABO'); assert.deepEqual(p.students[0].reasons, []);
});

test('identical registration copies require Phase 2 confirmation; differing copies stay held', () => {
  const record = {email:'abo@example.com',firstName:'Khatrisse Joy',middleName:'Untalan',lastName:'Abo',program:'CBLP - CERTIFIED BUSINESS LAW PARALEGALS',timestamp:'2026-11-04T17:04:23'};
  const reg = {byEmail:new Map([['abo@example.com',{...record,tab:'SOURCE'}]]), recordsByEmail:new Map([['abo@example.com',[{...record,tab:'SOURCE'},{...record,tab:'Mga Tugon sa Form 1'}]]]), duplicates:['abo@example.com']};
  const row = {line:2,sourceEmail:'abo@example.com',firstName:'Khatrisse Joy U.',middleName:'Untalan',lastName:'Abo',grade:'88'};
  const base = planExistingResults([row], reg, {program:'CBLP',batch:'10'}).students[0];
  assert.equal(base.status, 'held'); assert.ok(base.reasons.includes('multiple registration records')); assert.equal(base.registrationReview.kind, 'identical_copies');
  const fixed = planExistingResults([row], reg, {program:'CBLP',batch:'10'}, 75, {identityConfirmations:{[base.rowKey]:base.registrationReview.fingerprint}}).students[0];
  assert.equal(fixed.status, 'ready'); assert.equal(fixed.registrationConfirmed, true);
  const bad = planExistingResults([row], reg, {program:'CBLP',batch:'10'}, 75, {identityConfirmations:{[base.rowKey]:'forged'}}).students[0];
  assert.equal(bad.status, 'held');
  reg.recordsByEmail.get('abo@example.com')[1].timestamp = '2026-11-05T17:04:23';
  const changed = planExistingResults([row], reg, {program:'CBLP',batch:'10'}, 75, {identityConfirmations:{[base.rowKey]:base.registrationReview.fingerprint}}).students[0];
  assert.equal(changed.status, 'held'); assert.equal(changed.registrationReview, undefined);
});
