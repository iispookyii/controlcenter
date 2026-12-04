/* The real headers of the "Form Responses 2" tab (columns A to AR) of the
   Student Concerns sheet, shared by the concerns tests.

   The form asks for one concern per ticket. Its description question and its
   "select all concerns that apply" question are repeated in several sections,
   so each copy is its own column; the remaining questions differ per section.
   Run with:  node --test tests/*.test.js */

const SELECT = "Please select all concerns that apply, or specify your issue under \"Other\":  ";
const EXPLAIN = "Please explain your concern clearly and concisely, including any relevant details to help us assist you faster.";
const CONTACT = "Please indicate full name, gmail, contact number, and address for faster transaction";
const RENEWAL = "This par is specifically for alumni/former passers whose 2-year validity period is expiring or has already expired.  Please select all concerns that apply, or specify your issue under \"Other\": ";
const INVOICE = "For Request of Invoice, pplease provide the ff. details:\n\nRegistered Name (Individual or Company Name)\nLine of Business\nTax Identification Number (TIN)\nRegistered Business Address\nProgram Enrolled\nAmount Paid (please attach proof of payment to the next section)";

const HEADERS = [
  "Timestamp", "Email Address", "Full Name", "Phone number", "Program", "Concern Category", "Batch Number",
  EXPLAIN, "Upload  photo/video here",
  SELECT, " " + SELECT, SELECT, SELECT,
  "Please Indicate your LMS username/Full Name/Email", "Please Indicate What Quiz number/Module/Video",
  SELECT, SELECT, SELECT, CONTACT, SELECT, CONTACT, RENEWAL, CONTACT, SELECT,
  "Please Provide Facebook Link, Number, And Address for faster transaction",
  EXPLAIN, INVOICE, "Please Choose One", "For Refund, please provide the ff.\n\n", "Level of Urgency", "Enrollment Status ",
  "Ticket ID", "Status", "Processing Time", "Target Date", "Message to Student", "Status Updated", "Last Email Sent",
  "Last Notified Status", "Resolved By", "Resolved At", "Complexity", "Additional Proof", "Proof Received"
];

/* "A" -> 0, "Z" -> 25, "AA" -> 26 */
function columnIndex(letters) {
  return [...letters].reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
}

function columnLetter(index) {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rest = (n - 1) % 26;
    out = String.fromCharCode(65 + rest) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/* A row of answers from its columns: row({ A: "2026-12-04 14:48:25", M: "Cannot access quiz" }) */
function row(cells) {
  const values = new Array(HEADERS.length).fill("");
  Object.keys(cells).forEach(letter => { values[columnIndex(letter)] = cells[letter]; });
  return values;
}

module.exports = { HEADERS, SELECT, EXPLAIN, CONTACT, RENEWAL, INVOICE, columnIndex, columnLetter, row };
