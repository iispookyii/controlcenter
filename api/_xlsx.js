/* ==========================================================================
   CONTROL CENTER — a small .xlsx reader (no dependency)

   The staff export their list of students as .xlsx. An .xlsx file is a ZIP of
   XML parts, so the first worksheet is read with zlib and a few patterns:
   stored and deflated entries, the shared strings, and cells that hold text,
   a number or TRUE/FALSE. A formula comes back as its last result.

   Dates stay the serial number Excel stores (the lists here carry none).
   ========================================================================== */

const zlib = require("node:zlib");

const EOCD = 0x06054b50;      // end of central directory
const CENTRAL = 0x02014b50;   // central directory entry
const LOCAL = 0x04034b50;     // local file header
const MAX_ENTRY = 64 * 1024 * 1024;   // an inflated part larger than this is not a list

/* name -> Buffer of every entry of the ZIP. */
function entries(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) throw new Error("The file is not an .xlsx workbook.");
  let eocd = -1;
  for (let i = buffer.length - 22; i >= 0 && i >= buffer.length - 22 - 65536; i--) {
    if (buffer.readUInt32LE(i) === EOCD) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("The file is not an .xlsx workbook.");
  const count = buffer.readUInt16LE(eocd + 10);
  let at = buffer.readUInt32LE(eocd + 16);
  const out = new Map();
  for (let n = 0; n < count; n++) {
    if (at + 46 > buffer.length || buffer.readUInt32LE(at) !== CENTRAL) throw new Error("The .xlsx file is damaged.");
    const method = buffer.readUInt16LE(at + 10);
    const size = buffer.readUInt32LE(at + 20);
    const nameLen = buffer.readUInt16LE(at + 28);
    const extraLen = buffer.readUInt16LE(at + 30);
    const commentLen = buffer.readUInt16LE(at + 32);
    const offset = buffer.readUInt32LE(at + 42);
    const name = buffer.toString("utf8", at + 46, at + 46 + nameLen);
    if (buffer.readUInt32LE(offset) !== LOCAL) throw new Error("The .xlsx file is damaged.");
    const start = offset + 30 + buffer.readUInt16LE(offset + 26) + buffer.readUInt16LE(offset + 28);
    const data = buffer.subarray(start, start + size);
    if (method === 0) out.set(name, Buffer.from(data));
    else if (method === 8) {
      try { out.set(name, zlib.inflateRawSync(data, { maxOutputLength: MAX_ENTRY })); }
      catch (_) { out.set(name, null); }   // damaged, or far too large
    } else out.set(name, null);            // an entry this reader cannot open
    at += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decode(value) {
  return String(value).replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, code) => {
    if (code[0] === "#") {
      const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
    }
    const key = code.toLowerCase();
    return Object.prototype.hasOwnProperty.call(NAMED, key) ? NAMED[key] : all;
  });
}

function attribute(tag, name) {
  const m = new RegExp(`\\b${name}="([^"]*)"`).exec(tag);
  return m ? decode(m[1]) : "";
}

function sharedStrings(xml) {
  const out = [];
  const si = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = si.exec(xml))) {
    const body = m[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");   // phonetic hints are not text
    let text = "";
    const t = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let part;
    while ((part = t.exec(body))) text += decode(part[1]);
    out.push(text);
  }
  return out;
}

/* "AB12" -> 27 (A is 0) */
function colIndex(ref) {
  let n = 0;
  for (const ch of ref) {
    const c = ch.charCodeAt(0);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
}

function sheetRows(xml, strings) {
  const rows = [];
  const rowRe = /<row\b([^>]*?)(\/>|>([\s\S]*?)<\/row>)/g;
  let r;
  while ((r = rowRe.exec(xml))) {
    const ref = /\br="(\d+)"/.exec(r[1]);
    const index = ref ? Number(ref[1]) - 1 : rows.length;
    const cells = [];
    let col = -1;
    const cellRe = /<c\b([^>]*?)(\/>|>([\s\S]*?)<\/c>)/g;
    let c;
    while ((c = cellRe.exec(r[3] || ""))) {
      const attrs = c[1];
      const body = c[3] || "";
      const where = /\br="([A-Z]+)\d+"/.exec(attrs);
      col = where ? colIndex(where[1]) : col + 1;
      const type = /\bt="([^"]+)"/.exec(attrs);
      let value = "";
      if (type && type[1] === "inlineStr") {
        const t = /<t\b[^>]*>([\s\S]*?)<\/t>/.exec(body);
        value = t ? decode(t[1]) : "";
      } else {
        const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body);
        const raw = v ? decode(v[1]) : "";
        if (type && type[1] === "s") {
          const shared = strings[Number(raw)];
          value = shared === undefined ? "" : shared;
        } else if (type && type[1] === "b") {
          value = raw === "1" ? "TRUE" : "FALSE";
        } else {
          value = raw;
        }
      }
      cells[col] = value;
      if (col >= cells.length) cells.length = col + 1;
    }
    for (let i = 0; i < cells.length; i++) if (cells[i] === undefined) cells[i] = "";
    rows[index] = cells;
  }
  const out = [];
  for (let i = 0; i < rows.length; i++) out.push(rows[i] || []);
  return out;
}

/* The first worksheet of the workbook: { sheetName, rows } with rows as arrays
   of text, one per row of the sheet. */
function readXlsx(input) {
  const files = entries(Buffer.isBuffer(input) ? input : Buffer.from(input));
  const part = (name) => {
    const found = files.get(name);
    if (found === undefined) throw new Error("The .xlsx file is damaged.");
    if (found === null) throw new Error("A part of the .xlsx file cannot be opened (it is encrypted, damaged or too large). Save it again as .xlsx or export it as CSV.");
    return found.toString("utf8");
  };
  const workbook = part("xl/workbook.xml");
  const first = /<sheet\b[^>]*?\/?>/.exec(workbook);
  if (!first) throw new Error("The workbook has no sheet.");
  const sheetName = attribute(first[0], "name");
  const relId = attribute(first[0], "r:id");
  let target = "";
  if (relId && files.has("xl/_rels/workbook.xml.rels")) {
    const rels = part("xl/_rels/workbook.xml.rels");
    const rel = new RegExp(`<Relationship\\b[^>]*?\\bId="${relId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*?>`).exec(rels);
    if (rel) target = attribute(rel[0], "Target");
  }
  if (!target) target = "worksheets/sheet1.xml";
  const path = target.startsWith("/") ? target.slice(1) : "xl/" + target.replace(/^\.\//, "");
  const strings = files.has("xl/sharedStrings.xml") ? sharedStrings(part("xl/sharedStrings.xml")) : [];
  return { sheetName, rows: sheetRows(part(path), strings) };
}

module.exports = { readXlsx, entries, decode };
