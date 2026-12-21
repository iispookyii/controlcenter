/* Which institute awards the designation of each program, and the seal that goes
   with it.

   The list is the one the result e-mails already use (api/_email.js →
   DEFAULT_PROGRAMS / DEFAULT_INSTITUTES), so the membership page, the record
   sheet and the e-mail can never name two different institutes for one program.
   The seals are the office's own files, one per institute, in
   assets/institutes/<key>.png. */

const email = require("./_email.js");

/* What the membership costs, stated by the office: it covers the certificate,
   the ID and the courier. Nothing here collects or checks a payment. */
const FEE = 350;

const SEALS = {
  NCBI: "assets/institutes/ncbi.png",
  IAT: "assets/institutes/iat.png",
  ACIAS: "assets/institutes/acias.png",
  CAIP: "assets/institutes/caip.png",
  IBPTP: "assets/institutes/ibptp.png"
};

function keyOf(value) {
  return String(value == null ? "" : value).trim().toUpperCase();
}

/* One entry per institute the programs point at. */
function institutes() {
  const byKey = {};
  for (const row of email.DEFAULT_INSTITUTES || []) {
    const key = keyOf(row.institute);
    if (!key) continue;
    byKey[key] = {
      key,
      name: String(row.instituteName || key).trim(),
      seal: SEALS[key] || "",
      /* The institute's own account, from the same EMAIL INSTITUTES row the
         result letters read. The member pays the institute that awards the
         designation, never a generic ACTI account. */
      bank: {
        bankName: String(row.bankName || "").trim(),
        accountName: String(row.accountName || "").trim(),
        accountNumber: String(row.accountNumber || "").trim()
      },
      fee: FEE
    };
  }
  /* A program may name an institute the institute table does not hold: it still
     gets its key, and the page then shows the key as a word instead of a seal. */
  for (const row of email.DEFAULT_PROGRAMS || []) {
    const key = keyOf(row.institute);
    if (key && !byKey[key]) {
      byKey[key] = { key, name: key, seal: SEALS[key] || "", bank: { bankName: "", accountName: "", accountNumber: "" }, fee: FEE };
    }
  }
  return byKey;
}

/* program (NCB, CJB, CTP, CBLP, …) → its awarding institute, or null when the
   program is not one this office awards. */
function forProgram(program) {
  const wanted = keyOf(program);
  if (!wanted) return null;
  for (const row of email.DEFAULT_PROGRAMS || []) {
    if (keyOf(row.program) !== wanted) continue;
    const key = keyOf(row.institute);
    if (!key) return null;
    const table = institutes();
    const institute = table[key] || { key, name: key, seal: SEALS[key] || "" };
    return {
      program: keyOf(row.program),
      programName: String(row.programName || row.program || "").trim(),
      designation: String(row.designation || "").trim(),
      membershipEmail: String(row.membershipEmail || "").trim(),
      institute: institute.key,
      instituteName: institute.name,
      seal: institute.seal,
      bank: institute.bank,
      fee: institute.fee
    };
  }
  return null;
}

/* The whole table, for a page that has to draw a seal before it has a record. */
function list() {
  const table = institutes();
  return Object.keys(table).sort().map(key => table[key]);
}

module.exports = { forProgram, list, institutes };
