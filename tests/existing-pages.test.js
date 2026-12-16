const {test} = require('node:test');
const assert = require('node:assert/strict');
const {HEADERS, exactPageId, pageListPlan, pageNameMatches, pageTitleMatches} = require('../api/_existing_pages');
const batch = {students:[{email:'one@example.com',fullName:'ADA SANTOS',program:'NCB',batch:'153',result:'PASSED',grade:'88.00%',certNumber:'CERT1'}]};
const row = ['ADA SANTOS, NCB','ADA SANTOS','Published','1234567890123456789','https://www.example.com/p/ada.html','one@example.com','NCB','PASSED'];
const changed = (values) => Object.assign([...row], values);

test('the eight existing Blogger columns need no batch, poster, QR or new page', () => {
  const plan = pageListPlan([HEADERS,row], batch);
  assert.equal(plan[0].state, 'needs_page_verification');
  assert.deepEqual(plan[0].reasons, []);
});

test('duplicated identities, wrong titles and failed results remain held', () => {
  const other = changed({0:'ADA SANTOS, CBLP',7:'FAILED'});
  const plan = pageListPlan([HEADERS,row,other], batch);
  assert.ok(plan.every(x => x.state === 'held'));
  assert.ok(plan[0].reasons.includes('duplicate email in linked list for this program'));
  assert.ok(plan[1].reasons.includes('duplicate page ID in linked list'));
  assert.ok(plan[1].reasons.includes('title differs from student and program'));
  assert.ok(plan[1].reasons.includes('listed result differs from saved result'));
});

test('missing or duplicate header is rejected, including in empty files', () => {
  assert.throws(() => pageListPlan([HEADERS.slice(1)], batch), /TITLE NAME/);
  assert.throws(() => pageListPlan([[...HEADERS, 'EMAIL']], batch), /EMAIL/);
});

test('blank linked RESULT uses the saved Phase 2 result without inferring a pass', () => {
  const blank = changed({7:''});
  assert.equal(pageListPlan([HEADERS, blank], batch)[0].state, 'needs_page_verification');
  const failedBatch = {students:[{...batch.students[0], result:'FAILED'}]};
  assert.ok(pageListPlan([HEADERS, blank], failedBatch)[0].reasons.includes('saved result is not PASSED'));
  blank[7] = 'PENDING';
  assert.ok(pageListPlan([HEADERS, blank], batch)[0].reasons.includes('listed result differs from saved result'));
});

test('an unverified held Phase 2 identity stays held but a unique ready name supplies a wrong linked email automatically', () => {
  const saved = {...batch, held:[{email:'held@example.com',fullName:'HELD STUDENT',program:'NCB',batch:'153',reasons:['multiple registration records']}]};
  const held = changed({0:'HELD STUDENT, NCB',1:'HELD STUDENT',3:'2234567890123456789',4:'https://www.example.com/p/held.html',5:'held@example.com'});
  const mismatch = changed({3:'3234567890123456789',4:'https://www.example.com/p/different.html',5:'different@example.com'});
  const plan = pageListPlan([HEADERS, held, mismatch], saved);
  assert.equal(plan[0].state, 'held'); assert.equal(plan[0].student, null);
  assert.ok(plan[0].reasons.includes('no matching saved student and program'));
  assert.equal(plan[1].state, 'needs_page_verification'); assert.equal(plan[1].student.email, 'one@example.com');
  assert.equal(plan[1].email, 'one@example.com'); assert.equal(plan[1].sourceEmail, 'different@example.com');
  assert.equal(plan[1].emailCorrectionSource, 'Phase 2 saved result');
});

test('duplicate linked emails are scoped to a program, and duplicate page IDs remain global', () => {
  const other = changed({0:'ADA SANTOS, CIAS',3:'2234567890123456789',4:'https://www.example.com/p/other.html',6:'CIAS'});
  const plan = pageListPlan([HEADERS,row,other], batch);
  assert.equal(plan[0].state, 'needs_page_verification'); assert.deepEqual(plan[0].reasons, []);
  assert.equal(plan[1].state, 'held'); assert.ok(plan[1].reasons.includes('no matching saved student and program'));
  assert.ok(plan.every(x => !x.reasons.some(r => r.includes('duplicate email'))));
  const sameId = changed({0:'ADA SANTOS, CIAS',6:'CIAS'});
  assert.ok(pageListPlan([HEADERS,row,sameId], batch).every(x => x.reasons.includes('duplicate page ID in linked list')));
  const another = {email:'two@example.com',fullName:'BEN CRUZ',program:'NCB',batch:'153',result:'PASSED',grade:'80%',certNumber:'CERT2'};
  const sameSource = changed({0:'BEN CRUZ, NCB',1:'BEN CRUZ',3:'2234567890123456789',4:'https://www.example.com/p/ben.html',5:'wrong@example.com'});
  const wrong = changed({5:'wrong@example.com'});
  assert.ok(pageListPlan([HEADERS,wrong,sameSource], {students:[...batch.students,another]}).every(x => x.state === 'held' && x.reasons.includes('duplicate email in linked list for this program')));
});

test('a legacy email-keyed exact ID applies only to the selected program when CIAS repeats the email', () => {
  const cblp = {...batch.students[0], program:'CBLP',batch:'10'};
  const linked = changed({0:'ADA SANTOS, CBLP',3:'1.68783808295618E+18',6:'CBLP'});
  const cias = changed({0:'ADA SANTOS, CIAS',3:'2234567890123456789',4:'https://www.example.com/p/cias.html',6:'CIAS'});
  const plan = pageListPlan([HEADERS,linked,cias], {scope:{program:'CBLP',batch:'10'},students:[cblp]}, {overrides:{'one@example.com':'1687838082956185875'}});
  assert.equal(plan[0].exactId,'1687838082956185875'); assert.equal(plan[0].state,'needs_page_verification');
  assert.equal(plan[1].exactId,'2234567890123456789'); assert.ok(plan.every(x => !x.reasons.some(r => r.includes('duplicate email'))));
});

test('PAGE ID is exact text only; rounded numeric cells and scientific notation are never expanded', () => {
  assert.equal(exactPageId('1687838082956185875'), '1687838082956185875');
  assert.equal(exactPageId('1.68783808295618E+18'), '');
  assert.equal(exactPageId(1687838082956185900), '');
  assert.equal(exactPageId('1687838082956185900', 'n'), '');
  const numeric = changed({3:'1687838082956185900'});
  const held = pageListPlan([HEADERS,numeric], batch, {types:[[],['','','','n']]})[0];
  assert.equal(held.exactId, ''); assert.equal(held.state, 'held');
  const override = pageListPlan([HEADERS,numeric], batch, {types:[[],['','','','n']], overrides:{'one@example.com':'1687838082956185875'}})[0];
  assert.equal(override.exactId, '1687838082956185875'); assert.equal(override.idSource, 'staff exact ID');
  assert.equal(override.state, 'needs_page_verification');
});

test('Phase 2 supplies a wrong linked email automatically by unique exact saved name and program', () => {
  const wrong = changed({5:'different@example.com'});
  const base = pageListPlan([HEADERS,wrong], batch)[0];
  assert.equal(base.state, 'needs_page_verification'); assert.equal(base.student.email, 'one@example.com');
  assert.equal(base.sourceEmail, 'different@example.com'); assert.equal(base.email, 'one@example.com');
  assert.equal(base.emailCorrected, true); assert.equal(base.emailCorrectionSource, 'Phase 2 saved result');
  assert.deepEqual(base.nameMatch, {email:'one@example.com',fullName:'ADA SANTOS'});
  const ignored = pageListPlan([HEADERS,wrong], batch, {emailOverrides:{[base.rowKey]:'other@example.com'}})[0];
  assert.equal(ignored.email, 'one@example.com'); assert.equal(ignored.state, 'needs_page_verification');
  const other = changed({0:'DIFFERENT STUDENT, NCB',1:'DIFFERENT STUDENT',5:'different@example.com'});
  const held = pageListPlan([HEADERS,other], batch)[0];
  assert.equal(held.state, 'held'); assert.equal(held.student, null); assert.equal(held.email, 'different@example.com');
});

test('blank linked email is supplied by Phase 2; exact ID remains independently recoverable', () => {
  const blank = changed({3:'1.68783808295618E+18',5:''});
  const base = pageListPlan([HEADERS,blank], batch)[0];
  assert.equal(base.state, 'held'); assert.equal(base.exactId, ''); assert.equal(base.email, 'one@example.com');
  assert.equal(base.sourceEmail, ''); assert.equal(base.student.email, 'one@example.com');
  const fixed = pageListPlan([HEADERS,blank], batch, {overrides:{[base.rowKey]:'1687838082956185875'}})[0];
  assert.equal(fixed.state, 'needs_page_verification'); assert.equal(fixed.exactId, '1687838082956185875');
  assert.equal(fixed.idSource, 'staff exact ID'); assert.equal(fixed.sourceEmail, ''); assert.equal(fixed.email, 'one@example.com');
});

test('ambiguous identities stay held even when one matching name is held in Phase 2', () => {
  const heldStudent = {email:'held@example.com',fullName:'ADA SANTOS',program:'NCB',batch:'153',reasons:['multiple registration records']};
  const saved = {...batch, held:[heldStudent]};
  const wrong = changed({5:'different@example.com'});
  const base = pageListPlan([HEADERS,wrong], saved)[0];
  assert.equal(base.nameMatch, null); assert.equal(base.phase2Held, true); assert.equal(base.state, 'held');
  assert.ok(base.reasons.includes('multiple saved students match'));
  const heldEmail = changed({5:'held@example.com'});
  const held = pageListPlan([HEADERS,heldEmail], saved)[0];
  assert.equal(held.state, 'held'); assert.equal(held.student, null); assert.equal(held.phase2Held, true);
  assert.ok(held.reasons.includes('saved registration identity is ambiguous or conflicts; verify the official result'));
  const alias = pageListPlan([HEADERS,heldEmail], saved, {emailOverrides:{[held.rowKey]:'one@example.com'}})[0];
  assert.equal(alias.state, 'held'); assert.equal(alias.email, 'held@example.com');
  const duplicateName = {students:[...batch.students, {...batch.students[0], email:'other@example.com'}]};
  const ambiguous = pageListPlan([HEADERS,wrong], duplicateName)[0];
  assert.equal(ambiguous.state, 'held'); assert.equal(ambiguous.email, 'different@example.com'); assert.equal(ambiguous.student, null);
  assert.ok(ambiguous.reasons.includes('multiple saved students match'));
  const direct = pageListPlan([HEADERS,row], duplicateName)[0];
  assert.equal(direct.state, 'held'); assert.equal(direct.student, null);
});

test('a linked email assigned to another saved student is never redirected by name', () => {
  const another = {...batch.students[0], email:'another@example.com',fullName:'BEN CRUZ'};
  const wrong = changed({5:'another@example.com'});
  const plan = pageListPlan([HEADERS,wrong], {students:[...batch.students,another]})[0];
  assert.equal(plan.state, 'held'); assert.equal(plan.email, 'another@example.com');
  assert.ok(plan.reasons.includes('full name differs from saved student'));
});

test('duplicate linked emails cannot use a legacy email-keyed ID override; row keys disambiguate exact IDs', () => {
  const second = changed({3:'2234567890123456789',4:'https://www.example.com/p/second.html'});
  const plan = pageListPlan([HEADERS,row,second], batch);
  assert.notEqual(plan[0].rowKey, plan[1].rowKey);
  const legacy = pageListPlan([HEADERS,row,second], batch, {overrides:{'one@example.com':'3234567890123456789'}});
  assert.equal(legacy[0].exactId, row[3]); assert.equal(legacy[1].exactId, second[3]);
  const targeted = pageListPlan([HEADERS,row,second], batch, {overrides:{[plan[1].rowKey]:'3234567890123456789'}});
  assert.equal(targeted[0].exactId, row[3]); assert.equal(targeted[1].exactId, '3234567890123456789');
});

test('history labels an exact previously verified link but never supplies or blocks a Phase 2 email', () => {
  const wrong = changed({5:'different@example.com'});
  const base = pageListPlan([HEADERS,wrong], batch)[0];
  const prior = {status:'VERIFIED',emailCorrected:true,rowKey:base.rowKey,sourceEmail:'different@example.com',email:'one@example.com',pageId:row[3],linkedPageId:row[3],url:row[4]};
  const reused = pageListPlan([HEADERS,wrong], batch, {savedCorrections:[prior]})[0];
  assert.equal(reused.state, 'needs_page_verification'); assert.equal(reused.emailCorrectionSource, 'previously verified link');
  for (const changedRecord of [{...prior,status:'REVIEW'}, {...prior,pageId:'2234567890123456789'}, {...prior,url:'https://www.example.com/p/other.html'}, {...prior,rowKey:'wrong_key'}]) {
    const out = pageListPlan([HEADERS,wrong], batch, {savedCorrections:[changedRecord]})[0];
    assert.equal(out.state, 'needs_page_verification'); assert.equal(out.email, 'one@example.com'); assert.equal(out.emailCorrectionSource, 'Phase 2 saved result');
  }
});

test('first and last names match when Blogger omits a middle name, but conflicting names stay held', () => {
  const saved = {students:[{...batch.students[0], fullName:'KHATRISSE JOY U. ABO', email:'abo@example.com'}]};
  const linked = changed({0:'KHATRISSE JOY ABO, NCB',1:'KHATRISSE JOY ABO',5:'wrong@example.com'});
  let plan = pageListPlan([HEADERS,linked], saved)[0];
  assert.equal(plan.state, 'needs_page_verification'); assert.equal(plan.email, 'abo@example.com');
  assert.equal(pageNameMatches('Abo,Khatrisse Joy U.', 'KHATRISSE JOY ABO'), true);
  assert.equal(pageNameMatches('KHATRISSE JOY UNTALAN ABO', 'KHATRISSE JOY U. ABO'), true);
  assert.equal(pageNameMatches('KHATRISSE JOY M. ABO', 'KHATRISSE JOY U. ABO'), false);
  assert.equal(pageNameMatches('KHATRISSE MARIE ABO', 'KHATRISSE JOY U. ABO'), false);
  assert.equal(pageNameMatches('MARIA CLARA DE LA CRUZ', 'DE LA CRUZ, MARIA CLARA'), true);
  assert.equal(pageNameMatches('KHATRISSE JOY UNTALAN ABO', {firstName:'Khatrisse Joy',middleName:'U.',lastName:'Abo'}), true);
  assert.equal(pageNameMatches('KHATRISSE JOY M. ABO', {firstName:'Khatrisse Joy',middleName:'U.',lastName:'Abo'}), false);
  assert.equal(pageNameMatches('ADA DE LA CRUZ SANTOS', {firstName:'Ada',middleName:'De La Cruz',lastName:'Santos'}), true);
  assert.equal(pageNameMatches('ADA SANTOS', {firstName:'Ada',middleName:'N/A',lastName:'Santos'}), true);
  assert.equal(pageTitleMatches('ABO, KHATRISSE JOY, NCB', saved.students[0], 'NCB'), true);
  assert.equal(pageTitleMatches('KHATRISSE JOY ABO, CBLP', saved.students[0], 'NCB'), false);
  const conflict = changed({0:'KHATRISSE JOY M. ABO, NCB',1:'KHATRISSE JOY M. ABO',5:'abo@example.com'});
  plan = pageListPlan([HEADERS,conflict], saved)[0];
  assert.equal(plan.state, 'held'); assert.ok(plan.reasons.includes('full name differs from saved student'));
  const other = {...saved.students[0], email:'other@example.com', fullName:'KHATRISSE JOY M. ABO'};
  plan = pageListPlan([HEADERS,linked], {students:[...saved.students,other]})[0];
  assert.equal(plan.state, 'held'); assert.ok(plan.reasons.includes('multiple saved students match'));
});

test('repeated header-like rows are not treated as students', () => {
  const repeated = ['TITLE NAME','FULL NAME','PAGE STATUS','PAGE ID','LIVE URL','email','PROGRAM','RESULT'];
  const plan = pageListPlan([HEADERS,repeated,row], batch);
  assert.equal(plan.length, 1); assert.equal(plan[0].fullName, 'ADA SANTOS'); assert.equal(plan[0].line, 3);
});

test('a held Phase 2 PASSED snapshot is informational when identity and fields are verified', () => {
  const held = {...batch.students[0],status:'held',reasons:['missing exam date'],email:'held@example.com'};
  const linked = changed({5:'wrong@example.com'});
  const plan = pageListPlan([HEADERS,linked], {students:[],held:[held]})[0];
  assert.equal(plan.state,'needs_page_verification'); assert.equal(plan.phase2Held,true); assert.equal(plan.student.email,'held@example.com');
  assert.equal(plan.emailCorrectionSource,'Phase 2 held result'); assert.deepEqual(plan.reasons,[]);
  const identical = {...held,reasons:['multiple registration records'],registrationReview:{kind:'identical_copies'}};
  assert.equal(pageListPlan([HEADERS,changed({5:'held@example.com'})], {students:[],held:[identical]})[0].state,'needs_page_verification');
});

test('official results verify absent saved students but arbitrary linked PASSED labels do not', () => {
  const official = {...batch.students[0],evidence:'official results',registrationChecked:true,sourceName:'ADA SANTOS'};
  const linked = changed({5:'wrong@example.com',7:'PASSED'});
  const absent = pageListPlan([HEADERS,linked], null)[0];
  assert.equal(absent.state,'held'); assert.equal(absent.student,null); assert.ok(absent.reasons.includes('no verified PASSED result for this student and program'));
  const verified = pageListPlan([HEADERS,linked], null,{evidence:[official]})[0];
  assert.equal(verified.state,'needs_page_verification'); assert.equal(verified.student.email,'one@example.com'); assert.equal(verified.emailCorrectionSource,'official results');
  const blank = pageListPlan([HEADERS,changed({7:''})], null,{evidence:[official]})[0];
  assert.equal(blank.state,'needs_page_verification');
  const failed = pageListPlan([HEADERS,changed({7:'PASSED'})], null,{evidence:[{...official,result:'FAILED'}]})[0];
  assert.equal(failed.state,'held'); assert.equal(failed.result,'FAILED'); assert.ok(failed.reasons.includes('FAILED students are never updated or generated'));
});

test('official result status, identity, grade, certificate and Page ID conflicts stay held', () => {
  const official = {...batch.students[0],evidence:'official results',registrationChecked:true,sourceName:'ADA SANTOS'};
  const unknown = pageListPlan([HEADERS,row], {students:[]},{evidence:[{...official,result:'FOR CONSIDERATION',resultRaw:'FOR CONSIDERATION',reasons:['unrecognized result status']}]})[0];
  assert.equal(unknown.state,'held'); assert.equal(unknown.result,'FOR CONSIDERATION'); assert.ok(unknown.reasons.some(r => r.includes('official result is not PASSED')));
  const identity = pageListPlan([HEADERS,row], {students:[]},{evidence:[{...official,reasons:['result name differs from registration']}]})[0];
  assert.equal(identity.state,'held'); assert.equal(identity.student,null); assert.ok(identity.reasons.includes('official result name differs from registration'));
  const grade = pageListPlan([HEADERS,row], batch,{evidence:[{...official,grade:'90%'}]})[0];
  assert.equal(grade.state,'held'); assert.ok(grade.reasons.includes('conflicting grades for this student and program'));
  const certificate = pageListPlan([HEADERS,row], batch,{evidence:[{...official,certNumber:'DIFFERENT'}]})[0];
  assert.equal(certificate.state,'held'); assert.ok(certificate.reasons.includes('conflicting certificate numbers for this student and program'));
  const duplicate = changed({3:row[3],4:'https://www.example.com/p/other.html',5:'other@example.com',1:'OTHER STUDENT',0:'OTHER STUDENT, NCB'});
  assert.ok(pageListPlan([HEADERS,row,duplicate], batch).every(r => r.reasons.includes('duplicate page ID in linked list')));
});

test('a stale held name mismatch can proceed only when the official result verifies the identity', () => {
  const held = {...batch.students[0],status:'held',reasons:['result name differs from registration']};
  const linked = changed({5:'one@example.com'});
  const unverified = pageListPlan([HEADERS,linked], {students:[],held:[held]})[0];
  assert.equal(unverified.state,'held'); assert.equal(unverified.student,null);
  const official = {...batch.students[0],evidence:'official results',registrationChecked:true,sourceName:'ADA SANTOS',reasons:[]};
  const verified = pageListPlan([HEADERS,linked], {students:[],held:[held]},{evidence:[official]})[0];
  assert.equal(verified.state,'needs_page_verification'); assert.equal(verified.phase2Held,true); assert.equal(verified.student.email,'one@example.com');
  const conflict = pageListPlan([HEADERS,linked], {students:[],held:[held]},{evidence:[{...official,reasons:['result name differs from registration']}]})[0];
  assert.equal(conflict.state,'held'); assert.equal(conflict.student,null);
});
