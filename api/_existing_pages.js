/* Read-only matching for a shared Blogger page export. Passing this first check
   is not permission to edit: the API must read the authenticated page and
   independently verify its ID, title, URL, program and certificate first. */
const crypto = require('crypto');
const lib = require('./_blogger');
const intake = require('./_intake');
const HEADERS = ['TITLE NAME', 'FULL NAME', 'PAGE STATUS', 'PAGE ID', 'LIVE URL', 'EMAIL', 'PROGRAM', 'RESULT'];

// Google Sheets/Excel numeric cells can lose precision at 15 digits. Never
// expand scientific notation or turn an unsafe numeric value into a page ID.
function exactPageId(value, type) {
  const raw = lib.text(value);
  if (!/^\d{1,25}$/.test(raw)) return '';
  if ((typeof value === 'number' || type === 'n') && raw.length > 15) return '';
  if (typeof value === 'number' && !Number.isSafeInteger(value)) return '';
  return raw;
}

// An exact-ID correction belongs to one linked row, not to an email alias.
function pageListRowKey(line, row) {
  const identity = [line, lib.normName(row.title), lib.normName(row.fullName), lib.normEmail(row.sourceEmail),
    lib.text(row.suppliedId), lib.text(row.url), lib.normProgram(row.program)];
  return 'row_' + crypto.createHash('sha256').update(JSON.stringify(identity)).digest('hex');
}

function own(map, key) { return key && Object.prototype.hasOwnProperty.call(map, key); }
function overrideFor(map, row, sourceCounts, scopedCounts, selectedProgram) {
  if (own(map, row.rowKey)) return {value:map[row.rowKey], targeted:true};
  // Older exact-ID requests may use an email only when it identifies one row.
  // A selected program disambiguates a repeat in another program; never apply
  // the same legacy ID to both programs or to duplicate rows in one program.
  if (row.sourceEmail && own(map, row.sourceEmail)) {
    const key = JSON.stringify([row.sourceEmail, lib.normProgram(row.program)]);
    if (sourceCounts.get(row.sourceEmail) === 1 || selectedProgram && lib.normProgram(selectedProgram) === lib.normProgram(row.program) && scopedCounts.get(key) === 1) return {value:map[row.sourceEmail], targeted:false};
  }
  return {};
}

// Blogger titles from older runs sometimes omit a middle name or initial.
// Compare first and last names (including compound surnames); when both sides
// give a middle name/initial, conflicting ones are not the same person.
const plainName = value => lib.text(value).replace(/Ñ/g, 'Ny').replace(/ñ/g, 'ny').normalize('NFD').replace(/\p{M}/gu, '');
const nameWords = value => lib.normName(plainName(value)).split(' ').filter(Boolean);
const surnameParticles = new Set(['DE','DEL','DELA','DELAS','DA','DOS','DI','VAN','VON','SAN','SANTA','LA','LOS','LAS']);
function pageNameParts(value) {
  let explicit = false, first = [], last = [], middle = [];
  if (value && typeof value === 'object' && lib.text(value.firstName) && lib.text(value.lastName)) {
    explicit = true; first = nameWords(value.firstName); last = nameWords(value.lastName); middle = nameWords(value.middleName);
  } else {
    if (value && typeof value === 'object') value = value.fullName;
    const raw = lib.text(value), comma = raw.split(',').map(x => x.trim()).filter(Boolean);
    if (comma.length >= 2 && comma.length <= 3) {
      last = nameWords(comma[0]); first = nameWords(comma[1]); if (comma[2]) middle = nameWords(comma[2]);
    } else {
      const words = nameWords(raw);
      if (words.length < 2) return {first:[],last:[],middle:[]};
      let suffix = '';
      if (/^(JR|SR|II|III|IV|V)$/.test(words[words.length - 1]) && words.length > 2) suffix = words.pop();
      let start = words.length - 1;
      while (start > 1 && surnameParticles.has(words[start - 1])) start--;
      if (start > 1 && words[start - 1] === 'DE' && /^(LOS|LAS|LA)$/.test(words[start - 2])) start -= 2;
      last = words.slice(start); if (suffix) last.push(suffix); first = words.slice(0, start);
    }
  }
  const tail = first[first.length - 1];
  if (tail && tail.length === 1 && (!middle.length || middle[0][0] === tail)) {
    if (!middle.length) middle = [tail];
    first.pop();
  }
  if (/^(NA|N A|NONE|NOT APPLICABLE)$/.test(middle.join(' '))) middle = [];
  return {first,last,middle,explicit};
}
function pageNameMatches(a, b) {
  const left = pageNameParts(a), right = pageNameParts(b);
  if (!left.first.length || !right.first.length || !left.last.length || left.last.join(' ') !== right.last.join(' ')) return false;
  const l = left.first.join(' '), r = right.first.join(' '), lm = left.middle.join(' '), rm = right.middle.join(' ');
  if (lm && rm && lm !== rm && !(lm.length === 1 && rm[0] === lm) && !(rm.length === 1 && lm[0] === rm)) return false;
  if (l === r) return true;
  // Full middle names in a linked list can appear as an initial in Phase 2.
  // Only a trailing extra word is optional, and the known initial must agree.
  const shorter = left.first.length < right.first.length ? left : right, longer = shorter === left ? right : left;
  if (shorter.first.some((w,i) => w !== longer.first[i])) return false;
  const extra = longer.first.slice(shorter.first.length), known = shorter.middle.join(' '), added = extra.join(' ');
  if (!extra.length) return false;
  if (extra.length !== 1 && !(shorter.explicit && known && known === added)) return false;
  return !known || known.length === 1 && added[0] === known || known === added;
}
function pageTitleMatches(title, student, program) {
  const raw = lib.text(title);
  if (!raw) return false;
  const pieces = raw.split(/\s*(?:,|\||\s[-–—]\s)\s*/).filter(Boolean);
  if (pieces.length < 2 || lib.normProgram(pieces.pop()) !== lib.normProgram(program)) return false;
  return pageNameMatches(pieces.join(', '), student);
}

const has = (s, pattern) => pattern.test((s && s.reasons || []).join('; '));
const emailOf = s => lib.normEmail(s && s.email);
const statusOf = s => intake.normalizeResult(s && s.result);
const gradeKey = s => {
  const value = lib.formatGrade(s && s.grade, s && s.gradeScale);
  const number = Number(value.replace(/%$/, ''));
  return value && Number.isFinite(number) && number >= 0 && number <= 100 ? String(number) : '';
};
const certKey = s => {
  const value = lib.text(s && s.certNumber);
  return /^(pending|for update|updating|n\/a|none|—|-)$/i.test(value) ? '' : value;
};
const validGrade = s => Boolean(gradeKey(s));
const dataReady = s => validGrade(s) && Boolean(certKey(s));
const resultIssue = s => has(s, /unrecognized result status|result conflicts with grade|grade is invalid|no valid result or grade/i) || s && s.resultConflict === true;
const nameIssue = s => has(s, /name differs|different registration name|conflicting.*name|registration name differs/i);
const registrationIssue = s => has(s, /duplicate email in results|duplicate (result|student)|multiple (result|student)|conflicting (identity|registration)|registration identity needs review|identity needs review|ambiguous/i) ||
  has(s, /registration program differs|program differs|correct email registration program differs/i) ||
  has(s, /multiple registration records|duplicate registration/i) && !(s && (s.registrationConfirmed || s.registrationReview && s.registrationReview.kind === 'identical_copies'));
const emailIssue = s => has(s, /correct email has no registration match|correct email is invalid/i) ||
  (s && s.registrationChecked !== false && has(s, /registration match not found/i) && Array.isArray(s.registrationCandidates) && s.registrationCandidates.some(c => intake.isEmail(c.email) && lib.normEmail(c.email) !== emailOf(s)));
const namesMatch = (s, name) => Boolean(s && name && (pageNameMatches(s.fullName, name) || s.sourceName && pageNameMatches(s.sourceName, name)));

/* Phase 2 is a snapshot, not a prerequisite. Merge only exact program/batch
   and unambiguous identities; the official result may independently verify a
   held or absent saved student. The linked page list never proves a pass. */
function pageListCohort(batch, options) {
  const opts = options || {}, saved = (batch && Array.isArray(batch.students) ? batch.students : []).filter(Boolean);
  const savedScope = batch && batch.scope || {};
  const withScope = s => ({...s,program:s.program || savedScope.program,batch:s.batch || savedScope.batch});
  const ready = saved.filter(s => s.status !== 'held').map(s => ({...withScope(s), evidence:'Phase 2 saved result'}));
  const held = [...(batch && Array.isArray(batch.held) ? batch.held : []), ...saved.filter(s => s.status === 'held')].filter(Boolean).map(s => ({...withScope(s), evidence:'Phase 2 held result'}));
  const official = (Array.isArray(opts.evidence) ? opts.evidence : []).filter(s => s && s.program).map(s => ({...s, evidence:'official results'}));
  const all = [...ready, ...held, ...official];
  const scopeProgram = lib.normProgram(opts.program || batch && batch.scope && batch.scope.program);
  const batches = [...new Set(all.map(s => lib.text(s.batch)).filter(Boolean))];
  const scopeBatch = lib.text(opts.batch || batch && batch.scope && batch.scope.batch || (batches.length === 1 ? batches[0] : ''));
  const sameProgram = (a,b) => lib.normProgram(a) && lib.normProgram(a) === lib.normProgram(b);
  const inScope = s => (!scopeProgram || sameProgram(s.program, scopeProgram)) && (!scopeBatch || !lib.text(s.batch) || lib.sameBatch(s.batch, scopeBatch));
  const available = all.filter(inScope);
  const matchesEmail = (items,email,program) => email ? items.filter(s => emailOf(s) === lib.normEmail(email) && sameProgram(s.program,program)) : [];
  const matchesName = (items,name,program) => items.filter(s => namesMatch(s,name) && sameProgram(s.program,program));
  const identities = items => {
    const map = new Map();
    for (const s of items.filter(s => intake.isEmail(s.email))) {
      const old = map.get(emailOf(s));
      if (!old || old.evidence !== 'Phase 2 saved result' && (s.evidence === 'Phase 2 saved result' || s.evidence === 'official results')) map.set(emailOf(s),s);
    }
    return [...map.values()];
  };
  const byName = (name,program) => identities(matchesName(available,name,program));
  const resolve = (email,program,name) => {
    const group = matchesEmail(available,email,program), readyItems = group.filter(s => s.evidence === 'Phase 2 saved result');
    const heldItems = group.filter(s => s.evidence === 'Phase 2 held result'), officialItems = group.filter(s => s.evidence === 'official results');
    const unique = items => [...new Map(items.map(s => [s.rowKey || s.line || JSON.stringify([emailOf(s),lib.normName(s.fullName),s.result,s.grade,s.certNumber]),s])).values()];
    const savedItem = unique(readyItems)[0] || null, heldItem = unique(heldItems)[0] || null, officialItem = unique(officialItems)[0] || null;
    const identitiesByName = name ? byName(name,program) : [];
    const duplicateName = identitiesByName.length > 1;
    const items = [savedItem,heldItem,officialItem].filter(Boolean);
    let candidate = savedItem || officialItem || heldItem || null;
    if (!candidate) return {student:null, eligible:false, reasons:[], duplicateName, held:heldItems, official:officialItems};
    const chooseFields = field => (savedItem && savedItem[field] ? savedItem[field] : officialItem && officialItem[field] ? officialItem[field] : heldItem && heldItem[field] ? heldItem[field] : '');
    candidate = {...candidate, fullName:chooseFields('fullName'), grade:chooseFields('grade'), certNumber:chooseFields('certNumber'), batch:chooseFields('batch') || scopeBatch,
      ...(savedItem ? {} : {evidence:officialItem ? 'official results' : 'Phase 2 held result'}), ...(officialItem && officialItem.sourceName ? {sourceName:officialItem.sourceName} : {})};
    const reasons = [];
    const knownFailure = items.some(s => statusOf(s) === 'FAILED');
    if (knownFailure) { candidate = {...candidate,result:'FAILED'}; reasons.push('FAILED students are never updated or generated'); if (savedItem || heldItem) reasons.push('saved result is not PASSED'); }
    else if (officialItem && resultIssue(officialItem)) reasons.push(officialItem.resultRaw && !statusOf(officialItem) ? 'official result is not PASSED: ' + officialItem.resultRaw : 'official result has a grade or status conflict; verify the official result');
    else if (!officialItem && (savedItem && resultIssue(savedItem) || heldItem && resultIssue(heldItem))) reasons.push('saved result has a grade or status conflict; verify the official result');
    else if (items.some(s => s.result && !statusOf(s) && s.evidence !== 'Phase 2 held result')) reasons.push('official result is not PASSED: ' + (officialItem && officialItem.result || candidate.result));
    else if (statusOf(candidate) !== 'PASSED') reasons.push('saved result is not PASSED');
    if (duplicateName) reasons.push('multiple saved students match');
    if (readyItems.length > 1 || unique(heldItems).length > 1 || unique(officialItems).length > 1) reasons.push('multiple saved students match');
    if (savedItem && officialItem && !namesMatch(officialItem,savedItem.fullName)) reasons.push('full name differs between saved and official results');
    if (savedItem && heldItem && !namesMatch(heldItem,savedItem.fullName)) reasons.push('full name differs between saved and held results');
    if (officialItem && nameIssue(officialItem)) reasons.push('official result name differs from registration');
    if (officialItem && registrationIssue(officialItem)) reasons.push('registration identity is ambiguous or conflicts for this student');
    if (officialItem && emailIssue(officialItem)) reasons.push('official result email conflicts with registration; correct it in Phase 2');
    const unverifiedHeld = !officialItem || officialItem.registrationChecked === false;
    if (savedItem && unverifiedHeld && nameIssue(savedItem)) reasons.push('saved result name differs from registration; verify the official result');
    if (savedItem && unverifiedHeld && registrationIssue(savedItem)) reasons.push('saved registration identity is ambiguous or conflicts; verify the official result');
    if (savedItem && unverifiedHeld && emailIssue(savedItem)) reasons.push('saved result email conflicts with registration; correct it in Phase 2');
    if (savedItem && unverifiedHeld && has(savedItem,/registration match not found/i)) reasons.push('saved result email has no registration match; verify the official result');
    if (heldItem && unverifiedHeld && nameIssue(heldItem)) reasons.push('saved result name differs from registration; verify the official result');
    if (heldItem && unverifiedHeld && registrationIssue(heldItem)) reasons.push('saved registration identity is ambiguous or conflicts; verify the official result');
    if (heldItem && unverifiedHeld && emailIssue(heldItem)) reasons.push('saved result email conflicts with registration; correct it in Phase 2');
    if (heldItem && unverifiedHeld && has(heldItem,/registration match not found/i)) reasons.push('saved result email has no registration match; verify the official result');
    if (heldItem && officialItem && !nameIssue(officialItem) && !registrationIssue(officialItem) && !namesMatch(heldItem,officialItem.fullName) && !namesMatch(heldItem,officialItem.sourceName)) reasons.push('full name differs between held and official results');
    if (items.filter(s => gradeKey(s)).length && new Set(items.filter(s => gradeKey(s)).map(gradeKey)).size > 1) reasons.push('conflicting grades for this student and program');
    if (items.filter(s => certKey(s)).length && new Set(items.filter(s => certKey(s)).map(certKey)).size > 1) reasons.push('conflicting certificate numbers for this student and program');
    if (statusOf(candidate) === 'PASSED' && !dataReady(candidate)) reasons.push('saved grade or certificate number missing');
    if (statusOf(candidate) === 'PASSED' && gradeKey(candidate) && Number(gradeKey(candidate)) < intake.PASSING_GRADE) reasons.push('saved result conflicts with grade');
    if (name && !namesMatch(candidate,name) && !namesMatch(officialItem,name)) reasons.push('full name differs from ' + (savedItem ? 'saved student' : officialItem ? 'official result' : 'student'));
    if (officialItem && !savedItem && officialItem.registrationChecked !== false && !emailIssue(officialItem) && has(officialItem,/registration match not found/i) && !intake.isEmail(email)) reasons.push('missing or invalid email');
    const uniqueReasons = [...new Set(reasons)];
    const identityConflict = uniqueReasons.some(r => /multiple saved students|name differs|identity is ambiguous|identity.*conflicts|email conflicts|email has no registration match/i.test(r));
    return {student:candidate, eligible:!uniqueReasons.length && statusOf(candidate) === 'PASSED', reasons:uniqueReasons, duplicateName, identityConflict, held:heldItems, official:officialItems};
  };
  const students = [];
  for (const s of available) {
    if (!intake.isEmail(s.email) || students.some(x => emailOf(x) === emailOf(s) && sameProgram(x.program,s.program))) continue;
    const found = resolve(s.email,s.program,s.fullName);
    if (found.student) students.push({...found.student, phase3Eligible:found.eligible, phase3Reasons:found.reasons, phase3IdentityConflict:found.identityConflict});
  }
  return {ready,held,official,available,scopeProgram,scopeBatch,inScope,matchesEmail,matchesName,identities,byName,resolve,students};
}
function pageListStudents(batch, options) { return pageListCohort(batch, options).students; }

function pageListPlan(values, batch, options) {
  const opts = options || {};
  const overrides = opts.overrides && typeof opts.overrides === 'object' && !Array.isArray(opts.overrides) ? opts.overrides : {};
  const savedCorrections = Array.isArray(opts.savedCorrections) ? opts.savedCorrections : [];
  const types = Array.isArray(opts.types) ? opts.types : [];
  const table = Array.isArray(values) ? values : [];
  const heads = (table[0] || []).map(lib.normHeader);
  for (const header of HEADERS) {
    if (heads.filter(h => h === header).length !== 1) throw lib.fail('page_headers', `The page list must have one ${header} column.`, 400);
  }
  const col = Object.fromEntries(HEADERS.map(h => [h, heads.indexOf(h)]));
  const rows = table.slice(1).map((value, i) => {
    const r = Array.isArray(value) ? value : [];
    const raw = r[col['PAGE ID']], type = (types[i + 1] || [])[col['PAGE ID']] || '';
    const pageId = exactPageId(raw, type), sourceEmail = lib.normEmail(r[col.EMAIL]);
    const row = {line:i + 2, title:lib.text(r[col['TITLE NAME']]), fullName:lib.text(r[col['FULL NAME']]),
      status:lib.text(r[col['PAGE STATUS']]), pageId:pageId || lib.text(raw), url:lib.text(r[col['LIVE URL']]),
      sourceEmail, email:sourceEmail, program:lib.text(r[col.PROGRAM]), result:lib.text(r[col.RESULT]),
      suppliedId:lib.text(raw), exactId:pageId, idSource:pageId ? 'shared link' : ''};
    row.rowKey = pageListRowKey(row.line, row);
    return row;
  }).filter(r => {
    const markers = [lib.normHeader(r.title) === 'TITLE NAME', lib.normHeader(r.fullName) === 'FULL NAME',
      lib.normHeader(r.suppliedId) === 'PAGE ID', lib.normHeader(r.sourceEmail) === 'EMAIL', lib.normHeader(r.url) === 'LIVE URL'];
    return markers.filter(Boolean).length < 2 && [r.title,r.fullName,r.pageId,r.url,r.sourceEmail,r.program,r.result,r.status].some(Boolean);
  });
  if (rows.length > 500) throw lib.fail('page_list_too_large', 'The page list is limited to 500 entries per preview.', 400);
  const count = key => {
    const counts = new Map();
    rows.forEach(r => { const value = key(r); if (value) counts.set(value, (counts.get(value) || 0) + 1); });
    return counts;
  };
  // Duplicate-email holds are scoped: CBLP and CIAS can use the same email
  // for distinct pages, but an ID/URL is globally unique. Legacy ID overrides
  // can only use that email when the selected program disambiguates it.
  const sourceEmails = count(r => r.sourceEmail);
  const emailKey = (email, program) => email ? JSON.stringify([lib.normEmail(email), lib.normProgram(program)]) : '';
  const scopedSourceEmails = count(r => emailKey(r.sourceEmail, r.program));
  const selectedProgram = opts.program || batch && batch.scope && batch.scope.program || '';
  const cohort = pageListCohort(batch, opts);
  const {ready, held, official, available, matchesEmail, matchesName, byName, resolve} = cohort;
  for (const row of rows) {
    const id = overrideFor(overrides, row, sourceEmails, scopedSourceEmails, selectedProgram);
    if (id.value !== undefined && id.value !== '') {
      const corrected = exactPageId(id.value);
      if (corrected) { row.pageId = corrected; row.exactId = corrected; row.idSource = 'staff exact ID'; }
      else row.invalidOverride = true;
    }
    const assigned = matchesEmail(available,row.sourceEmail,row.program);
    const heldSource = matchesEmail(held,row.sourceEmail,row.program);
    const heldName = matchesName(held,row.fullName,row.program);
    const names = byName(row.fullName,row.program);
    const unique = names.length === 1 ? names[0] : null;
    row.phase2Held = Boolean(heldSource.length || heldName.length);
    row.phase2Reasons = [...new Set([...heldSource,...heldName].flatMap(s => s.reasons || []))];
    row.nameMatch = unique && intake.isEmail(unique.email) ? {email:emailOf(unique),fullName:unique.fullName} : null;
    const sameIdentity = assigned.some(s => namesMatch(s,row.fullName));
    const assignedElsewhere = assigned.length && !sameIdentity;
    const heldElsewhere = heldSource.length && !heldSource.some(s => namesMatch(s,row.fullName));
    if (!assigned.length && unique && intake.isEmail(unique.email) && !heldElsewhere) {
      const candidate = emailOf(unique), corrected = candidate !== row.sourceEmail;
      const officialMatch = matchesEmail(official,candidate,row.program)[0];
      const heldMatch = matchesEmail(held,candidate,row.program).find(s => !emailIssue(s) && !registrationIssue(s) && !nameIssue(s) && !has(s,/registration match not found/i));
      const verifiedEmail = unique.evidence === 'Phase 2 saved result' && !emailIssue(unique) && !registrationIssue(unique) && !nameIssue(unique) && !has(unique,/registration match not found/i) || heldMatch ||
        officialMatch && !emailIssue(officialMatch) && !registrationIssue(officialMatch) && !nameIssue(officialMatch) &&
          (officialMatch.registrationChecked !== false && !has(officialMatch,/registration match not found/i) || officialMatch.registrationChecked === false && !row.sourceEmail);
      if (corrected && verifiedEmail) {
        row.email = candidate; row.emailCorrected = true; row.emailCorrectionSource = unique.evidence;
        const prior = savedCorrections.filter(r => r && r.status === 'VERIFIED' && r.emailCorrected === true && r.rowKey === row.rowKey &&
          lib.normEmail(r.sourceEmail) === row.sourceEmail && lib.text(r.url) === row.url &&
          (row.exactId ? r.pageId === row.exactId : lib.text(r.linkedPageId) === row.suppliedId) && lib.normEmail(r.email) === candidate);
        if (prior.length === 1) row.emailCorrectionSource = 'previously verified link';
      }
    }
    row._assignedElsewhere = Boolean(assignedElsewhere || heldElsewhere);
    row._names = names;
  }
  const emails = count(r => emailKey(r.email, r.program)), ids = count(r => r.exactId), urls = count(r => r.url);
  return rows.map(row => {
    const reasons = [], names = row._names || [];
    const found = resolve(row.email,row.program,row.fullName);
    const original = matchesEmail(available,row.sourceEmail,row.program);
    const rawStatus = intake.normalizeResult(row.result);
    if (row.result) row.linkedResult = row.result;
    const officialUnknown = found.official.find(s => s.result && !statusOf(s));
    if (cohort.scopeProgram && row.program && lib.normProgram(row.program) !== cohort.scopeProgram) reasons.push('row program differs from selected scope');
    if (names.length > 1 || found.duplicateName) reasons.push('multiple saved students match');
    if (!intake.isEmail(row.email)) reasons.push('missing or invalid email');
    if (row.email && emails.get(emailKey(row.email,row.program)) > 1) reasons.push('duplicate email in linked list for this program');
    if (row.sourceEmail && scopedSourceEmails.get(emailKey(row.sourceEmail,row.program)) > 1 && !reasons.includes('duplicate email in linked list for this program')) reasons.push('duplicate email in linked list for this program');
    if (row._assignedElsewhere && (row.emailCorrected || !original.some(s => namesMatch(s,row.fullName)))) reasons.push('linked email already matches a different saved student; review before changing');
    if (!row.exactId) reasons.push('missing or invalid exact page ID; export it as text or recover it from an authenticated source');
    if (row.invalidOverride) reasons.push('staff exact ID is invalid; do not enter a rounded or scientific-notation value');
    if (row.exactId && ids.get(row.exactId) > 1) reasons.push('duplicate page ID in linked list');
    if (row.url && urls.get(row.url) > 1) reasons.push('duplicate URL in linked list');
    const missingReference = !row.suppliedId && !row.url && (!row.status || /^(missing|no page|not created|not published|pending|n\/a|none|blank)$/i.test(row.status));
    if (missingReference && row.program && (row.fullName || row.email)) {
      row.generationCandidate = true;
      const index = reasons.indexOf('missing or invalid exact page ID; export it as text or recover it from an authenticated source');
      if (index >= 0) reasons.splice(index, 1);
    }
    let url;
    try { url = new URL(row.url); } catch (_) {}
    if (!row.generationCandidate && (!url || url.protocol !== 'https:' || url.username || url.password || url.hash)) reasons.push('invalid HTTPS page URL');
    if (!row.generationCandidate && !/^(LIVE|PUBLISHED)$/i.test(row.status)) reasons.push('page is not listed as live');
    if (rawStatus === 'FAILED' || found.student && statusOf(found.student) === 'FAILED') {
      row.result = 'FAILED';
      if (rawStatus === 'FAILED' && found.student && found.student.result === 'PASSED') reasons.push('listed result differs from saved result');
      reasons.push('FAILED students are never updated or generated');
    } else if (officialUnknown) { row.result = officialUnknown.result; reasons.push('official result is not PASSED: ' + lib.text(officialUnknown.result)); }
    if (row.linkedResult && !rawStatus && !officialUnknown) reasons.push(found.student && found.student.evidence === 'Phase 2 saved result' ? 'listed result differs from saved result' : 'linked result is not PASSED');
    if (found.student && rawStatus && rawStatus !== statusOf(found.student) && rawStatus !== 'FAILED') reasons.push('listed result differs from ' + (found.student.evidence === 'official results' ? 'official result' : 'saved result'));
    if (!found.student && !reasons.some(r => /FAILED|official result/i.test(r))) {
      reasons.push('no verified PASSED result for this student and program');
      if (!matchesEmail(ready,row.email,row.program).length && !matchesEmail(official,row.email,row.program).length) reasons.push('no matching saved student and program');
    }
    if (found.student && !statusOf(found.student) && !found.official.length && !matchesEmail(ready,row.email,row.program).length) reasons.push('no matching saved student and program');
    if (found.student) {
      const chosen = found.student.evidence === 'Phase 2 saved result' ? 'saved student' : found.student.evidence === 'official results' ? 'official result' : 'student';
      if (!row.fullName || !namesMatch(found.student,row.fullName)) reasons.push('full name differs from ' + chosen);
      if ((!row.title && !row.generationCandidate) || (row.title && !pageTitleMatches(row.title,found.student,row.program))) reasons.push('title differs from student and program');
      for (const reason of found.reasons) if (!reasons.includes(reason)) reasons.push(reason);
    }
    const finalReasons = [...new Set(reasons)];
    const assignedElsewhere = row._assignedElsewhere;
    delete row._assignedElsewhere; delete row._names;
    return {...row, student:found.student && !found.identityConflict && !assignedElsewhere ? found.student : null,
      state:finalReasons.length ? 'held' : row.generationCandidate ? 'needs_generation' : 'needs_page_verification', reasons:finalReasons};
  });
}
module.exports = { HEADERS, exactPageId, pageListCohort, pageListPlan, pageListStudents, pageListRowKey, pageNameMatches, pageNameParts, pageTitleMatches };
