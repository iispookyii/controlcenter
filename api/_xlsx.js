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

function sheetRows(xml, strings, types) {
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
      if (types) {
        if (!types[index]) types[index] = [];
        types[index][col] = type ? type[1] : 'n';
      }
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
/* Every sheet of the workbook, in the order they are shown, each with its
   name and its rows. A workbook of the institute is not one table: the quizzes
   are tabs, and the tab called PASSED is the one that carries the result. */
function readSheets(input, options) {
  const files = entries(Buffer.isBuffer(input) ? input : Buffer.from(input));
  const part = (name) => {
    const found = files.get(name);
    if (found === undefined) throw new Error("The .xlsx file is damaged.");
    if (found === null) throw new Error("A part of the .xlsx file cannot be opened (it is encrypted, damaged or too large). Save it again as .xlsx or export as CSV.");
    return found.toString("utf8");
  };
  const workbook = part("xl/workbook.xml");
  const tags = workbook.match(/<sheet\b[^>]*?\/?>/g) || [];
  if (!tags.length) throw new Error("The workbook has no sheet.");
  const rels = files.has("xl/_rels/workbook.xml.rels") ? part("xl/_rels/workbook.xml.rels") : "";
  const targetOf = (relId) => {
    if (!relId || !rels) return "";
    const rel = new RegExp(`<Relationship\\b[^>]*?\\bId="${relId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*?>`).exec(rels);
    return rel ? attribute(rel[0], "Target") : "";
  };
  const strings = files.has("xl/sharedStrings.xml") ? sharedStrings(part("xl/sharedStrings.xml")) : [];
  const sheets = [];
  tags.forEach((tag, i) => {
    const target = targetOf(attribute(tag, "r:id")) || `worksheets/sheet${i + 1}.xml`;
    const path = target.startsWith("/") ? target.slice(1) : "xl/" + target.replace(/^\.\//, "");
    let rows = [];
    const types = options && options.cellTypes ? [] : null;
    /* A sheet part that is missing is skipped, not fatal: the others are still
       a workbook the staff can read. */
    try { if (files.has(path) && files.get(path) !== null) rows = sheetRows(part(path), strings, types); }
    catch (_) { rows = []; }
    sheets.push({ sheetName: attribute(tag, "name") || `Sheet ${i + 1}`, rows, ...(types ? { types } : {}) });
  });
  return sheets;
}

/* The first sheet, which is what a file with one table means. */
function readXlsx(input) {
  const sheets = readSheets(input);
  return { sheetName: sheets[0].sheetName, rows: sheets[0].rows };
}



/* ==========================================================================
   The other direction: a small .xlsx writer (no dependency)

   Two sheets are enough here, so the parts are written by hand: the workbook,
   the relationships, one worksheet per sheet, and the styles the certificates
   and the membership IDs use (a bold header, a column of widths).

   A string is written as an inline string. Excel, LibreOffice and Google Sheets
   all read it, and it keeps the writer free of a shared-string table.
   ========================================================================== */

const CRC = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let c = -1;
  for (let i = 0; i < buffer.length; i++) c = CRC[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

/* One entry of the ZIP: deflated when that is smaller, stored when it is not. */
function zipEntry(name, body) {
  const data = Buffer.isBuffer(body) ? body : Buffer.from(String(body), "utf8");
  const nameBuf = Buffer.from(name, "utf8");
  const deflated = zlib.deflateRawSync(data, { level: 9 });
  const useDeflate = deflated.length < data.length;
  const payload = useDeflate ? deflated : data;
  const method = useDeflate ? 8 : 0;
  const crc = crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);          // version needed
  local.writeUInt16LE(0x0800, 6);      // UTF-8 names
  local.writeUInt16LE(method, 8);
  local.writeUInt16LE(0, 10);          // time
  local.writeUInt16LE(0x21, 12);       // date: 1980-01-01
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(payload.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  local.writeUInt16LE(0, 28);
  return { name: nameBuf, local, payload, crc, method, size: data.length };
}

function zip(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const file of files) {
    const meta = zipEntry(file.name, file.body);
    const head = Buffer.concat([meta.local, meta.name]);
    parts.push(head, meta.payload);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);        // made by
    entry.writeUInt16LE(20, 6);        // version needed
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(meta.method, 10);
    entry.writeUInt16LE(0, 12);
    entry.writeUInt16LE(0x21, 14);
    entry.writeUInt32LE(meta.crc, 16);
    entry.writeUInt32LE(meta.payload.length, 20);
    entry.writeUInt32LE(meta.size, 24);
    entry.writeUInt16LE(meta.name.length, 28);
    entry.writeUInt16LE(0, 30);        // extra
    entry.writeUInt16LE(0, 32);        // comment
    entry.writeUInt16LE(0, 34);        // disk
    entry.writeUInt16LE(0, 36);        // internal attributes
    entry.writeUInt32LE(0, 38);        // external attributes
    entry.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([entry, meta.name]));
    offset += head.length + meta.payload.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...parts, directory, end]);
}

const xmlEscape = (value) => String(value === null || value === undefined ? "" : value)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  /* Control characters are not allowed in XML. */
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");

/* "AB" for 27, so a cell can be named without a lookup table. */
function excelColumn(index) {
  let n = Number(index) + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/* The parts every workbook needs, whatever the sheets hold. */
function workbookParts(sheets) {
  const n = sheets.length;
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets
    .map((s, i) => `<sheet name="${xmlEscape(s.title)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`;
  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
    .map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  return { n, workbook, workbookRels };
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="49" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

/* One worksheet. A cell is a string (s) or a number (n); the header row is
   bold and every column keeps a width. */
function worksheet(sheet) {
  const rows = Array.isArray(sheet.rows) ? sheet.rows : [];
  const widths = Array.isArray(sheet.widths) ? sheet.widths : [];
  const textColumns = new Set(Array.isArray(sheet.textColumns) ? sheet.textColumns : []);
  const hyperlinkColumns = new Set(Array.isArray(sheet.hyperlinkColumns) ? sheet.hyperlinkColumns : []);
  const links = [];
  const rowXml = rows.map((row, r) => {
    const cells = (row || []).map((value, c) => {
      const ref = `${excelColumn(c)}${r + 1}`;
      const asText = textColumns.has(c);
      const style = r === 0 ? ` s="${asText ? 3 : 1}"` : asText ? ' s="2"' : "";
      if (value === null || value === undefined || value === "") return asText ? `<c r="${ref}"${style}/>` : "";
      if (r > 0 && hyperlinkColumns.has(c) && /^https?:\/\//i.test(String(value))) links.push({ ref, target: String(value), id: `rId${links.length + 1}` });
      if (!asText && typeof value === "number" && Number.isFinite(value)) return `<c r="${ref}"${style}><v>${value}</v></c>`;
      return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
    }).join("");
    return `<row r="${r + 1}">${cells}</row>`;
  }).join("");
  const cols = widths.length
    ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Number(w) || 12}" customWidth="1"${textColumns.has(i) ? ' style="2"' : ''}/>`).join("")}</cols>`
    : "";
  const hyperlinkXml = links.length ? `<hyperlinks>${links.map(link => `<hyperlink ref="${link.ref}" r:id="${link.id}"/>`).join("")}</hyperlinks>` : "";
  return { xml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${rowXml}</sheetData>${hyperlinkXml}</worksheet>`, links };
}

/* sheets: [{ title, rows: [[...]], widths: [..], textColumns: [index], hyperlinkColumns: [index] }] -> Buffer */
function writeXlsx(sheets) {
  const list = (Array.isArray(sheets) ? sheets : []).filter(s => s && Array.isArray(s.rows));
  if (!list.length) throw new Error("A workbook needs at least one sheet.");
  const { n, workbook, workbookRels } = workbookParts(list);
  const files = [
    { name: "[Content_Types].xml", body: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${list
      .map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
    { name: "_rels/.rels", body: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", body: workbook },
    { name: "xl/_rels/workbook.xml.rels", body: workbookRels },
    { name: "xl/styles.xml", body: STYLES }
  ];
  list.forEach((sheet, i) => {
    const part = worksheet(sheet);
    files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, body: part.xml });
    if (part.links.length) files.push({ name: `xl/worksheets/_rels/sheet${i + 1}.xml.rels`, body: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${part.links.map(link => `<Relationship Id="${link.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${xmlEscape(link.target)}" TargetMode="External"/>`).join("")}</Relationships>` });
  });
  void n;
  return zip(files);
}

module.exports = { readXlsx, readSheets, writeXlsx, entries, decode, excelColumn };
