/* Phase 2 independent-cohort planner. It never reads or writes FOR POSTER,
   Blogger, QR or e-mail state. Ambiguous identities remain held. */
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

function planExistingResults(rows, registration, scope, passing = intake.PASSING_GRADE) {
  const program = lib.normProgram(scope && scope.program);
  const batch = lib.normBatch(scope && scope.batch);
  if (!program || !batch) throw new Error('A program and batch are required');
  const list = Array.isArray(rows) ? rows : [];
  const counts = new Map();
  for (const row of list) {
    const email = lib.normEmail(row.sourceEmail);
    if (email) counts.set(email, (counts.get(email) || 0) + 1);
  }
  const byEmail = registration && registration.byEmail instanceof Map ? registration.byEmail : new Map();
  const duplicates = new Set(((registration && registration.duplicates) || []).map(lib.normEmail));
  const students = list.map(row => {
    const email = lib.normEmail(row.sourceEmail);
    const reg = byEmail.get(email);
    const reasons = [];
    if (!intake.isEmail(email)) reasons.push('missing or invalid email');
    else if (counts.get(email) !== 1) reasons.push('duplicate email in results');
    if (email && duplicates.has(email)) reasons.push('multiple registration records');
    if (!reg) reasons.push('registration match not found');
    if (!lib.text(row.fullName) && !(lib.text(row.firstName) && lib.text(row.lastName))) reasons.push('result has no complete student name');
    if (reg && intake.nameDiscrepancy(reg, row).length) reasons.push('result name differs from registration');
    if (lib.text(row.program) && lib.normProgram(scopeProgram(row.program, [scope.program, ...emailConfig.DEFAULT_PROGRAMS.map(p => p.program)])) !== program) reasons.push('program differs from selected scope');
    if (lib.text(row.batch) && !lib.sameBatch(row.batch, batch)) reasons.push('batch differs from selected scope');
    const raw = lib.text(row.grade);
    const percent = raw ? Number(lib.formatGrade(raw, row.gradeScale).replace('%', '')) : NaN;
    if (raw && (!Number.isFinite(percent) || percent < 0 || percent > 100)) reasons.push('grade is invalid or outside 0–100%');
    const explicit = intake.normalizeResult(row.result);
    if (lib.text(row.result) && !explicit) reasons.push('unrecognized result status');
    const fromGrade = Number.isFinite(percent) && percent >= 0 && percent <= 100 ? (percent >= passing ? 'PASSED' : 'FAILED') : '';
    if (explicit && fromGrade && explicit !== fromGrade) reasons.push('result conflicts with grade');
    const result = explicit || fromGrade;
    if (!result) reasons.push('no valid result or grade');
    const named = reg && intake.displayName(reg);
    if (reg && !lib.text(named)) reasons.push('registration has no usable name');
    return { line:row.line, email, fullName:lib.text(named || row.fullName), program:lib.text(scope.program), batch:lib.text(scope.batch),
      result, grade:raw && Number.isFinite(percent) && percent >= 0 && percent <= 100 ? percent.toFixed(2) + '%' : '',
      certNumber:lib.text(row.certNumber), examDate:lib.text(row.examDate), status:reasons.length ? 'held' : 'ready', reasons };
  });
  return { students, ready:students.filter(s => s.status === 'ready').length, held:students.filter(s => s.status === 'held').length };
}
module.exports = { planExistingResults, resolveExistingScope, scopeBatch };
