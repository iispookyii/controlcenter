/* The real tabs of the ACTI workbook and the real page template, as small
   fixtures. Used by tests/blogger-helpers.test.js and tests/blogger-route.test.js.
   Nothing here is secret: names and e-mails are the public passer pages. */

const TEMPLATE = `<!DOCTYPE html>
<html lang="en">
<head>
<style id="blogger-comments-css">
body { font-family: Arial, sans-serif; text-align: center; padding: 20px; background-color: #f9f9f9; }
.tabs { display: flex; justify-content: center; margin-bottom: 20px; }
.tab-button { background: #444; color: white; border: none; padding: 10px 20px; margin: 0 5px; cursor: pointer; font-size: 16px; border-radius: 5px; }
.tab-button.active { background: #d9534f; }
.tab-content { display: none; background: white; padding: 20px; border-radius: 10px; box-shadow: 0 0 10px rgba(0,0,0,0.1); max-width: 500px; margin: auto; text-align: left; }
.tab-content.active { display: block; }
.membership-table { width: 100%; max-width: 400px; margin: 10px auto; border-collapse: collapse; }
.membership-table td { padding: 3px 5px; vertical-align: middle; }
.membership-table td:first-child { font-weight: bold; text-align: right; padding-right: 10px; }
.membership-table td:last-child { text-align: left; }
#passwordContainer { display: none; margin-top: 10px; }
#passwordInput { padding: 10px; width: 100px; font-size: 14px; text-align: center; border: 1px solid #ccc; border-radius: 6px; margin-top: 10px; }
#submitButton { background-color: #28a745; color: white; border: none; padding: 6px 12px; font-size: 12px; border-radius: 5px; cursor: pointer; margin-top: 5px; }
#submitButton:hover { background-color: #218838; }
.validity-note { font-style: italic; font-weight: bold; margin-top: 10px; text-align: center; }
.certification-logo { display: block; width: 96px; height: 96px; margin: 10px auto; }
#comments, .comments, .comments-block, .comment-thread, #comment-holder, .comment-form, .comment-replybox-thread, .comment-footer, #comment-post-message, iframe[src*='comment'] { display: none !important; }
</style>
<style id="acti-page-display-overrides">.post-title, .post-title a, .entry-title, .entry-title a, .page-title { font-size: clamp(1.2rem, 3vw, 1.5rem) !important; line-height: 1.25 !important; }</style>
</head>
<body>
<div class="tabs">
  <button class="tab-button active" onclick="openTab('student', this)">Member Profile</button>
  <button class="tab-button" id="membershipBtn" onclick="showPasswordInput()">Membership Information</button>
</div>
<div class="tab-content active" id="student">
  <img class="student-image" src="https://lh3.googleusercontent.com/d/1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy=w400" alt="Student Image">
  <table class="membership-table">
    <tr><td>MEMBERSHIP STATUS:</td><td>In Good Standing</td></tr>
    <tr><td>SINCE:</td><td>December 15, 2026</td></tr>
    <tr><td>VALID UNTIL:</td><td>December 15, 2028</td></tr>
  </table>
</div>
<div class="tab-content" id="membership">
  <img id="certificationLogo" class="certification-logo" src="https://i.imgur.com/kcPdz7E.png" alt="Certification Logo" style="display: block;">
  <table class="membership-table">
    <tr><td>NAME:</td><td>LINY O. YSITA</td></tr>
    <tr><td>CERTIFICATION PROGRAM:</td><td id="certificationProgram">National Certified Bookkeeper</td></tr>
    <tr><td>MEMBERSHIP NUMBER:</td><td>pending</td></tr>
    <tr><td>DATE OF MEMBERSHIP:</td><td>December 15, 2026</td></tr>
    <tr><td>MEMBERSHIP STATUS:</td><td>In Good Standing</td></tr>
    <tr><td>FINAL GRADE:</td><td>Updating…(%)</td></tr>
  </table>
  <p class="validity-note"><strong>Valid for two (2) years from the date of membership or renewal.</strong></p>
</div>
<div id="passwordContainer">
  <p>Enter the password from your exam results email.</p>
  <input type="password" id="passwordInput" placeholder="Enter password">
  <button id="submitButton" onclick="checkPassword()">Submit</button>
</div>
<script>
let passwordEntered = false;
let attempts = 0;
function showPasswordInput() {
  if (!passwordEntered) {
    document.getElementById("passwordContainer").style.display = "block";
  } else {
    openTab('membership', document.getElementById("membershipBtn"));
  }
}
function checkPassword() {
  let passwordInput = document.getElementById("passwordInput");
  let membershipBtn = document.getElementById("membershipBtn");
  let passwordContainer = document.getElementById("passwordContainer");
  const correctPassword = '123123';
  if (passwordInput.value === correctPassword) {
    alert("Access Granted! Showing Membership Information.");
    passwordContainer.style.display = "none";
    passwordInput.value = "";
    passwordEntered = true;
    openTab('membership', membershipBtn);
    attempts = 0;
  } else {
    attempts++;
    alert("Incorrect password. You have " + (3 - attempts) + " attempts left.");
    if (attempts >= 3) {
      alert("Too many failed attempts. Please try again later.");
      membershipBtn.disabled = true;
      setTimeout(() => { membershipBtn.disabled = false; attempts = 0; }, 86400000);
    }
    passwordInput.value = "";
  }
}
function openTab(tabId, button) {
  document.querySelectorAll(".tab-content").forEach(tab => tab.classList.remove("active"));
  document.getElementById(tabId).classList.add("active");
  document.querySelectorAll(".tab-button").forEach(btn => btn.classList.remove("active"));
  button.classList.add("active");
}
</script>
</body>
</html>`;

/* BLOG UPDATES: 12 columns (A..L) */
const UPDATES = [
  ["EMAIL", "PROGRAM", "FULL NAME", "LAST NAME", "IMGUR LINK", "MEMBERSHIP NO", "FINAL GRADE", "PASSWORD", "PAGE ID", "PAGE STATUS", "STATUS", "UPDATED AT"],
  ["khatrisseabo19@gmail.com", "CBLP", "KHATRISSE JOY U. ABO", "ABO", "https://lh3.googleusercontent.com/d/1Vgtf2PQmmaZg1dNQgGPixmK9LTEtzxrm=w400", "", "", "", "3876164650486634502", "Published", "NO CHANGE", ""],
  ["hannyaguila07@gmail.com", "CBLP", "HANNY JOY R. AGUILA", "AGUILA", "https://drive.google.com/open?id=1MZIc2omsv1YtG6635u2zYrtl0NCHzOqe", "NCB-001234", 0.85, "", "1635083176937059449", "Published", "", ""],
  ["husayn.btabarmm@gmail.com", "CBLP", "BAI JASMERAH V. ALI", "ALI", "https://i.imgur.com/old-photo.png", "NCB-009876", "90%", "Ali876", "8147294305584073810", "Published", "UPDATED", "Dec 7, 2026 9:00 AM"],
  ["angiemaeromanda@gmail.com", "CBLP", "ANGIE MAE P. ROMANDA", "", "", "", "", "", "4549311046499254194", "Published", "NO CHANGE", ""],
  ["no-page@example.com", "CIAS", "NO PAGE YET", "YET", "", "", "", "", "", "", "", ""],
  [],
  ["francia81.abiera@gmail.com", "CIAS", "FRANCIA P. ABIERA", "ABIERA", "https://lh3.googleusercontent.com/d/12SE3MTp1QEK6PyjxRsyXF-tSutf8muVl=w400", "", "", "", "3369206660850685537", "Published", "ERROR: Page not found", ""]
];

/* BLOG DATES: 8 columns (A..H). Dates are serial numbers, the way the Sheets
   API returns them. 2026-10-31 = 46326, 2028-10-31 = 47057. */
const DATES = [
  ["PROGRAM", "BATCH", "SINCE (DATE OF MEMBERSHIP)", "VALID UNTIL", "NOTE", "UPDATED BY", "UPDATED AT", "PAGES UPDATED"],
  ["CBLP", "BATCH 09", 46326, 47057, "", "actiinc2021@gmail.com", "Oct 21, 2026 9:53 AM", "0"],
  ["CBLP", "CBLP BATCH 09", 46326, 47057, "", "actiinc2021@gmail.com", "Nov 8, 2026 8:58 AM", "0"],
  ["CFMA", "CFMA BATCH 66", 46356, 47087, "", "actiinc2021@gmail.com", "Dec 6, 2026 10:56 AM", "0"],
  ["NCB", "NCB BATCH 151", 46341, 47072, "", "actiinc2021@gmail.com", "Nov 2, 2026 2:59 PM", "0"],
  ["NCB", "NCB BATCH", 46371, 47102, "", "actiinc2021@gmail.com", "Dec 6, 2026 10:56 AM", "0"],
  ["CBLP", "CBLP BATCH", 46371, 47102, "", "actiinc2021@gmail.com", "Nov 23, 2026 8:53 AM", "0"]
];

/* FOR BLOGGER: 8 columns (A..H) */
const PAGES = [
  ["TITLE NAME", "FULL NAME", "PAGE STATUS", "PAGE ID", "LIVE URL", "EMAIL", "PROGRAM", "RESULT"],
  ["KHATRISSE JOY U. ABO, CBLP", "KHATRISSE JOY U. ABO", "Published", "3876164650486634502", "https://www.acti-passers.com/p/khatrisse-joy-u-abo-cblp.html", "khatrisseabo19@gmail.com", "CBLP", ""],
  ["HANNY JOY R. AGUILA, CBLP", "HANNY JOY R. AGUILA", "Published", "1635083176937059449", "https://www.acti-passers.com/p/hanny-joy-r-aguila-cblp.html", "hannyaguila07@gmail.com", "CBLP", ""],
  ["BAI JASMERAH V. ALI, CBLP", "BAI JASMERAH V. ALI", "Published", "8147294305584073810", "https://www.acti-passers.com/p/bai-jasmerah-v-ali-cblp.html", "husayn.btabarmm@gmail.com", "CBLP", ""],
  ["ANGIE MAE P. ROMANDA, CBLP", "ANGIE MAE P. ROMANDA", "Published", "4549311046499254194", "https://www.acti-passers.com/p/angie-mae-p-romanda-cblp.html", "angiemaeromanda@gmail.com", "CBLP", ""],
  ["FRANCIA P. ABIERA, CIAS", "FRANCIA P. ABIERA", "Published", "3369206660850685537", "https://www.acti-passers.com/p/francia-p-abiera-cias.html", "francia81.abiera@gmail.com", "CIAS", ""],
  ["ADRIAN R. GARCIA, CFMA", "ADRIAN R. GARCIA", "Published", "1111111111111111111", "https://www.acti-passers.com/p/adrian-r-garcia-cfma.html", "adrian.garcia@gmail.com", "CFMA", ""],
  ["ROSE MAY G. DONAN, NCB", "ROSE MAY G. DONAN", "Published", "2222222222222222222", "https://www.acti-passers.com/p/rose-may-g-donan-ncb.html", "donanrosemay@gmail.com", "NCB", ""],
  ["OLD STUDENT, NCB", "OLD STUDENT", "Published", "3333333333333333333", "https://www.acti-passers.com/p/old-student-ncb.html", "old.student@gmail.com", "NCB", ""]
];

/* PROGRAM: 7 columns (A..G) */
const STUDENTS = [
  ["FIRST NAME", "LAST NAME", "EMAIL ADDRESS", "GROUPS", "CERT NUMBER", "MANUAL 2X2", "MANUAL SIGNATURE"],
  ["KHATRISSE JOY U.", "ABO", "khatrisseabo19@gmail.com", "CBLP BATCH", "", "", ""],
  ["HANNY JOY R.", "AGUILA", "hannyaguila07@gmail.com", "CBLP BATCH", "", "", ""],
  ["BAI JASMERAH V.", "ALI", "husayn.btabarmm@gmail.com", "CBLP BATCH 09", "", "", ""],
  ["ADRIAN R.", "GARCIA", "adrian.garcia@gmail.com", "CFMA BATCH", "", "", ""],
  ["ROSE MAY", "DONAN", "donanrosemay@gmail.com", "NCB BATCH", "", "", ""]
];

const SETTINGS = [
  ["KEY", "VALUE"],
  ["BLOG_URL", "https://www.acti-passers.com"],
  ["QR_FOLDER_ID", "135kJ6uzuOXWnLm6hi2FHzJAFOoVI6CT5"],
  ["QR_SIZE", "600"],
  ["MEMBERSHIP_START", "October 15, 2026"],
  ["MEMBERSHIP_END", "October 15, 2028"],
  ["MEMBERSHIP_PASSWORD", "123123"],
  ["COMMENTS_MODE", "hidden"],
  ["AUTO_SYNC", "ON"],
  ["LAST_SYNC", "Dec 8, 2026 1:45 PM"]
];

const LOG = [
  ["TIMESTAMP", "USER", "ACTION", "DETAILS"],
  ["12/7/2026 21:45:11", "actiinc2021@gmail.com", "SYNC", "Form 1 → SOURCE: 2422 rows"]
];

const SHEET_ID = "1lMWQWq1TUuvTmde0LSH9CYRScnOMbiJ7UFnNIA3pPsw";
const BLOG_ID = "7849997954804289339";

/* A page of the blog, the way the Blogger API returns it */
function page(id, title, content) {
  return {
    kind: "blogger#page",
    id: String(id),
    title,
    content: content === undefined ? TEMPLATE : content,
    status: "LIVE",
    url: `https://www.acti-passers.com/p/${String(title).toLowerCase().replace(/[^a-z0-9]+/g, "-")}.html`,
    etag: '"etag"',
    author: { displayName: "ACTI" },
    blog: { id: BLOG_ID },
    published: "2026-10-01T00:00:00.000+08:00",
    updated: "2026-12-08T13:44:05.160+08:00",
    selfLink: "https://www.googleapis.com/blogger/v3/blogs/x/pages/y",
    replies: { totalItems: "0" }
  };
}

module.exports = { TEMPLATE, UPDATES, DATES, PAGES, STUDENTS, SETTINGS, LOG, SHEET_ID, BLOG_ID, page };
