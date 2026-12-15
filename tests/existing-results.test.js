const { test } = require('node:test');
const assert = require('node:assert/strict');
const { planExistingResults } = require('../api/_existing_results');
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
