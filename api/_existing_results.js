/* Phase 2 independent-cohort planner. It never reads or writes FOR POSTER,
   Blogger, QR or e-mail state. Ambiguous identities remain held. */
const intake = require('./_intake');
const lib = require('./_blogger');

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
    if (lib.text(row.program) && lib.normProgram(row.program) !== program) reasons.push('program differs from selected scope');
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
module.exports = { planExistingResults };
