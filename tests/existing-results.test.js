const { test } = require('node:test');
const assert = require('node:assert/strict');
const { planExistingResults, resolveExistingScope, scopeBatch } = require('../api/_existing_results');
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
