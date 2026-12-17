/* Pure Phase 2 identity and scope planner. The route applies these checks to
   the saved Phase 1 cohort; this module itself never writes roster, Blogger,
   QR or e-mail state. Ambiguous identities remain held. */
const crypto = require('crypto');
const intake = require('./_intake');
const lib = require('./_blogger');
const emailConfig = require('./_email');

function scopeBatch(value) {
  const raw = lib.text(value);
  return lib.batchNumber(raw) || raw;
}

function scopeProgram(value, known) {
  const raw = lib.text(value);
  if (!raw) return '';
  const norm = lib.normProgram(raw);
  const found = known.find(code => lib.normProgram(code) === norm);
  if (found) return lib.normProgram(found);
  const normalized = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const named = emailConfig.DEFAULT_PROGRAMS.find(p => p.programName.toUpperCase().replace(/[^A-Z0-9]/g, '') === normalized);
  if (named) return named.program;
  const leading = /^([A-Z0-9]{2,8})\s*[-–—:]/i.exec(raw);
  if (leading && known.some(code => lib.normProgram(code) === lib.normProgram(leading[1]))) return lib.normProgram(leading[1]);
  const inParentheses = /\(([A-Z]{2,8})\)/i.exec(raw);
  if (inParentheses && known.some(code => lib.normProgram(code) === lib.normProgram(inParentheses[1]))) return lib.normProgram(inParentheses[1]);
  return raw;
}

function uniqueScope(values, kind) {
  const seen = new Map();
  for (const value of values.filter(Boolean)) {
    const key = kind === 'program' ? lib.normProgram(value) : lib.normBatch(value);
    if (kind === 'batch' && [...seen.keys()].some(old => lib.sameBatch(old, key))) continue;
    if (!seen.has(key)) seen.set(key, value);
  }
  return [...seen.values()];
}

function nameScope(name, known) {
  const clean = lib.text(name).replace(/\.(xlsx|xls|csv)$/i, ' ')
    .replace(/\((?![^)]*\bbatch\b)[^)]*\)/gi, ' ')
    .replace(/\bcopy\b/gi, ' ').toUpperCase();
  const words = clean.split(/[^A-Z0-9]+/).filter(Boolean);
  const programs = known.filter(code => words.includes(lib.normProgram(code).replace(/[^A-Z0-9]/g, '')));
  const named = emailConfig.DEFAULT_PROGRAMS.filter(p => clean.replace(/[^A-Z0-9]/g, '').includes(p.programName.toUpperCase().replace(/[^A-Z0-9]/g, ''))).map(p => p.program);
  const codes = uniqueScope([...programs, ...named].map(code => lib.normProgram(code)), 'program');
  const explicit = [...clean.matchAll(/\bBATCH(?:\s*(?:NO\.?|NUMBER|#|:|-))?\s*([0-9]{1,4}[A-Z]?)\b/g)].map(m => scopeBatch(m[1]));
  const fallback = codes.length === 1 && !explicit.length
    ? words.filter(word => /^\d{1,4}$/.test(word) && !/^(19|20)\d{2}$/.test(word)).map(scopeBatch) : [];
  return {programs:codes, batches:uniqueScope(explicit.length ? explicit : fallback, 'batch')};
}

/* Resolve one exact cohort from row values, then workbook/tab names. Missing or
   ambiguous values are never filled from a different cohort. Chosen values are
   an explicit fallback only, and conflicts with a clear source are refused. */
function resolveExistingScope(rows, names, chosen, knownPrograms) {
  const known = [...new Set([...emailConfig.DEFAULT_PROGRAMS.map(p => p.program), ...(Array.isArray(knownPrograms) ? knownPrograms : [])].map(lib.normProgram).filter(Boolean))];
  const rowPrograms = uniqueScope((rows || []).map(r => scopeProgram(r.program, known)), 'program');
  const rowBatches = uniqueScope((rows || []).map(r => scopeBatch(r.batch)), 'batch');
  const fromNames = (Array.isArray(names) ? names : [names]).filter(Boolean).map(name => nameScope(name, known));
  const namePrograms = uniqueScope(fromNames.flatMap(n => n.programs), 'program');
  const nameBatches = uniqueScope(fromNames.flatMap(n => n.batches), 'batch');
  const choose = (row, named, explicit, kind) => {
    const value = kind === 'program' ? scopeProgram(explicit, known) : scopeBatch(explicit);
    const equal = (a, b) => kind === 'program' ? lib.normProgram(a) === lib.normProgram(b) : lib.sameBatch(a, b);
    const single = values => values.length === 1 ? values[0] : '';
    const rowValue = single(row), nameValue = single(named);
    if (rowValue && nameValue && !equal(rowValue, nameValue)) return {value:'', ambiguous:true, conflict:true, reason:`The ${kind} in the results rows differs from the workbook or tab name.`};
    if (value && rowValue && !equal(value, rowValue)) return {value:'', conflict:true, reason:`The selected ${kind} differs from the ${kind} in the results rows.`};
    if (value && nameValue && !equal(value, nameValue)) return {value:'', conflict:true, reason:`The selected ${kind} differs from the workbook or tab name.`};
    if (row.length > 1) return value && row.some(item => equal(value, item)) ? {value, from:'chosen', ambiguous:true} : {value:'', ambiguous:true, reason:`The results rows contain multiple ${kind}s; choose an exact ${kind} that appears in the link.`};
    if (named.length > 1) return value && named.some(item => equal(value, item)) ? {value, from:'chosen', ambiguous:true} : {value:'', ambiguous:true, reason:`The workbook or tab names contain multiple ${kind}s; choose an exact ${kind}.`};
    if (rowValue) return {value:rowValue, from:'rows'};
    if (nameValue) return {value:nameValue, from:'names'};
    return value ? {value, from:'chosen'} : {value:'', missing:true};
  };
  const program = choose(rowPrograms, namePrograms, chosen && chosen.program, 'program');
  const batch = choose(rowBatches, nameBatches, chosen && chosen.batch, 'batch');
  const from = [program.from, batch.from].includes('rows') ? 'the link'
    : [program.from, batch.from].includes('names') ? 'the name of the file or tab' : '';
  const ambiguous = Boolean(program.ambiguous || batch.ambiguous);
  const conflict = Boolean(program.conflict || batch.conflict);
  const missing = !program.value || !batch.value;
  const reasons = [program.reason, batch.reason].filter(Boolean);
  return {program:program.value, batch:batch.value, from, programFrom:program.from || '', batchFrom:batch.from || '',
    ambiguous, conflict, missing, reasons, programs:rowPrograms.length ? rowPrograms : namePrograms, batches:rowBatches.length ? rowBatches : nameBatches,
    note:reasons.length ? reasons.join(' ') : missing ? 'The link does not identify one complete program and batch. Enter the missing value after checking the source.' : ambiguous ? 'The link contains more than one scope. Only the explicitly selected scope can be previewed; other scopes stay held.' : ''};
}

const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
function resultRowKey(row, scope) {
  return 'result_' + hash([lib.normProgram(scope.program), lib.normBatch(scope.batch), row.line, lib.normEmail(row.sourceEmail),
    lib.normName(row.fullName), lib.normName(row.firstName), lib.normName(row.middleName), lib.normName(row.lastName)]);
}
function resultName(row) {
  if (lib.text(row.firstName) && lib.text(row.lastName)) return intake.displayName(row);
  const raw = lib.text(row.fullName);
  if (raw.includes(',')) {
    const parts = raw.split(',');
    if (parts.length === 2 && parts[0].trim() && parts[1].trim()) return intake.displayName({firstName:parts[1], lastName:parts[0]});
  }
  return raw ? intake.displayName({fullName:raw}) : intake.displayName(row);
}
// Keep Ñ distinct from N in a name (Niña is not Nia or Nina); ordinary
// accents such as José/Jose do not identify a different person.
const plainName = value => lib.text(value).replace(/Ñ/g, 'Ny').replace(/ñ/g, 'ny').normalize('NFD').replace(/\p{M}/gu, '');
const comparisonName = value => lib.normName(plainName(value));
function resultComparisonRow(reg, row) {
  const copy = {...row};
  if (!lib.text(copy.firstName) && !lib.text(copy.lastName) && lib.text(copy.fullName)) {
    const parts = copy.fullName.split(',').map(lib.text);
    if (parts.length === 2 && parts.every(Boolean)) { copy.lastName = parts[0]; copy.firstName = parts[1]; }
  }
  // Moodle can put the full middle name in FIRST NAME instead of in its own
  // column. Strip it only when the remaining first name and the registration
  // middle name both match exactly; never discard a genuinely different name.
  const first = comparisonName(reg.firstName), middle = comparisonName(reg.middleName);
  const field = comparisonName(copy.firstName), initial = middle && middle[0];
  if (first && middle && (field === first + ' ' + middle || field === first + ' ' + initial) &&
      (!lib.text(copy.middleName) || comparisonName(copy.middleName) === middle || comparisonName(copy.middleName) === initial)) {
    copy.firstName = reg.firstName; if (!lib.text(copy.middleName)) copy.middleName = reg.middleName;
  }
  for (const field of ['firstName','middleName','lastName','fullName']) if (copy[field]) copy[field] = plainName(copy[field]);
  return copy;
}
function resultNameDiffers(reg, row) {
  if (!reg) return false;
  const registered = intake.displayName(reg), result = resultName(row);
  // Moodle exports put the middle initial in FIRST NAME; registration keeps
  // the middle name separately. Compare canonical display names as well, while
  // treating ordinary lost accents (José/Jose) as formatting, not a new name.
  if (registered && result && (comparisonName(registered) === comparisonName(result) || comparisonName(intake.fullNameOf(reg)) === comparisonName(result))) return false;
  const compared = resultComparisonRow(reg, row);
  if (lib.text(compared.firstName) && lib.text(compared.lastName)) {
    const canonical = intake.displayName(compared);
    if (registered && canonical && comparisonName(registered) === comparisonName(canonical)) return false;
    const registration = {...reg};
    for (const field of ['firstName','middleName','lastName','fullName']) if (registration[field]) registration[field] = plainName(registration[field]);
    return intake.nameDiscrepancy(registration, compared).length > 0;
  }
  return Boolean(registered && result && comparisonName(registered) !== comparisonName(result));
}
function programMatches(value, program) {
  if (!lib.text(value)) return true; // Legacy registration fixtures may omit it.
  const known = [program, ...emailConfig.DEFAULT_PROGRAMS.map(p => p.program)];
  return lib.normProgram(scopeProgram(value, known)) === lib.normProgram(program);
}
function registrationRecords(registration, email) {
  const records = registration && registration.recordsByEmail instanceof Map ? registration.recordsByEmail.get(email) : null;
  if (Array.isArray(records) && records.length) return records;
  const one = registration && registration.byEmail instanceof Map && registration.byEmail.get(email);
  return one ? [one] : [];
}
function registrationReview(registration, email) {
  const records = registrationRecords(registration, email);
  if (records.length < 2) return null;
  const tabs = [...new Set(records.map(r => lib.text(r.tab)).filter(Boolean))].sort();
  const evidence = records.map(r => {
    const raw = lib.text(r.timestamp), parsed = Date.parse(raw);
    return {email:lib.normEmail(r.email), timestamp:Number.isFinite(parsed) ? new Date(parsed).toISOString() : raw,
      first:lib.normName(r.firstName), middle:lib.normName(r.middleName), last:lib.normName(r.lastName), program:lib.normProgram(r.program)};
  });
  const first = evidence[0];
  const same = evidence.every(r => JSON.stringify(r) === JSON.stringify(first));
  if (!same || !first.timestamp || tabs.length < 2) return null;
  return {kind:'identical_copies', tabs, count:records.length, fingerprint:hash([first, tabs])};
}
function registrationCandidates(registration, row, program) {
  const byEmail = registration && registration.byEmail instanceof Map ? registration.byEmail : new Map();
  const candidates = [];
  for (const [email, reg] of byEmail) {
    if (!intake.isEmail(email) || !resultName(row) || resultNameDiffers(reg, row) || !programMatches(reg.program, program)) continue;
    const duplicates = Array.isArray(registration.duplicates) && registration.duplicates.map(lib.normEmail).includes(email);
    const review = duplicates ? registrationReview(registration, email) : null;
    candidates.push({email, fullName:intake.displayName(reg), ...(duplicates ? {duplicate:true} : {}), ...(review ? {registrationReview:review} : {})});
  }
  return candidates.sort((a,b) => a.email.localeCompare(b.email));
}
function correctionFor(map, key) { return map && Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined; }
function resultCorrections(plan, previous, user) {
  const next = {...(previous || {})};
  for (const s of plan.students || []) {
    if (s.status !== 'ready' || (!s.emailCorrected && !s.registrationConfirmed)) continue;
    const old = next[s.rowKey] || {};
    next[s.rowKey] = {rowKey:s.rowKey, sourceEmail:s.sourceEmail, email:s.email, fullName:s.fullName,
      ...(s.registrationConfirmed ? {registrationFingerprint:s.registrationReview.fingerprint} : {}),
      ...(old.at && old.email === s.email && old.registrationFingerprint === (s.registrationConfirmed && s.registrationReview.fingerprint || undefined) ? {at:old.at, by:old.by} : {at:new Date().toISOString(), by:lib.text(user && (user.email || user.name))})};
  }
  return next;
}
function savedResultStudent(s) {
  const {line,email,fullName,program,batch,result,grade,certNumber,examDate,status,reasons} = s;
  return {line,email,fullName,program,batch,result,grade,certNumber,examDate,status,reasons};
}
function planExistingResults(rows, registration, scope, passing = intake.PASSING_GRADE, options) {
  const opts = options || {};
  const program = lib.normProgram(scope && scope.program), batch = lib.normBatch(scope && scope.batch);
  if (!program || !batch) throw new Error('A program and batch are required');
  const list = Array.isArray(rows) ? rows : [];
  const byEmail = registration && registration.byEmail instanceof Map ? registration.byEmail : new Map();
  const duplicates = new Set(((registration && registration.duplicates) || []).map(lib.normEmail));
  const sourceRows = list.map(row => {
    const rowKey = resultRowKey(row, {program,batch}), sourceEmail = lib.normEmail(row.sourceEmail);
    const override = correctionFor(opts.emailOverrides, rowKey);
    const explicit = override !== undefined && override !== null;
    const email = explicit ? lib.normEmail(override) : sourceEmail;
    return {row,rowKey,sourceEmail,email,explicit,emailCorrected:explicit && email !== sourceEmail};
  });
  const counts = new Map(), sourceCounts = new Map();
  for (const entry of sourceRows) {
    if (entry.email) counts.set(entry.email, (counts.get(entry.email) || 0) + 1);
    if (entry.sourceEmail) sourceCounts.set(entry.sourceEmail, (sourceCounts.get(entry.sourceEmail) || 0) + 1);
  }
  const students = sourceRows.map(({row,rowKey,sourceEmail,email,explicit,emailCorrected}) => {
    const reg = byEmail.get(email), reasons = [];
    const candidates = registrationCandidates(registration, row, program);
    const review = email && duplicates.has(email) ? registrationReview(registration, email) : null;
    const confirmation = correctionFor(opts.identityConfirmations, rowKey);
    const confirmed = !!(review && confirmation === review.fingerprint);
    if (explicit && (!email || !intake.isEmail(email))) reasons.push('correct email is invalid; enter a registration email');
    else if (!intake.isEmail(email)) reasons.push('missing or invalid email');
    else if (counts.get(email) !== 1 || (sourceEmail && sourceCounts.get(sourceEmail) > 1)) reasons.push('duplicate email in results');
    if (email && duplicates.has(email) && !confirmed) reasons.push('multiple registration records');
    if (!reg) reasons.push(emailCorrected ? 'correct email has no registration match' : 'registration match not found');
    if (!lib.text(row.fullName) && !(lib.text(row.firstName) && lib.text(row.lastName))) reasons.push('result has no complete student name');
    if (reg && resultNameDiffers(reg, row)) reasons.push(emailCorrected ? 'correct email belongs to a different registration name' : 'result name differs from registration');
    if (reg && !programMatches(reg.program, program)) reasons.push(emailCorrected ? 'correct email registration program differs from selected scope' : 'registration program differs from selected scope');
    if (lib.text(row.program) && lib.normProgram(scopeProgram(row.program, [scope.program, ...emailConfig.DEFAULT_PROGRAMS.map(p => p.program)])) !== program) reasons.push('program differs from selected scope');
    if (lib.text(row.batch) && !lib.sameBatch(row.batch, batch)) reasons.push('batch differs from selected scope');
    const raw = lib.text(row.grade);
    const percent = raw ? Number(lib.formatGrade(raw, row.gradeScale).replace('%', '')) : NaN;
    if (raw && (!Number.isFinite(percent) || percent < 0 || percent > 100)) reasons.push('grade is invalid or outside 0–100%');
    const explicitResult = intake.normalizeResult(row.result);
    if (lib.text(row.result) && !explicitResult) reasons.push('unrecognized result status');
    const fromGrade = Number.isFinite(percent) && percent >= 0 && percent <= 100 ? (percent >= passing ? 'PASSED' : 'FAILED') : '';
    if (explicitResult && fromGrade && explicitResult !== fromGrade) reasons.push('result conflicts with grade');
    const result = explicitResult || fromGrade;
    if (!result) reasons.push('no valid result or grade');
    const named = reg && intake.displayName(reg);
    if (reg && !lib.text(named)) reasons.push('registration has no usable name');
    return { line:row.line, email, fullName:lib.text(named || resultName(row) || row.fullName), program:lib.text(scope.program), batch:lib.text(scope.batch),
      result, grade:raw && Number.isFinite(percent) && percent >= 0 && percent <= 100 ? percent.toFixed(2) + '%' : '',
      certNumber:lib.text(row.certNumber), examDate:lib.text(row.examDate), status:reasons.length ? 'held' : 'ready', reasons,
      rowKey, sourceEmail, ...(emailCorrected ? {emailCorrected:true} : {}), ...(candidates.length ? {registrationCandidates:candidates} : {}),
      ...(review ? {registrationReview:review} : {}), ...(confirmed ? {registrationConfirmed:true} : {}) };
  });
  return { students, ready:students.filter(s => s.status === 'ready').length, held:students.filter(s => s.status === 'held').length };
}
module.exports = { planExistingResults, resolveExistingScope, scopeBatch, resultName, resultRowKey, resultCorrections, savedResultStudent };
