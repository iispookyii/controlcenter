/* Shared by the tests of the "New Batch" step: the list the staff upload, the
   registration sheet as it really looks (a legend row under the header), and a
   tiny .xlsx writer. */

const zlib = require("node:zlib");

const intake = require("../api/_intake.js");

const REG_ID = "1Yzru0_T4mpLmhktmgN4D1sWKXUB6HJXdlygYGdtvMVk";
const HEADERS = intake.LIST_HEADERS;

/* ---------- the uploaded list ---------- */

const csvRow = (cells) => HEADERS.map(h => {
  const v = cells[h] === undefined ? "" : String(cells[h]);
  return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
}).join(",");
const csv = (rows) => [HEADERS.join(","), ...rows.map(csvRow)].join("\r\n");
const upload = (text, filename) => ({ filename: filename || "list.csv", base64: Buffer.from(text, "utf8").toString("base64") });

const LIST_CSV = csv([
  { "SOURCE EMAIL": "castro.mpe@gmail.com", CONSENT: "YES", PROGRAM: "NCB", BATCH: "153" },
  { "SOURCE EMAIL": "abo.khatrisse@gmail.com", "2X2": "https://drive.google.com/file/d/1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy/view", CONSENT: "Yes", PROGRAM: "CBLP", BATCH: "01" },
  { "SOURCE EMAIL": "nobody@gmail.com", "FIRST NAME": "No", "LAST NAME": "Body", CONSENT: "YES", PROGRAM: "NCB", BATCH: "153" }
]);

/* ---------- the registration sheet ---------- */

const REG_HEADERS = [
  "Timestamp", "Email Address", "Certification Programs", "Diploma / TOR / COG / School ID", "First Name", "Middle Name",
  "Last Name", "Title (shown on PUBMAT/poster)", "Course", "College/University", "School Address",
  "Year Graduated / College Year Level", "Contact Number", "Complete Shipping Address",
  "2X2 ID Picture (used on pubmat, poster, QR code, ID)",
  "Do you give your consent to post your name, course, school, eligibility and photo on our Facebook page if you pass?",
  "Facebook Link", "Amount Paid", "CHECK PAYMENT", "payment proof", "Remaining Balance", "CHECK BALANCE", "Payment Type",
  "Student Status", "certification + signature", "Payment Date", "Reference Number", "Time of Payment", "Column 26", "Column 1"
];
const regRow = (cells) => REG_HEADERS.map(h => (cells[h] === undefined ? "" : String(cells[h])));

const REG_ROWS = [
  REG_HEADERS,
  ["", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""],   // the legend
  regRow({ Timestamp: "8/1/2026 10:00:00", "Email Address": "castro.mpe@gmail.com", "Certification Programs": "NCB - NATIONAL CERTIFIED BOOKKEEPER",
    "First Name": "Mabelle Princess", "Middle Name": "N/A", "Last Name": "Castro", "Title (shown on PUBMAT/poster)": "None",
    Course: " B.S. IN ACCOUNTANCY", "College/University": "Divine Word College of San Jose", "School Address": "San Jose, Occidental Mindoro",
    "2X2 ID Picture (used on pubmat, poster, QR code, ID)": "https://drive.google.com/open?id=1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP",
    "Do you give your consent to post your name, course, school, eligibility and photo on our Facebook page if you pass?": "YES",
    "Student Status": "New Student", "Column 1": "TRUE" }),
  regRow({ Timestamp: "8/2/2026 11:30:00", "Email Address": "Abo.Khatrisse@gmail.com", "Certification Programs": "CBLP - CERTIFIED BOOKKEEPING AND LEADERSHIP PROGRAM",
    "First Name": "Khatrisse Joy", "Middle Name": "U.", "Last Name": "Abo", "Title (shown on PUBMAT/poster)": "National Certified Bookkeeper",
    Course: "BSBA", "College/University": "UP", "School Address": "Manila",
    "2X2 ID Picture (used on pubmat, poster, QR code, ID)": "https://drive.google.com/file/d/1Vgtf2PQmmaZg1dNQgGPixmK9LTEtzxrm/view?usp=sharing",
    "Do you give your consent to post your name, course, school, eligibility and photo on our Facebook page if you pass?": "Yes" }),
  regRow({ Timestamp: "8/3/2026 09:00:00", "Email Address": "old.entry@gmail.com", "First Name": "Old", "Last Name": "Entry" })
];

/* Two tabs: the form responses and a tab that is not a form. */
const registration = () => ({
  "Mga Tugon sa Form 1": JSON.parse(JSON.stringify(REG_ROWS)),
  "Notes": [["Notes"], ["no e-mail column on this tab"]]
});

/* ---------- a small .xlsx writer ---------- */

const CRC = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
})();

function zip(files, deflate) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, "utf8");
    const raw = Buffer.from(file.data);
    const data = deflate ? zlib.deflateRawSync(raw) : raw;
    const crc = CRC(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    parts.push(local, name, data);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(20, 4);
    dir.writeUInt16LE(20, 6);
    dir.writeUInt16LE(deflate ? 8 : 0, 10);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(data.length, 20);
    dir.writeUInt32LE(raw.length, 24);
    dir.writeUInt16LE(name.length, 28);
    dir.writeUInt32LE(offset, 42);
    central.push(dir, name);
    offset += local.length + name.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

const xml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const col = (n) => String.fromCharCode(65 + n);

/* rows: array of arrays; a cell is a string, a number or a boolean.
   options: { sheetName, deflate, inline } */
function xlsx(rows, options) {
  const opts = options || {};
  const strings = [];
  const index = new Map();
  const shared = (value) => {
    if (!index.has(value)) { index.set(value, strings.length); strings.push(value); }
    return index.get(value);
  };
  const body = rows.map((row, r) => {
    const cells = row.map((value, c) => {
      const ref = `${col(c)}${r + 1}`;
      if (typeof value === "number") return `<c r="${ref}"><v>${value}</v></c>`;
      if (typeof value === "boolean") return `<c r="${ref}" t="b"><v>${value ? 1 : 0}</v></c>`;
      if (value === "") return `<c r="${ref}"/>`;
      if (opts.inline) return `<c r="${ref}" t="inlineStr"><is><t>${xml(value)}</t></is></c>`;
      return `<c r="${ref}" t="s"><v>${shared(value)}</v></c>`;
    }).join("");
    return `<row r="${r + 1}">${cells}</row>`;
  }).join("");
  const sst = `<sst count="${strings.length}">${strings.map(s => `<si><t>${xml(s)}</t></si>`).join("")}</sst>`;
  return zip([
    { name: "[Content_Types].xml", data: "<Types/>" },
    { name: "xl/workbook.xml", data: `<workbook><sheets><sheet name="${xml(opts.sheetName || "Sheet1")}" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: '<Relationships><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>' },
    { name: "xl/sharedStrings.xml", data: sst },
    { name: "xl/worksheets/sheet1.xml", data: `<worksheet><sheetData>${body}</sheetData></worksheet>` }
  ], opts.deflate);
}

module.exports = {
  REG_ID,
  HEADERS,
  csv,
  csvRow,
  upload,
  LIST_CSV,
  REG_HEADERS,
  regRow,
  REG_ROWS,
  registration,
  zip,
  xlsx
};
