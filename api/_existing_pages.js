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

// A staff correction belongs to one linked row, not to an email alias or a
// guessed ID. The source email is deliberately part of the key: if the linked
// identity changes, a previous correction must not silently follow it.
function pageListRowKey(line, row) {
  const identity = [line, lib.normName(row.title), lib.normName(row.fullName), lib.normEmail(row.sourceEmail),
    lib.text(row.suppliedId), lib.text(row.url), lib.normProgram(row.program)];
  return 'row_' + crypto.createHash('sha256').update(JSON.stringify(identity)).digest('hex');
}

function own(map, key) { return key && Object.prototype.hasOwnProperty.call(map, key); }
function overrideFor(map, row, sourceCounts) {
  if (own(map, row.rowKey)) return {value:map[row.rowKey], targeted:true};
  // Support older email-keyed requests only when the linked email identifies
  // one row. Row keys are preferred and are always used by the dashboard.
  if (row.sourceEmail && own(map, row.sourceEmail) && sourceCounts.get(row.sourceEmail) === 1) return {value:map[row.sourceEmail], targeted:false};
  return {};
}

function pageListPlan(values, batch, options) {
  const opts = options || {};
  const overrides = opts.overrides && typeof opts.overrides === 'object' && !Array.isArray(opts.overrides) ? opts.overrides : {};
  const emailOverrides = opts.emailOverrides && typeof opts.emailOverrides === 'object' && !Array.isArray(opts.emailOverrides) ? opts.emailOverrides : {};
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
  const sourceEmails = count(r => r.sourceEmail);
  for (const row of rows) {
    const id = overrideFor(overrides, row, sourceEmails);
    if (id.value !== undefined && id.value !== '') {
      const corrected = exactPageId(id.value);
      if (corrected) { row.pageId = corrected; row.exactId = corrected; row.idSource = 'staff exact ID'; }
      else row.invalidOverride = true;
    }
    const email = overrideFor(emailOverrides, row, sourceEmails);
    if (email.value !== undefined && email.value !== '') {
      const proposed = lib.normEmail(email.value);
      if (intake.isEmail(proposed)) {
        row.email = proposed; row.emailCorrected = proposed !== row.sourceEmail; row.emailOverrideApplied = true;
        row.emailCorrectionSource = 'staff input';
      } else row.invalidEmailOverride = true;
    } else if (email.value === undefined) {
      // Only reuse a previously confirmed association for the same linked row,
      // source email, URL and exact ID. It is still checked against the saved
      // ready name/program below; a held Phase 2 identity is never bypassed.
      const prior = savedCorrections.filter(r => r && r.status === 'VERIFIED' && r.emailCorrected === true && r.rowKey === row.rowKey &&
        lib.normEmail(r.sourceEmail) === row.sourceEmail && lib.text(r.url) === row.url &&
        (row.exactId ? r.pageId === row.exactId : lib.text(r.linkedPageId) === row.suppliedId) && intake.isEmail(r.email));
      if (prior.length === 1) {
        row.email = lib.normEmail(prior[0].email); row.emailCorrected = row.email !== row.sourceEmail;
        row.emailCorrectionSource = 'previously verified link';
      }
    }
  }
  const emails = count(r => r.email), ids = count(r => r.pageId), urls = count(r => r.url);
  const saved = batch && Array.isArray(batch.students) ? batch.students : [];
  const students = saved.filter(s => s && s.status !== 'held');
  const held = [...(batch && Array.isArray(batch.held) ? batch.held : []), ...saved.filter(s => s && s.status === 'held')];
  const sameProgram = (a, b) => lib.normProgram(a) && lib.normProgram(a) === lib.normProgram(b);
  const sameName = (a, b) => lib.normName(a) && lib.normName(a) === lib.normName(b);
  return rows.map(row => {
    const reasons = [];
    const matches = students.filter(s => lib.normEmail(s.email) === row.email && sameProgram(s.program, row.program));
    const originalMatches = students.filter(s => row.sourceEmail && lib.normEmail(s.email) === row.sourceEmail && sameProgram(s.program, row.program));
    const heldEmail = held.filter(s => row.email && lib.normEmail(s.email) === row.email && sameProgram(s.program, row.program));
    const heldSource = held.filter(s => row.sourceEmail && lib.normEmail(s.email) === row.sourceEmail && sameProgram(s.program, row.program));
    const readyName = students.filter(s => sameName(s.fullName, row.fullName) && sameProgram(s.program, row.program));
    const heldName = held.filter(s => sameName(s.fullName, row.fullName) && sameProgram(s.program, row.program));
    const uniqueName = readyName.length === 1 && !heldName.length && intake.isEmail(readyName[0].email);
    if (row.invalidEmailOverride) reasons.push('staff correct email is invalid; enter the email from saved Phase 2 results');
    if (!intake.isEmail(row.email) && !row.invalidEmailOverride) reasons.push('missing or invalid email');
    if (row.email && emails.get(row.email) > 1) reasons.push('duplicate email in linked list');
    if (row.sourceEmail && sourceEmails.get(row.sourceEmail) > 1 && !row.emailCorrected && !reasons.includes('duplicate email in linked list')) reasons.push('duplicate email in linked list');
    if (row.emailCorrected && originalMatches.length && !originalMatches.some(s => lib.normEmail(s.email) === row.email)) reasons.push('linked email already matches a different saved student; review Phase 2 before changing');
    if (heldEmail.length || (row.emailCorrected && heldSource.length)) reasons.push('this email is held in Phase 2; resolve the saved registration/result there');
    if (heldName.length && !heldEmail.length && !(row.emailCorrected && heldSource.length)) reasons.push('same name is held in Phase 2; resolve the saved registration/result there');
    if (!row.exactId) reasons.push('missing or invalid exact page ID; export it as text or recover it from an authenticated source');
    if (row.invalidOverride) reasons.push('staff exact ID is invalid; do not enter a rounded or scientific-notation value');
    if (row.exactId && ids.get(row.pageId) > 1) reasons.push('duplicate page ID in linked list');
    if (row.url && urls.get(row.url) > 1) reasons.push('duplicate URL in linked list');
    let url;
    try { url = new URL(row.url); } catch (_) {}
    if (!url || url.protocol !== 'https:' || url.username || url.password || url.hash) reasons.push('invalid HTTPS page URL');
    if (!/^(LIVE|PUBLISHED)$/i.test(row.status)) reasons.push('page is not listed as live');
    if (matches.length !== 1 && !row.invalidEmailOverride) reasons.push(matches.length ? 'multiple saved students match' : 'no matching saved student and program');
    if (matches.length === 1) {
      const s = matches[0];
      if (!row.fullName || !sameName(row.fullName, s.fullName)) reasons.push('full name differs from saved student');
      if (!row.title || lib.normName(row.title) !== lib.normName(intake.titleNameOf({fullName:s.fullName, program:s.program}))) reasons.push('title differs from student and program');
      // The existing FOR BLOGGER export commonly has an empty RESULT cell.
      // Blank says nothing; Phase 2 is authoritative. Any nonempty unknown or
      // conflicting value stays held rather than being interpreted as PASSED.
      if (row.result && intake.normalizeResult(row.result) !== s.result) reasons.push('listed result differs from saved result');
      if (s.result !== 'PASSED') reasons.push('saved result is not PASSED');
      if (!lib.text(s.grade) || !lib.text(s.certNumber)) reasons.push('saved grade or certificate number missing');
    }
    return {...row, student:!row.invalidEmailOverride && matches.length === 1 ? matches[0] : null,
      nameMatch:uniqueName ? {email:lib.normEmail(readyName[0].email), fullName:readyName[0].fullName} : null,
      phase2Held:Boolean(heldEmail.length || heldSource.length || heldName.length), state:reasons.length ? 'held' : 'needs_page_verification', reasons};
  });
}
module.exports = { HEADERS, exactPageId, pageListPlan, pageListRowKey };
