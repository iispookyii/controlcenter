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
function overrideFor(map, row, sourceCounts) {
  if (own(map, row.rowKey)) return {value:map[row.rowKey], targeted:true};
  // Older exact-ID requests may use an email only when it identifies one row.
  if (row.sourceEmail && own(map, row.sourceEmail) && sourceCounts.get(row.sourceEmail) === 1) return {value:map[row.sourceEmail], targeted:false};
  return {};
}

// Blogger titles from older runs sometimes omit a middle name or initial.
// Compare first and last names (including compound surnames); when both sides
// give a middle name/initial, conflicting ones are not the same person.
const nameWords = value => lib.normName(value).split(' ').filter(Boolean);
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
  const sourceEmails = count(r => r.sourceEmail);
  const saved = batch && Array.isArray(batch.students) ? batch.students : [];
  const students = saved.filter(s => s && s.status !== 'held');
  const held = [...(batch && Array.isArray(batch.held) ? batch.held : []), ...saved.filter(s => s && s.status === 'held')].filter(Boolean);
  const sameProgram = (a, b) => lib.normProgram(a) && lib.normProgram(a) === lib.normProgram(b);
  const matchesEmail = (items, email, program) => email ? items.filter(s => lib.normEmail(s.email) === email && sameProgram(s.program, program)) : [];
  const matchesName = (items, name, program) => items.filter(s => pageNameMatches(s, name) && sameProgram(s.program, program));
  for (const row of rows) {
    const id = overrideFor(overrides, row, sourceEmails);
    if (id.value !== undefined && id.value !== '') {
      const corrected = exactPageId(id.value);
      if (corrected) { row.pageId = corrected; row.exactId = corrected; row.idSource = 'staff exact ID'; }
      else row.invalidOverride = true;
    }
    const original = matchesEmail(students, row.sourceEmail, row.program);
    const heldSource = matchesEmail(held, row.sourceEmail, row.program);
    const heldName = matchesName(held, row.fullName, row.program);
    const readyName = matchesName(students, row.fullName, row.program);
    const uniqueName = readyName.length === 1 && !heldName.length && intake.isEmail(readyName[0].email);
    row.nameMatch = uniqueName ? {email:lib.normEmail(readyName[0].email), fullName:readyName[0].fullName} : null;
    row.phase2Held = Boolean(heldSource.length || heldName.length);
    // The linked email is not authoritative. A unique exact saved name and
    // program supplies the email when the linked email is wrong or blank.
    // Never redirect an email already assigned to another saved/held student.
    if (!original.length && !heldSource.length && uniqueName) {
      const candidate = lib.normEmail(readyName[0].email);
      if (candidate !== row.sourceEmail) {
        row.email = candidate; row.emailCorrected = true; row.emailCorrectionSource = 'Phase 2 saved result';
        const prior = savedCorrections.filter(r => r && r.status === 'VERIFIED' && r.emailCorrected === true && r.rowKey === row.rowKey &&
          lib.normEmail(r.sourceEmail) === row.sourceEmail && lib.text(r.url) === row.url &&
          (row.exactId ? r.pageId === row.exactId : lib.text(r.linkedPageId) === row.suppliedId) && lib.normEmail(r.email) === candidate);
        if (prior.length === 1) row.emailCorrectionSource = 'previously verified link';
      }
    }
  }
  const emails = count(r => r.email), ids = count(r => r.pageId), urls = count(r => r.url);
  return rows.map(row => {
    const reasons = [];
    const matches = matchesEmail(students, row.email, row.program);
    const originalMatches = matchesEmail(students, row.sourceEmail, row.program);
    const heldEmail = matchesEmail(held, row.email, row.program);
    const heldSource = matchesEmail(held, row.sourceEmail, row.program);
    const heldName = matchesName(held, row.fullName, row.program);
    const readyName = matchesName(students, row.fullName, row.program);
    if (readyName.length > 1) reasons.push('multiple saved students match');
    if (!intake.isEmail(row.email)) reasons.push('missing or invalid email');
    if (row.email && emails.get(row.email) > 1) reasons.push('duplicate email in linked list');
    if (row.sourceEmail && sourceEmails.get(row.sourceEmail) > 1 && !reasons.includes('duplicate email in linked list')) reasons.push('duplicate email in linked list');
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
    if (matches.length !== 1 && (matches.length === 0 || !reasons.includes('multiple saved students match'))) reasons.push(matches.length ? 'multiple saved students match' : 'no matching saved student and program');
    if (matches.length === 1) {
      const s = matches[0];
      if (!row.fullName || !pageNameMatches(row.fullName, s)) reasons.push('full name differs from saved student');
      if (!row.title || !pageTitleMatches(row.title, s, row.program)) reasons.push('title differs from student and program');
      // Blank says nothing; Phase 2 is authoritative. Unknown/conflicting
      // nonblank values remain held rather than being interpreted as PASSED.
      if (row.result && intake.normalizeResult(row.result) !== s.result) reasons.push('listed result differs from saved result');
      if (s.result !== 'PASSED') reasons.push('saved result is not PASSED');
      if (!lib.text(s.grade) || !lib.text(s.certNumber)) reasons.push('saved grade or certificate number missing');
    }
    return {...row, student:matches.length === 1 && readyName.length <= 1 && !heldName.length && !heldEmail.length ? matches[0] : null,
      state:reasons.length ? 'held' : 'needs_page_verification', reasons};
  });
}
module.exports = { HEADERS, exactPageId, pageListPlan, pageListRowKey, pageNameMatches, pageTitleMatches };
