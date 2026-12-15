/* Read-only matching for a shared Blogger page export. Passing this first check
   is not permission to edit: the API must read the authenticated page and
   independently verify its ID, title, URL, program and certificate first. */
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

function pageListPlan(values, batch, options) {
  const opts = options || {};
  const overrides = opts.overrides && typeof opts.overrides === 'object' ? opts.overrides : {};
  const types = Array.isArray(opts.types) ? opts.types : [];
  const table = Array.isArray(values) ? values : [];
  const heads = (table[0] || []).map(lib.normHeader);
  for (const header of HEADERS) {
    if (heads.filter(h => h === header).length !== 1) throw lib.fail('page_headers', `The page list must have one ${header} column.`, 400);
  }
  const col = Object.fromEntries(HEADERS.map(h => [h, heads.indexOf(h)]));
  const rows = table.slice(1).map((r, i) => {
    const raw = r[col['PAGE ID']];
    const email = lib.normEmail(r[col.EMAIL]);
    const override = Object.prototype.hasOwnProperty.call(overrides, email) ? overrides[email] : undefined;
    const type = (types[i + 1] || [])[col['PAGE ID']] || '';
    const pageId = exactPageId(raw, type);
    const corrected = override !== undefined ? exactPageId(override) : '';
    return {line:i + 2, title:lib.text(r[col['TITLE NAME']]), fullName:lib.text(r[col['FULL NAME']]),
      status:lib.text(r[col['PAGE STATUS']]), pageId:corrected || pageId || lib.text(raw), url:lib.text(r[col['LIVE URL']]),
      email, program:lib.text(r[col.PROGRAM]), result:lib.text(r[col.RESULT]),
      suppliedId:lib.text(raw), exactId:corrected || pageId, idSource:corrected ? 'staff exact ID' : pageId ? 'shared link' : '',
      ...(override !== undefined && !corrected ? {invalidOverride:true} : {})};
  }).filter(r => [r.title,r.fullName,r.pageId,r.url,r.email,r.program,r.result,r.status].some(Boolean));
  if (rows.length > 500) throw lib.fail('page_list_too_large', 'The page list is limited to 500 entries per preview.', 400);
  const count = key => {
    const counts = new Map();
    rows.forEach(r => { const value = key(r); if (value) counts.set(value, (counts.get(value) || 0) + 1); });
    return counts;
  };
  const emails = count(r => r.email), ids = count(r => r.pageId), urls = count(r => r.url);
  const students = (batch && Array.isArray(batch.students)) ? batch.students : [];
  return rows.map(row => {
    const reasons = [];
    const matches = students.filter(s => lib.normEmail(s.email) === row.email && lib.normProgram(s.program) === lib.normProgram(row.program));
    if (!intake.isEmail(row.email)) reasons.push('missing or invalid email');
    if (row.email && emails.get(row.email) > 1) reasons.push('duplicate email in linked list');
    if (!row.exactId) reasons.push('missing or invalid exact page ID; export it as text or recover it from an authenticated source');
    if (row.invalidOverride) reasons.push('staff exact ID is invalid; do not enter a rounded or scientific-notation value');
    if (row.exactId && ids.get(row.pageId) > 1) reasons.push('duplicate page ID in linked list');
    if (row.url && urls.get(row.url) > 1) reasons.push('duplicate URL in linked list');
    let url;
    try { url = new URL(row.url); } catch (_) {}
    if (!url || url.protocol !== 'https:' || url.username || url.password || url.hash) reasons.push('invalid HTTPS page URL');
    if (!/^(LIVE|PUBLISHED)$/i.test(row.status)) reasons.push('page is not listed as live');
    if (matches.length !== 1) reasons.push(matches.length ? 'multiple saved students match' : 'no matching saved student and program');
    if (matches.length === 1) {
      const s = matches[0];
      if (!row.fullName || lib.normName(row.fullName) !== lib.normName(s.fullName)) reasons.push('full name differs from saved student');
      if (!row.title || lib.normName(row.title) !== lib.normName(intake.titleNameOf({fullName:s.fullName, program:s.program}))) reasons.push('title differs from student and program');
      // The existing FOR BLOGGER export commonly has an empty RESULT cell.
      // Blank says nothing; Phase 2 is authoritative. Any nonempty unknown or
      // conflicting value stays held rather than being interpreted as PASSED.
      if (row.result && intake.normalizeResult(row.result) !== s.result) reasons.push('listed result differs from saved result');
      if (s.result !== 'PASSED') reasons.push('saved result is not PASSED');
      if (!lib.text(s.grade) || !lib.text(s.certNumber)) reasons.push('saved grade or certificate number missing');
    }
    return {...row, student:matches.length === 1 ? matches[0] : null, state:reasons.length ? 'held' : 'needs_page_verification', reasons};
  });
}
module.exports = { HEADERS, exactPageId, pageListPlan };
