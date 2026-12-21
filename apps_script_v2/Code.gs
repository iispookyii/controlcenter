// ============================================================================
// GENERATED FILE — do not hand-edit line numbers; source modules live in `apps_script_v2/src/`.
// Rebuild: `python3 apps_script_v2/build.py` (or download the built `Code.gs` directly).
// Architecture chosen by user:
//   • CONTROL CENTER WEBSITE (`#/blogger-v2` menu `Blogger Auto V2`) = FRONT-END ONLY (buttons, previews, modals).
//   • THIS APPS SCRIPT (`Code.gs` sa `ACTI BLOGGER V2` Google Sheet) = ENGINE (Sheets V2, Blogger v3, Drive QR/.xlsx, MailApp, QR PNG).
// Connected via Web App `doPost` + `BV2_API_SECRET` (Vercel env `BLOGGER_V2_GAS_URL` & `BLOGGER_V2_GAS_TOKEN`).
// ============================================================================

// ===================== FILE: 00_config.js =====================
/* ==========================================================================
 * ACTI BLOGGER AUTO V2 — GOOGLE APPS SCRIPT ENGINE (GS Engine para sa Control Center)
 *
 *  Paano kumonekta (sinabi mo: GS code ang engine, Control Center ang FRONT-END lang):
 *   1. Ang file na ito ay isasalpak sa Google Sheet na **ACTI BLOGGER V2**
 *      (`1xaW06oAS7CbrbIGk-Bkg6EWedyHK3m0l4GSwOUURWVY`) sa `Extensions → Apps Script`
 *      (`Code.gs`). Naka-paste din ang kasamang `appsscript.json`.
 *   2. I-Deploy bilang **Web app** (`Execute as: Me` — dapat Google account na Blog Admin sa
 *      `acti-passers.com` at may Editor sa Drive `QR UPLOADING` folder; at
 *      `Who has access: Anyone` para makapasok ang server ng Control Center nang walang
 *      Google login page — protektado ito ng `BV2_API_SECRET` secret token!).
 *   3. Sa Vercel (Control Center website) ilalagay mo ang 2 env variables:
 *        `BLOGGER_V2_GAS_URL`   = URL ng Apps Script Web App (nagtatapos sa `/exec`)
 *        `BLOGGER_V2_GAS_TOKEN` = ang secret na nasa Script Property na `BV2_API_SECRET`
 *   4. Lahat ng botones sa bagong sidebar tab ng Control Center na **`Blogger Auto V2`**
 *      ay tumatawag sa engine na ito via `/api/blogger-v2`. Si Control Center ang
 *      nagpapakita ng mga Preview tables, checkboxes, buttons, progress bar, at modal —
 *      ITO ang Apps Script ang nagsasagawa ng Blogger / Drive / QR / Sheets / Mail logic.
 *
 *  SAFETY RULES SA ENGINE NA ITO:
 *   - EXTERNAL SPREADSHEETS AY STRICTLY READ-ONLY (`SpreadsheetApp.openById(id)` + `getRange(...).getValues()`
 *     o `getDisplayValues()` lamang — HINDI SUMUSULAT SA KANILA KAHIT ISANG CELL!):
 *       • `1Yzru0` = ACTI REGISTRATION (`SOURCE` tab — 30 cols A–AD — registration details!)
 *       • `18Rk` (o `1jEI`) = `PROGRAM` (`GROUPS` batches) + `FOR BLOGGER` (`PAGE ID` hints) — read-only!
 *       • `16ZF` = `NEW BLOGGER UPDATE` (`Sheet1` — grado, cert, photo link, password) — read-only!
 *     Walang `IMPORTRANGE`. Walang pagsulat sa `1lMW` o sa 41-col tab nito.
 *   - ANG SINUSULATAN LANG NG SCRIPT AY ANG SARILING V2 WORKBOOK (`1xaW06...` — `assertOwnTab` guard bago mag-write!)
 *     at mga specific na ginawa nitong mga outputs sa Drive (QR PNGs sa `QR_FOLDER_ID` (`QR UPLOADING`), HTML backups
 *     sa `ACTI V2 Page Backups`, at `.xlsx` lists sa `ACTI V2 ID & Cert Lists`), Blogger API calls kapag pinili mo ang
 *     Apply actions, at result emails kapag pinili mo ang Send.
 *   - PHONE/DATES RULE: Ang `SINCE`/`DATE OF MEMBERSHIP`/`VALID UNTIL` sa existing pages ay HINDI ginagalaw ng Phase 4.
 *     Sa hiwalay na menu lang (`Additional — Dates Update`). `publish=false` default kaya hindi pinapublish ang drafts.
 *   - Sa Blogger updates, ang `url` field ay HINDI isinasama sa PUT body (`{title, content}` lang) at hinihingi ang
 *     `getPage` verification pagkatapos para ma-verify na hindi nagbago ang URL slug!
 *   - Sa bawat HTTP chunk na tinawag ng Control Center, may ~26 second work budget ang mga maramihang Apply runs
 *     (`WORK_BUDGET_MS`) — bumabalik ito ng `done: false` at `nextCursor` kaya awtomatikong tinutuloy ng browser
 *     ng Control Center ang sunod-sunod na chunks kasama ang progress bar!
 * ========================================================================== */

var CFG = {
  V2_SS_ID: "1xaW06oAS7CbrbIGk-Bkg6EWedyHK3m0l4GSwOUURWVY", // ang "ACTI BLOGGER V2" workbook — sariling data ng V2
  TZ: "Asia/Manila",
  BLOG_ID_DEFAULT: "7849997954804289339",
  BLOG_URL_DEFAULT: "https://www.acti-passers.com",
  INTAKE_SOURCE_DEFAULT: "1Yzru0_T4mpLmhktmgN4D1sWKXUB6HJXdlygYGdtvMVk", // ACTI ONLINE REGISTRATION V2 — SOURCE
  MASTER_SOURCE_DEFAULT: "18RkOjQvqMqAcZPD-YRymzCr8DNXgtOkoZqacVIWZ5C0", // 18Rk — PROGRAM (GROUPS) at FOR BLOGGER hints
  UPDATES_SOURCE_DEFAULT: "16ZFhm3XXFxmmr8VX6P71CfHkBEYRGGtV81yRQ1EvCS8", // 16ZF — NEW BLOGGER UPDATE (Sheet1)
  QR_FOLDER_DEFAULT: "135kJ6uzuOXWnLm6hi2FHzJAFOoVI6CT5", // Drive folder `QR UPLOADING`
  BLOGGER_API: "https://www.googleapis.com/blogger/v3",
  DRIVE_API: "https://www.googleapis.com/drive/v3",
  DRIVE_UPLOAD: "https://www.googleapis.com/upload/drive/v3",
  XLSX_MIME: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  CC_ACCOUNT: "management@actinst.com", // binibigyan ng private Reader permission sa .xlsx files para ma-download ng CC server!
  WORK_BUDGET_MS: 25 * 1000, // ~25s max work bawat `doPost` call para laging safe sa 60s timeout ng Vercel!
  EMAIL_RE: /^[^\s@]+@[^\s@]+\.[^\s@]+$/
};

var TABS_SPEC = [{"name": "START HERE", "headers": ["SECTION", "TAB / MENU ITEM", "WHAT TO DO HERE", "IMPORTANT / SAFETY"]}, {"name": "SETTINGS", "headers": ["KEY", "VALUE", "NOTE"]}, {"name": "SOURCE", "headers": ["Timestamp", "Email Address", "Certification Programs", "Diploma / TOR / COG/School ID", "First Name", "Middle Name", "Last Name", "Title (e.g., Certified Public Accountant, Licensed Professional Teacher, Civil Service Professional Passer, National Certified Bookkeeper, or None)\nNote: This will appear on your PUBMAT/poster. Please do not use abbreviations.", "Course (Ex. B.S. IN ACCOUNTANCY, BSBA - FINANCIAL MANAGEMENT and others)", "College/University", "School Address", "Year Graduated / College Year Level", "Contact Number", "Complete Shipping Address (include house/street number, city, province, and ZIP code for certificate delivery): \n\nPlease provide your exact and current residential address where you physically reside. Double-check all details before submitting to ensure successful delivery and avoid shipping delays.", "2X2 ID Picture   Note: This photo will appear on your pubmat, poster, QR code, and ID. Please upload your best-quality photo, as it may not be possible to update it after submission.", "Do you give your consent for us to post your name, course, school, eligibility, and photo on our Facebook page if you pass the exam?  ", "Facebook Link", "Amount Paid", "CHECK PAYMENT", "You may submit any of the following:\n  *The email confirmation you received from your bank or e-wallet showing successful payment;\n  *The text message confirmation from your bank or e-wallet confirming the transaction; or\n  *A screenshot or copy of your transaction history from your bank app or e-wallet showing the payment details.", "Enter your Remaining Balance.\n(Type \"N/A\" if fully paid) Note: Please ensure outstanding balance is settled prior to the scheduled Final Examination.", "CHECK BALANCE", "Payment Type", "Student Status\n\nFormer ACTI Passer – You may avail of a ₱1,000 discount* (except for QB & XERO first-time enrollments). Please message our page for verification.  ", "I hereby solemnly certify, declare, and affirm, under penalty of law, administrative, civil, or institutional disciplinary action, that all information, documents, and data provided or uploaded herein are true, accurate, and correct to the best of my knowledge, and that the uploaded signature is my true, correct, and authentic signature, perfectly matching the specimen signature on my valid, government-issued identification.\n\nI fully understand, acknowledge, and accept that any falsification, misrepresentation, or material omission of any information or signature provided herein shall constitute ground for immediate administrative action, disqualification, or disciplinary sanctions by the Institution, without prejudice to any criminal or civil liabilities under applicable laws.\n\nFurthermore, the said uploaded signature will be utilized for the generation of  official membership ID upon passing the program. ", "Payment Date", "Reference Number", "Time of Payment ", "Column 26", "Column 1"]}, {"name": "PROGRAM", "headers": ["FIRST NAME", "LAST NAME", "EMAIL ADDRESS", "GROUPS", "CERT NUMBER", "MANUAL 2X2", "MANUAL SIGNATURE"]}, {"name": "SCHEDULE", "headers": ["PROGRAM CODE", "PROGRAM", "BATCH", "REGISTRATION UNTIL", "REVIEW PERIOD", "EXAM DATE", "EXTENDED DATE", "NOTE", "EXTENDED BY"]}, {"name": "FOR POSTER", "headers": ["SOURCE EMAIL", "FIRST NAME", "MIDDLE NAME", "LAST NAME", "FULL NAME", "ELIGIBILITY", "COURSE", "SCHOOL", "ADDRESS", "2X2", "CONSENT", "REMARKS", "PROGRAM", "BATCH", "EXAM DATE", "WEEK", "RESULT"]}, {"name": "FOR POSTER (THIS WEEK)", "headers": ["SOURCE EMAIL", "FIRST NAME", "MIDDLE NAME", "LAST NAME", "FULL NAME", "ELIGIBILITY", "COURSE", "SCHOOL", "ADDRESS", "2X2", "CONSENT", "REMARKS", "PROGRAM", "BATCH", "EXAM DATE", "WEEK"]}, {"name": "STUDENTS", "headers": ["EMAIL", "FIRST NAME", "MIDDLE NAME", "LAST NAME", "FULL NAME", "PROGRAM", "BATCH", "EXAM DATE", "ELIGIBILITY", "COURSE", "SCHOOL", "ADDRESS", "2X2", "SIGNATURE", "CONSENT", "REMARKS", "TITLE NAME", "PAGE ID", "PAGE STATUS", "LIVE URL", "QR LINK", "QR FILE ID", "QR STATUS", "QR PAGE URL", "RESULT", "GRADE", "CERT NO.", "RESULT AT", "NAME DIFFERENCE", "EMAIL STATUS", "EMAIL AT", "POSTER LINK", "LAST UPDATED"]}, {"name": "FOR BLOGGER", "headers": ["TITLE NAME", "FULL NAME", "PAGE STATUS", "PAGE ID", "LIVE URL", "EMAIL", "PROGRAM", "RESULT"]}, {"name": "UPDATES IMPORT", "headers": ["NAME", "NAME + TITLE", "DRIVE LINK", "CERT. NO.", "GRADE", "PASSWORDD", "PAGE ID", "remarks", "PROGRAM"]}, {"name": "BLOG UPDATES", "headers": ["EMAIL", "PROGRAM", "FULL NAME", "LAST NAME", "IMGUR LINK", "MEMBERSHIP NO", "FINAL GRADE", "PASSWORD", "PAGE ID", "PAGE STATUS", "STATUS", "UPDATED AT"]}, {"name": "RESULTS", "headers": ["EMAIL", "FIRST NAME", "MIDDLE NAME", "LAST NAME", "FULL NAME", "GRADE", "RESULT", "EXAM DATE", "PROGRAM", "BATCH", "CERT. NO.", "POSTER LINK"]}, {"name": "RESULT LINKS", "headers": ["PROGRAM", "BATCH", "LINK", "SAVED AT", "SAVED BY", "STUDENTS", "PASSED", "FAILED"]}, {"name": "BLOG DATES", "headers": ["PROGRAM", "BATCH", "SINCE (DATE OF MEMBERSHIP)", "VALID UNTIL", "NOTE", "UPDATED BY", "UPDATED AT", "PAGES UPDATED"]}, {"name": "EMAIL TEMPLATE", "headers": ["RESULT", "SUBJECT", "BODY"]}, {"name": "EMAIL PROGRAMS", "headers": ["PROGRAM", "PROGRAM NAME", "EXAM NAME", "DESIGNATION", "INSTITUTE", "FORMS LINK", "MEMBERSHIP EMAIL", "APPLICATION SUBJECT", "FB GROUP LINK"]}, {"name": "EMAIL INSTITUTES", "headers": ["INSTITUTE", "INSTITUTE NAME", "BANK NAME", "ACCOUNT NAME", "ACCOUNT NUMBER"]}, {"name": "EMAIL LOG", "headers": ["TIMESTAMP", "EMAIL", "PROGRAM", "RESULT", "SUBJECT", "STATUS", "DETAIL"]}, {"name": "SCHOOLS", "headers": ["SCHOOL", "ADDRESS"]}, {"name": "COURSES", "headers": ["COURSE"]}, {"name": "maps", "headers": ["KIND", "RAW VALUE", "SUGGESTED OFFICIAL", "SCORE", "STATUS", "APPROVED VALUE"]}, {"name": "FOR ID LIST", "headers": ["FIRST NAME", "MIDDLE NAME", "LAST NAME", "CERT. NO.", "PROGRAM", "BATCH", "EXAM DATE", "2X2 LINK", "SIGNATURE", "QR LINK", "FULL NAME", "STATUS"]}, {"name": "RUN LOG", "headers": ["TIMESTAMP", "USER", "ACTION", "DETAILS"]}];
var SEED_SCHOOLS = [["ADAMSON UNIVERSITY", "Manila, Metro Manila"], ["ADVENTIST INTERNATIONAL INSTITUTE OF ADVANCED STUDIES", "Silang, Cavite"], ["ADVENTIST UNIVERSITY OF THE PHILIPPINES", "Silang, Cavite"], ["AKLAN STATE UNIVERSITY", "Banga, Aklan"], ["ALDERSGATE COLLEGE", "Solano, Nueva Vizcaya"], ["AMA COMPUTER COLLEGE, SANTIAGO", "Santiago City, Isabela"], ["AMA COMPUTER COLLEGE, TUGUEGARAO", "Tuguegarao City, Cagayan"], ["AMA COMPUTER UNIVERSITY", "Quezon City, Metro Manila"], ["AMSTERDAM UNIVERSITY", "Manila, Metro Manila"], ["ANGELES UNIVERSITY FOUNDATION", "Angeles City, Pampanga"], ["ARELLANO UNIVERSITY", "Manila, Metro Manila"], ["ATENEO DE MANILA UNIVERSITY", "Quezon City, Metro Manila"], ["ATENEO DE NAGA UNIVERSITY", "Naga City, Camarines Sur"], ["ATENEO DE ZAMBOANGA UNIVERSITY", "Zamboanga City, Zamboanga del Sur"], ["AURORA STATE COLLEGE OF TECHNOLOGY", "Baler, Aurora"], ["BALIUAG UNIVERSITY", "Baliuag, Bulacan"], ["BATAAN PENINSULA STATE UNIVERSITY", "Balanga, Bataan"], ["BATANGAS STATE UNIVERSITY", "Batangas City, Batangas"], ["BICOL UNIVERSITY", "Legazpi City, Albay"], ["BUKIDNON STATE UNIVERSITY", "Malaybalay, Bukidnon"], ["BULACAN AGRICULTURAL STATE COLLEGE", "San Ildefonso, Bulacan"], ["BULACAN STATE UNIVERSITY", "Malolos, Bulacan"], ["CAGAYAN STATE UNIVERSITY", "Tuguegarao City, Cagayan"], ["CAMARINES SUR POLYTECHNIC COLLEGES", "Nabua, Camarines Sur"], ["CAPIZ STATE UNIVERSITY", "Roxas City, Capiz"], ["CATANDUANES STATE UNIVERSITY", "Virac, Catanduanes"], ["CAVITE STATE UNIVERSITY", "Indang, Cavite"], ["CENTRAL BICOL STATE UNIVERSITY OF AGRICULTURE", "Pili, Camarines Sur"], ["CENTRAL LUZON STATE UNIVERSITY", "Science City of Munoz, Nueva Ecija"], ["CENTRAL MINDANAO UNIVERSITY", "Maramag, Bukidnon"], ["CENTRAL PHILIPPINE UNIVERSITY", "Iloilo City, Iloilo"], ["COLEGIO DE SAN JUAN DE LETRAN", "Manila, Metro Manila"], ["COLEGIO DE SAN JUAN DE LETRAN-CALAMBA", "Calamba, Laguna"], ["COLUMBAN COLLEGE", "Olongapo, Zambales"], ["DE LA SALLE UNIVERSITY", "Manila, Metro Manila"], ["DE LA SALLE UNIVERSITY - DASMARIÑAS", "Dasmariñas, Cavite"], ["DIVINE WORD COLLEGE OF LAOAG", "Laoag, Ilocos Norte"], ["DIVINE WORD COLLEGE OF VIGAN", "Vigan, Ilocos Sur"], ["DON MARIANO MARCOS MEMORIAL STATE UNIVERSITY", "Bacnotan, La Union"], ["DR. YANGA'S COLLEGES INC.", "Bocaue, Bulacan"], ["EULOGIO AMANG RODRIGUEZ INSTITUTE OF SCIENCE AND TECHNOLOGY", "Manila, Metro Manila"], ["FAR EASTERN UNIVERSITY", "Manila, Metro Manila"], ["FAR EASTERN UNIVERSITY - NICANOR REYES MEDICAL FOUNDATION", "Quezon City, Metro Manila"], ["FILAMER CHRISTIAN UNIVERSITY", "Roxas City, Capiz"], ["GORDON COLLEGE", "Olongapo, Zambales"], ["GREGORIO ARANETA UNIVERSITY FOUNDATION", "Malabon, Metro Manila"], ["GUIMARAS STATE COLLEGE", "Buenavista, Guimaras"], ["HOLY ANGEL UNIVERSITY", "Angeles City, Pampanga"], ["HOLY NAME UNIVERSITY", "Tagbilaran, Bohol"], ["ILOILO SCIENCE AND TECHNOLOGY UNIVERSITY", "Iloilo City, Iloilo"], ["INFANT JESUS MONTESSORI SCHOOL-COLLEGE DEPARTMENT", "Santiago City, Isabela"], ["INTERNATIONAL SCHOOL OF ASIA AND THE PACIFIC", "Penablanca, Cagayan"], ["ISABELA STATE UNIVERSITY", "Echague, Isabela"], ["JOSE RIZAL UNIVERSITY", "Mandaluyong, Metro Manila"], ["KALINGA-APAYAO STATE COLLEGE", "Tabuk, Kalinga"], ["LA CONSOLACION COLLEGE", "Manila, Metro Manila"], ["LA CONSOLACION COLLEGE - BACOLOD", "Bacolod, Negros Occidental"], ["LA SALLE UNIVERSITY", "Ozamiz, Misamis Occidental"], ["LAGUNA STATE POLYTECHNIC UNIVERSITY", "Santa Cruz, Laguna"], ["LEYTE NORMAL UNIVERSITY", "Tacloban, Leyte"], ["LIPA CITY COLLEGES", "Lipa, Batangas"], ["LYCEUM OF THE PHILIPPINES UNIVERSITY", "Manila, Metro Manila"], ["LYCEUM-NORTHWESTERN UNIVERSITY", "Dagupan, Pangasinan"], ["MARIANO MARCOS STATE UNIVERSITY", "Batac, Ilocos Norte"], ["MARINDUQUE STATE COLLEGE", "Boac, Marinduque"], ["MATER DEI COLLEGE", "Tubigon, Bohol"], ["METROPOLITAN MEDICAL CENTER COLLEGE OF ARTS AND SCIENCES", "Manila, Metro Manila"], ["MINDANAO STATE UNIVERSITY", "Marawi, Lanao del Sur"], ["MINDANAO STATE UNIVERSITY - ILIGAN INSTITUTE OF TECHNOLOGY", "Iligan, Lanao del Norte"], ["MINDORO STATE COLLEGE OF AGRICULTURE AND TECHNOLOGY", "Victoria, Oriental Mindoro"], ["NATIONAL TEACHERS COLLEGE", "Manila, Metro Manila"], ["NAVOTAS POLYTECHNIC UNIVERSITY", "Navotas, Metro Manila"], ["NEGROS ORIENTAL STATE UNIVERSITY", "Dumaguete, Negros Oriental"], ["NEW ERA UNIVERSITY", "Quezon City, Metro Manila"], ["NOTRE DAME UNIVERSITY", "Cotabato, Maguindanao"], ["NUEVA ECIJA UNIVERSITY OF SCIENCE AND TECHNOLOGY", "Cabanatuan, Nueva Ecija"], ["NUEVA VIZCAYA STATE UNIVERSITY", "Bayombong, Nueva Vizcaya"], ["OUR LADY OF FATIMA UNIVERSITY", "Valenzuela, Metro Manila"], ["PALAWAN STATE UNIVERSITY", "Puerto Princesa, Palawan"], ["PAMANTASAN NG CABUYAO", "Cabuyao, Laguna"], ["PAMANTASAN NG LUNGSOD NG MAYNILA", "Manila, Metro Manila"], ["PAMANTASAN NG LUNGSOD NG MUNTINLUPA", "Muntinlupa, Metro Manila"], ["PANGASINAN STATE UNIVERSITY", "Lingayen, Pangasinan"], ["PHILIPPINE CHRISTIAN UNIVERSITY", "Manila, Metro Manila"], ["PHILIPPINE COLLEGE OF SCIENCE AND TECHNOLOGY", "Calasiao, Pangasinan"], ["PHILIPPINE NORMAL UNIVERSITY", "Manila, Metro Manila"], ["PHILIPPINE SCHOOL OF BUSINESS ADMINISTRATION", "Manila, Metro Manila"], ["PHILIPPINE WOMEN UNIVERSITY", "Manila, Metro Manila"], ["POLYTECHNIC UNIVERSITY OF THE PHILIPPINES", "Manila, Metro Manila"], ["QUIRINO STATE UNIVERSITY", "Cabarroguis, Quirino"], ["RIZAL TECHNOLOGICAL UNIVERSITY", "Mandaluyong, Metro Manila"], ["ROMBLON STATE UNIVERSITY", "Odiongan, Romblon"], ["SAINT LOUIS UNIVERSITY", "Baguio City, Benguet"], ["SAINT MARY UNIVERSITY", "Bayombong, Nueva Vizcaya"], ["SAINT MICHAEL COLLEGE OF CARAGA", "Bislig, Surigao del Sur"], ["SAMAR STATE UNIVERSITY", "Catbalogan, Samar"], ["SAN BEDA UNIVERSITY", "Manila, Metro Manila"], ["SAN PABLO COLLEGES", "San Pablo, Laguna"], ["SANTIAGO CITY COLLEGES", "Santiago City, Isabela"], ["SILLIMAN UNIVERSITY", "Dumaguete, Negros Oriental"], ["SOUTHERN LUZON STATE UNIVERSITY", "Lucban, Quezon"], ["ST. PAUL SCHOOL OF PROFESSIONAL STUDIES", "Palo, Leyte"], ["TARLAC STATE UNIVERSITY", "Tarlac, Tarlac"], ["TECHNOLOGICAL INSTITUTE OF THE PHILIPPINES", "Quezon City, Metro Manila"], ["TECHNOLOGICAL UNIVERSITY OF THE PHILIPPINES", "Manila, Metro Manila"], ["TOMAS CLAUDIO COLLEGES", "Morong, Rizal"], ["UNIVERSITY OF ANTIQUE", "Sibalom, Antique"], ["UNIVERSITY OF BATANGAS", "Batangas City, Batangas"], ["UNIVERSITY OF BOHOL", "Tagbilaran, Bohol"], ["UNIVERSITY OF CAGAYAN VALLEY", "Tuguegarao City, Cagayan"], ["UNIVERSITY OF CALOOCAN CITY", "Caloocan, Metro Manila"], ["UNIVERSITY OF MAKATI", "Makati, Metro Manila"], ["UNIVERSITY OF MANILA", "Manila, Metro Manila"], ["UNIVERSITY OF NORTHERN PHILIPPINES", "Vigan, Ilocos Sur"], ["UNIVERSITY OF PERPETUAL HELP SYSTEM", "Las Piñas, Metro Manila"], ["UNIVERSITY OF PHILIPPINE COLLEGE OF MEDICINE", "Manila, Metro Manila"], ["UNIVERSITY OF THE PHILIPPINES", "Quezon City, Metro Manila"], ["UNIVERSITY OF THE PHILIPPINES MANILA", "Manila, Metro Manila"], ["UNIVERSITY OF THE PHILIPPINES VISAYAS", "Miag-ao, Iloilo"], ["UNIVERSITY OF THE PHILIPPINES LOS BAÑOS", "Los Baños, Laguna"], ["UNIVERSITY OF THE PHILIPPINES OPEN UNIVERSITY", "Los Baños, Laguna"], ["UNIVERSITY OF SAN CARLOS", "Cebu City, Cebu"], ["UNIVERSITY OF SANTO TOMAS", "Manila, Metro Manila"], ["UNIVERSITY OF SOUTHEASTERN PHILIPPINES", "Davao, Davao del Sur"], ["UNIVERSITY OF SOUTHERN PHILIPPINES FOUNDATION", "Cebu City, Cebu"], ["UNIVERSITY OF ST. LA SALLE", "Bacolod, Negros Occidental"], ["UNIVERSITY OF THE CORDILLERAS", "Baguio City, Benguet"], ["UNIVERSITY OF THE EAST", "Manila, Metro Manila"], ["UNIVERSITY OF THE PHILIPPINES BAGUIO", "Baguio City, Benguet"], ["UNIVERSITY OF THE PHILIPPINES CEBU", "Cebu City, Cebu"], ["UNIVERSITY OF THE VISAYAS", "Cebu City, Cebu"], ["WEST VISAYAS STATE UNIVERSITY", "Iloilo City, Iloilo"], ["WESTERN MINDANAO STATE UNIVERSITY", "Zamboanga City, Zamboanga del Sur"], ["WESTERN PHILIPPINES UNIVERSITY", "Puerto Princesa, Palawan"], ["WESLEYAN UNIVERSITY PHILIPPINES", "Cabanatuan, Nueva Ecija"], ["XAVIER UNIVERSITY - ATENEO DE CAGAYAN", "Cagayan de Oro, Misamis Oriental"]];
var SEED_COURSES = ["B.S. IN ACCOUNTANCY", "B.S. IN ACCOUNTING INFORMATION SYSTEMS", "B.S. IN ACCOUNTING TECHNOLOGY", "B.S. IN MANAGEMENT ACCOUNTING", "B.S. IN BUSINESS ADMINISTRATION", "BSBA - FINANCIAL MANAGEMENT", "BSBA - HUMAN RESOURCE MANAGEMENT", "BSBA - MARKETING MANAGEMENT", "BSBA - OPERATIONS MANAGEMENT", "BSBA - BUSINESS ECONOMICS", "B.S. IN ENTREPRENEURSHIP", "B.S. IN OFFICE ADMINISTRATION", "B.S. IN REAL ESTATE MANAGEMENT", "B.S. IN CUSTOMS ADMINISTRATION", "B.S. IN INTERNAL AUDITING", "B.S. IN ECONOMICS", "B.S. IN LEGAL MANAGEMENT", "BSBA - LOGISTICS AND SUPPLY CHAIN MANAGEMENT", "BSBA - BUSINESS ANALYTICS", "B.S. IN FINANCE", "B.A. IN ANTHROPOLOGY", "B.A. IN COMMUNICATION", "B.A. IN DEVELOPMENT STUDIES", "B.A. IN ECONOMICS", "B.A. IN ENGLISH", "B.A. IN HISTORY", "B.A. IN INTERNATIONAL STUDIES", "B.A. IN ISLAMIC STUDIES", "B.A. IN JOURNALISM", "B.A. IN PHILOSOPHY", "B.A. IN POLITICAL SCIENCE", "B.A. IN PSYCHOLOGY", "B.A. IN SOCIOLOGY", "BACHELOR OF PUBLIC ADMINISTRATION", "BACHELOR OF PUBLIC ADMINISTRATION AND GOVERNANCE", "B.S. IN SOCIAL WORK", "B.S. IN COMMUNITY DEVELOPMENT", "B.S. IN DEVELOPMENT COMMUNICATION", "BACHELOR OF EARLY CHILDHOOD EDUCATION", "BACHELOR OF ELEMENTARY EDUCATION", "BACHELOR OF SECONDARY EDUCATION", "BACHELOR OF SECONDARY EDUCATION MAJOR IN ENGLISH", "BACHELOR OF SECONDARY EDUCATION MAJOR IN FILIPINO", "BACHELOR OF SECONDARY EDUCATION MAJOR IN MATHEMATICS", "BACHELOR OF SECONDARY EDUCATION MAJOR IN SCIENCE", "BACHELOR OF SECONDARY EDUCATION MAJOR IN SOCIAL STUDIES", "BACHELOR OF SPECIAL NEEDS EDUCATION", "BACHELOR OF PHYSICAL EDUCATION", "BACHELOR OF TECHNOLOGY AND LIVELIHOOD EDUCATION", "BACHELOR OF TECHNICAL-VOCATIONAL TEACHER EDUCATION", "BACHELOR OF LIBRARY AND INFORMATION SCIENCE", "BACHELOR OF CULTURE AND ARTS EDUCATION", "B.S. IN COMPUTER SCIENCE", "B.S. IN INFORMATION TECHNOLOGY", "B.S. IN INFORMATION SYSTEMS", "B.S. IN COMPUTER ENGINEERING", "B.S. IN ENTERTAINMENT AND MULTIMEDIA COMPUTING", "B.S. IN DATA SCIENCE", "B.S. IN CYBERSECURITY", "B.S. IN COMPUTER TECHNOLOGY", "B.S. IN CIVIL ENGINEERING", "B.S. IN MECHANICAL ENGINEERING", "B.S. IN ELECTRICAL ENGINEERING", "B.S. IN ELECTRONICS ENGINEERING", "B.S. IN CHEMICAL ENGINEERING", "B.S. IN INDUSTRIAL ENGINEERING", "B.S. IN SANITARY ENGINEERING", "B.S. IN GEODETIC ENGINEERING", "B.S. IN MINING ENGINEERING", "B.S. IN AGRICULTURAL ENGINEERING", "B.S. IN AGRICULTURAL AND BIOSYSTEM ENGINEERING", "B.S. IN ARCHITECTURE", "B.S. IN INTERIOR DESIGN", "BACHELOR OF LANDSCAPE ARCHITECTURE", "B.S. IN ENVIRONMENTAL PLANNING", "B.S. IN AERONAUTICAL ENGINEERING", "B.S. IN NAVAL ARCHITECTURE AND MARINE ENGINEERING", "B.S. IN NURSING", "B.S. IN MEDICAL TECHNOLOGY / MEDICAL LABORATORY SCIENCE", "B.S. IN PHARMACY", "B.S. IN PHYSICAL THERAPY", "B.S. IN OCCUPATIONAL THERAPY", "B.S. IN RADIOLOGIC TECHNOLOGY", "B.S. IN RESPIRATORY THERAPY", "B.S. IN NUTRITION AND DIETETICS", "B.S. IN MIDWIFERY", "B.S. IN PUBLIC HEALTH", "B.S. IN SPEECH-LANGUAGE PATHOLOGY", "DOCTOR OF MEDICINE", "DOCTOR OF DENTAL MEDICINE", "DOCTOR OF OPTOMETRY", "DOCTOR OF VETERINARY MEDICINE", "B.S. IN BIOLOGY", "B.S. IN CHEMISTRY", "B.S. IN PHYSICS", "B.S. IN APPLIED PHYSICS", "B.S. IN MATHEMATICS", "B.S. IN APPLIED MATHEMATICS", "B.S. IN STATISTICS", "B.S. IN AGRICULTURE", "B.S. IN AGRIBUSINESS", "B.S. IN AGRICULTURAL TECHNOLOGY", "B.S. IN AGROFORESTRY", "B.S. IN FISHERIES", "B.S. IN FORESTRY", "B.S. IN ENVIRONMENTAL SCIENCE", "B.S. IN MARINE BIOLOGY", "B.S. IN FOOD TECHNOLOGY", "B.S. IN GEOLOGY", "B.S. IN HOSPITALITY MANAGEMENT", "B.S. IN TOURISM MANAGEMENT", "B.S. IN HOTEL AND RESTAURANT MANAGEMENT", "B.S. IN TRAVEL MANAGEMENT", "B.S. IN CULINARY MANAGEMENT", "B.S. IN MARINE TRANSPORTATION", "B.S. IN MARINE ENGINEERING", "B.S. IN AVIATION", "B.S. IN CRIMINOLOGY", "B.S. IN FORENSIC SCIENCE", "JURIS DOCTOR", "BACHELOR OF FINE ARTS", "BACHELOR OF MULTIMEDIA ARTS", "B.A. IN MASS COMMUNICATION", "B.S. IN COMMUNICATION", "B.S. IN BROADCASTING", "B.S. IN ADVERTISING", "BACHELOR OF SPORTS SCIENCE"];
var PAGE_TEMPLATE = "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<style id=\"blogger-comments-css\">\nbody { font-family: Arial, sans-serif; text-align: center; padding: 20px; background-color: #f9f9f9; }\n.tabs { display: flex; justify-content: center; margin-bottom: 20px; }\n.tab-button { background: #444; color: white; border: none; padding: 10px 20px; margin: 0 5px; cursor: pointer; font-size: 16px; border-radius: 5px; }\n.tab-button.active { background: #d9534f; }\n.tab-content { display: none; background: white; padding: 20px; border-radius: 10px; box-shadow: 0 0 10px rgba(0,0,0,0.1); max-width: 500px; margin: auto; text-align: left; }\n.tab-content.active { display: block; }\n.membership-table { width: 100%; max-width: 400px; margin: 10px auto; border-collapse: collapse; }\n.membership-table td { padding: 3px 5px; vertical-align: middle; }\n.membership-table td:first-child { font-weight: bold; text-align: right; padding-right: 10px; }\n.membership-table td:last-child { text-align: left; }\n#passwordContainer { display: none; margin-top: 10px; }\n#passwordInput { padding: 10px; width: 100px; font-size: 14px; text-align: center; border: 1px solid #ccc; border-radius: 6px; margin-top: 10px; }\n#submitButton { background-color: #28a745; color: white; border: none; padding: 6px 12px; font-size: 12px; border-radius: 5px; cursor: pointer; margin-top: 5px; }\n#submitButton:hover { background-color: #218838; }\n.validity-note { font-style: italic; font-weight: bold; margin-top: 10px; text-align: center; }\n.certification-logo { display: block; width: 96px; height: 96px; margin: 10px auto; }\n#comments, .comments, .comments-block, .comment-thread, #comment-holder, .comment-form, .comment-replybox-thread, .comment-footer, #comment-post-message, iframe[src*='comment'] { display: none !important; }\n</style>\n<style id=\"acti-page-display-overrides\">.post-title, .post-title a, .entry-title, .entry-title a, .page-title { font-size: clamp(1.2rem, 3vw, 1.5rem) !important; line-height: 1.25 !important; }</style>\n</head>\n<body>\n<div class=\"tabs\">\n  <button class=\"tab-button active\" onclick=\"openTab('student', this)\">Member Profile</button>\n  <button class=\"tab-button\" id=\"membershipBtn\" onclick=\"showPasswordInput()\">Membership Information</button>\n</div>\n<div class=\"tab-content active\" id=\"student\">\n  <img class=\"student-image\" src=\"https://lh3.googleusercontent.com/d/1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy=w400\" alt=\"Student Image\">\n  <table class=\"membership-table\">\n    <tr><td>MEMBERSHIP STATUS:</td><td>In Good Standing</td></tr>\n    <tr><td>SINCE:</td><td>December 15, 2026</td></tr>\n    <tr><td>VALID UNTIL:</td><td>December 15, 2028</td></tr>\n  </table>\n</div>\n<div class=\"tab-content\" id=\"membership\">\n  <img id=\"certificationLogo\" class=\"certification-logo\" src=\"https://i.imgur.com/kcPdz7E.png\" alt=\"Certification Logo\" style=\"display: block;\">\n  <table class=\"membership-table\">\n    <tr><td>NAME:</td><td>LINY O. YSITA</td></tr>\n    <tr><td>CERTIFICATION PROGRAM:</td><td id=\"certificationProgram\">National Certified Bookkeeper</td></tr>\n    <tr><td>MEMBERSHIP NUMBER:</td><td>pending</td></tr>\n    <tr><td>DATE OF MEMBERSHIP:</td><td>December 15, 2026</td></tr>\n    <tr><td>MEMBERSHIP STATUS:</td><td>In Good Standing</td></tr>\n    <tr><td>FINAL GRADE:</td><td>Updating…(%)</td></tr>\n  </table>\n  <p class=\"validity-note\"><strong>Valid for two (2) years from the date of membership or renewal.</strong></p>\n</div>\n<div id=\"passwordContainer\">\n  <p>Enter the password from your exam results email.</p>\n  <input type=\"password\" id=\"passwordInput\" placeholder=\"Enter password\">\n  <button id=\"submitButton\" onclick=\"checkPassword()\">Submit</button>\n</div>\n<script>\nlet passwordEntered = false;\nlet attempts = 0;\nfunction showPasswordInput() {\n  if (!passwordEntered) {\n    document.getElementById(\"passwordContainer\").style.display = \"block\";\n  } else {\n    openTab('membership', document.getElementById(\"membershipBtn\"));\n  }\n}\nfunction checkPassword() {\n  let passwordInput = document.getElementById(\"passwordInput\");\n  let membershipBtn = document.getElementById(\"membershipBtn\");\n  let passwordContainer = document.getElementById(\"passwordContainer\");\n  const correctPassword = '123123';\n  if (passwordInput.value === correctPassword) {\n    alert(\"Access Granted! Showing Membership Information.\");\n    passwordContainer.style.display = \"none\";\n    passwordInput.value = \"\";\n    passwordEntered = true;\n    openTab('membership', membershipBtn);\n    attempts = 0;\n  } else {\n    attempts++;\n    alert(\"Incorrect password. You have \" + (3 - attempts) + \" attempts left.\");\n    if (attempts >= 3) {\n      alert(\"Too many failed attempts. Please try again later.\");\n      membershipBtn.disabled = true;\n      setTimeout(() => { membershipBtn.disabled = false; attempts = 0; }, 86400000);\n    }\n    passwordInput.value = \"\";\n  }\n}\nfunction openTab(tabId, button) {\n  document.querySelectorAll(\".tab-content\").forEach(tab => tab.classList.remove(\"active\"));\n  document.getElementById(tabId).classList.add(\"active\");\n  document.querySelectorAll(\".tab-button\").forEach(btn => btn.classList.remove(\"active\"));\n  button.classList.add(\"active\");\n}\n</script>\n</body>\n</html>";

var SHARED_EMAILS = { "operations@actinst.com": true, "examresults@acti.ph": true };
var PROGRAM_CODES = ["NCB", "CJB", "CTP", "CBLP", "CAS", "CSA", "CIAS", "CPS", "CFRS", "CFMA", "CFAS", "QB&XA"];
var PROGRAM_NAMES = {
  NCB: "National Certified Bookkeeper",
  CJB: "Certified Junior Bookkeeper",
  CTP: "Chartered Tax Professional",
  CBLP: "Certified Business Law Paralegal",
  CAS: "Cost Accounting Specialist",
  CSA: "Certified Accounting System Auditor",
  CIAS: "Certified Internal Audit Specialist",
  CPS: "Certified Payroll Specialist",
  CFRS: "Certified Financial Reporting Specialist",
  CFMA: "Chartered Financial Management Analyst",
  CFAS: "Certified Fundamental Accounting Specialist",
  "QB&XA": "QuickBooks ProAdvisor and Xero Advisor"
};

// STUDENTS (33 cols A–AG) column indices (0-based):
var ST = {
  email: 0, firstName: 1, middleName: 2, lastName: 3, fullName: 4, program: 5, batch: 6, examDate: 7,
  eligibility: 8, course: 9, school: 10, address: 11, photo: 12, signature: 13, consent: 14, remarks: 15,
  titleName: 16, pageId: 17, pageStatus: 18, liveUrl: 19, qrLink: 20, qrFileId: 21, qrStatus: 22, qrPageUrl: 23,
  result: 24, grade: 25, certNo: 26, resultAt: 27, nameDiff: 28, emailStatus: 29, emailAt: 30, posterLink: 31, updatedAt: 32
};
var ST_TEXT_COLS = [17, 21, 26]; // PAGE ID, QR FILE ID, CERT NO. → plain text `@` laging!

var MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];


// ===================== EMBEDDED QR MATRIX LIB (from repo js/qrcode.js) =====================
/* ==========================================================================
   QR Code generator — Kazuhiko Arase, qrcode-generator 1.4.4
   https://github.com/kazuhikoarase/qrcode-generator

   Copyright (c) 2009 Kazuhiko Arase
   Licensed under the MIT license: http://www.opensource.org/licenses/mit-license.php
   The word 'QR Code' is a registered trademark of DENSO WAVE INCORPORATED.
   ========================================================================== */
//---------------------------------------------------------------------
//
// QR Code Generator for JavaScript
//
// Copyright (c) 2009 Kazuhiko Arase
//
// URL: http://www.d-project.com/
//
// Licensed under the MIT license:
//  http://www.opensource.org/licenses/mit-license.php
//
// The word 'QR Code' is registered trademark of
// DENSO WAVE INCORPORATED
//  http://www.denso-wave.com/qrcode/faqpatent-e.html
//
//---------------------------------------------------------------------
var BV2_QRLIB = (function () {
var qrcode = function() {

  //---------------------------------------------------------------------
  // qrcode
  //---------------------------------------------------------------------

  /**
   * qrcode
   * @param typeNumber 1 to 40
   * @param errorCorrectionLevel 'L','M','Q','H'
   */
  var qrcode = function(typeNumber, errorCorrectionLevel) {

    var PAD0 = 0xEC;
    var PAD1 = 0x11;

    var _typeNumber = typeNumber;
    var _errorCorrectionLevel = QRErrorCorrectionLevel[errorCorrectionLevel];
    var _modules = null;
    var _moduleCount = 0;
    var _dataCache = null;
    var _dataList = [];

    var _this = {};

    var makeImpl = function(test, maskPattern) {

      _moduleCount = _typeNumber * 4 + 17;
      _modules = function(moduleCount) {
        var modules = new Array(moduleCount);
        for (var row = 0; row < moduleCount; row += 1) {
          modules[row] = new Array(moduleCount);
          for (var col = 0; col < moduleCount; col += 1) {
            modules[row][col] = null;
          }
        }
        return modules;
      }(_moduleCount);

      setupPositionProbePattern(0, 0);
      setupPositionProbePattern(_moduleCount - 7, 0);
      setupPositionProbePattern(0, _moduleCount - 7);
      setupPositionAdjustPattern();
      setupTimingPattern();
      setupTypeInfo(test, maskPattern);

      if (_typeNumber >= 7) {
        setupTypeNumber(test);
      }

      if (_dataCache == null) {
        _dataCache = createData(_typeNumber, _errorCorrectionLevel, _dataList);
      }

      mapData(_dataCache, maskPattern);
    };

    var setupPositionProbePattern = function(row, col) {

      for (var r = -1; r <= 7; r += 1) {

        if (row + r <= -1 || _moduleCount <= row + r) continue;

        for (var c = -1; c <= 7; c += 1) {

          if (col + c <= -1 || _moduleCount <= col + c) continue;

          if ( (0 <= r && r <= 6 && (c == 0 || c == 6) )
              || (0 <= c && c <= 6 && (r == 0 || r == 6) )
              || (2 <= r && r <= 4 && 2 <= c && c <= 4) ) {
            _modules[row + r][col + c] = true;
          } else {
            _modules[row + r][col + c] = false;
          }
        }
      }
    };

    var getBestMaskPattern = function() {

      var minLostPoint = 0;
      var pattern = 0;

      for (var i = 0; i < 8; i += 1) {

        makeImpl(true, i);

        var lostPoint = QRUtil.getLostPoint(_this);

        if (i == 0 || minLostPoint > lostPoint) {
          minLostPoint = lostPoint;
          pattern = i;
        }
      }

      return pattern;
    };

    var setupTimingPattern = function() {

      for (var r = 8; r < _moduleCount - 8; r += 1) {
        if (_modules[r][6] != null) {
          continue;
        }
        _modules[r][6] = (r % 2 == 0);
      }

      for (var c = 8; c < _moduleCount - 8; c += 1) {
        if (_modules[6][c] != null) {
          continue;
        }
        _modules[6][c] = (c % 2 == 0);
      }
    };

    var setupPositionAdjustPattern = function() {

      var pos = QRUtil.getPatternPosition(_typeNumber);

      for (var i = 0; i < pos.length; i += 1) {

        for (var j = 0; j < pos.length; j += 1) {

          var row = pos[i];
          var col = pos[j];

          if (_modules[row][col] != null) {
            continue;
          }

          for (var r = -2; r <= 2; r += 1) {

            for (var c = -2; c <= 2; c += 1) {

              if (r == -2 || r == 2 || c == -2 || c == 2
                  || (r == 0 && c == 0) ) {
                _modules[row + r][col + c] = true;
              } else {
                _modules[row + r][col + c] = false;
              }
            }
          }
        }
      }
    };

    var setupTypeNumber = function(test) {

      var bits = QRUtil.getBCHTypeNumber(_typeNumber);

      for (var i = 0; i < 18; i += 1) {
        var mod = (!test && ( (bits >> i) & 1) == 1);
        _modules[Math.floor(i / 3)][i % 3 + _moduleCount - 8 - 3] = mod;
      }

      for (var i = 0; i < 18; i += 1) {
        var mod = (!test && ( (bits >> i) & 1) == 1);
        _modules[i % 3 + _moduleCount - 8 - 3][Math.floor(i / 3)] = mod;
      }
    };

    var setupTypeInfo = function(test, maskPattern) {

      var data = (_errorCorrectionLevel << 3) | maskPattern;
      var bits = QRUtil.getBCHTypeInfo(data);

      // vertical
      for (var i = 0; i < 15; i += 1) {

        var mod = (!test && ( (bits >> i) & 1) == 1);

        if (i < 6) {
          _modules[i][8] = mod;
        } else if (i < 8) {
          _modules[i + 1][8] = mod;
        } else {
          _modules[_moduleCount - 15 + i][8] = mod;
        }
      }

      // horizontal
      for (var i = 0; i < 15; i += 1) {

        var mod = (!test && ( (bits >> i) & 1) == 1);

        if (i < 8) {
          _modules[8][_moduleCount - i - 1] = mod;
        } else if (i < 9) {
          _modules[8][15 - i - 1 + 1] = mod;
        } else {
          _modules[8][15 - i - 1] = mod;
        }
      }

      // fixed module
      _modules[_moduleCount - 8][8] = (!test);
    };

    var mapData = function(data, maskPattern) {

      var inc = -1;
      var row = _moduleCount - 1;
      var bitIndex = 7;
      var byteIndex = 0;
      var maskFunc = QRUtil.getMaskFunction(maskPattern);

      for (var col = _moduleCount - 1; col > 0; col -= 2) {

        if (col == 6) col -= 1;

        while (true) {

          for (var c = 0; c < 2; c += 1) {

            if (_modules[row][col - c] == null) {

              var dark = false;

              if (byteIndex < data.length) {
                dark = ( ( (data[byteIndex] >>> bitIndex) & 1) == 1);
              }

              var mask = maskFunc(row, col - c);

              if (mask) {
                dark = !dark;
              }

              _modules[row][col - c] = dark;
              bitIndex -= 1;

              if (bitIndex == -1) {
                byteIndex += 1;
                bitIndex = 7;
              }
            }
          }

          row += inc;

          if (row < 0 || _moduleCount <= row) {
            row -= inc;
            inc = -inc;
            break;
          }
        }
      }
    };

    var createBytes = function(buffer, rsBlocks) {

      var offset = 0;

      var maxDcCount = 0;
      var maxEcCount = 0;

      var dcdata = new Array(rsBlocks.length);
      var ecdata = new Array(rsBlocks.length);

      for (var r = 0; r < rsBlocks.length; r += 1) {

        var dcCount = rsBlocks[r].dataCount;
        var ecCount = rsBlocks[r].totalCount - dcCount;

        maxDcCount = Math.max(maxDcCount, dcCount);
        maxEcCount = Math.max(maxEcCount, ecCount);

        dcdata[r] = new Array(dcCount);

        for (var i = 0; i < dcdata[r].length; i += 1) {
          dcdata[r][i] = 0xff & buffer.getBuffer()[i + offset];
        }
        offset += dcCount;

        var rsPoly = QRUtil.getErrorCorrectPolynomial(ecCount);
        var rawPoly = qrPolynomial(dcdata[r], rsPoly.getLength() - 1);

        var modPoly = rawPoly.mod(rsPoly);
        ecdata[r] = new Array(rsPoly.getLength() - 1);
        for (var i = 0; i < ecdata[r].length; i += 1) {
          var modIndex = i + modPoly.getLength() - ecdata[r].length;
          ecdata[r][i] = (modIndex >= 0)? modPoly.getAt(modIndex) : 0;
        }
      }

      var totalCodeCount = 0;
      for (var i = 0; i < rsBlocks.length; i += 1) {
        totalCodeCount += rsBlocks[i].totalCount;
      }

      var data = new Array(totalCodeCount);
      var index = 0;

      for (var i = 0; i < maxDcCount; i += 1) {
        for (var r = 0; r < rsBlocks.length; r += 1) {
          if (i < dcdata[r].length) {
            data[index] = dcdata[r][i];
            index += 1;
          }
        }
      }

      for (var i = 0; i < maxEcCount; i += 1) {
        for (var r = 0; r < rsBlocks.length; r += 1) {
          if (i < ecdata[r].length) {
            data[index] = ecdata[r][i];
            index += 1;
          }
        }
      }

      return data;
    };

    var createData = function(typeNumber, errorCorrectionLevel, dataList) {

      var rsBlocks = QRRSBlock.getRSBlocks(typeNumber, errorCorrectionLevel);

      var buffer = qrBitBuffer();

      for (var i = 0; i < dataList.length; i += 1) {
        var data = dataList[i];
        buffer.put(data.getMode(), 4);
        buffer.put(data.getLength(), QRUtil.getLengthInBits(data.getMode(), typeNumber) );
        data.write(buffer);
      }

      // calc num max data.
      var totalDataCount = 0;
      for (var i = 0; i < rsBlocks.length; i += 1) {
        totalDataCount += rsBlocks[i].dataCount;
      }

      if (buffer.getLengthInBits() > totalDataCount * 8) {
        throw 'code length overflow. ('
          + buffer.getLengthInBits()
          + '>'
          + totalDataCount * 8
          + ')';
      }

      // end code
      if (buffer.getLengthInBits() + 4 <= totalDataCount * 8) {
        buffer.put(0, 4);
      }

      // padding
      while (buffer.getLengthInBits() % 8 != 0) {
        buffer.putBit(false);
      }

      // padding
      while (true) {

        if (buffer.getLengthInBits() >= totalDataCount * 8) {
          break;
        }
        buffer.put(PAD0, 8);

        if (buffer.getLengthInBits() >= totalDataCount * 8) {
          break;
        }
        buffer.put(PAD1, 8);
      }

      return createBytes(buffer, rsBlocks);
    };

    _this.addData = function(data, mode) {

      mode = mode || 'Byte';

      var newData = null;

      switch(mode) {
      case 'Numeric' :
        newData = qrNumber(data);
        break;
      case 'Alphanumeric' :
        newData = qrAlphaNum(data);
        break;
      case 'Byte' :
        newData = qr8BitByte(data);
        break;
      case 'Kanji' :
        newData = qrKanji(data);
        break;
      default :
        throw 'mode:' + mode;
      }

      _dataList.push(newData);
      _dataCache = null;
    };

    _this.isDark = function(row, col) {
      if (row < 0 || _moduleCount <= row || col < 0 || _moduleCount <= col) {
        throw row + ',' + col;
      }
      return _modules[row][col];
    };

    _this.getModuleCount = function() {
      return _moduleCount;
    };

    _this.make = function() {
      if (_typeNumber < 1) {
        var typeNumber = 1;

        for (; typeNumber < 40; typeNumber++) {
          var rsBlocks = QRRSBlock.getRSBlocks(typeNumber, _errorCorrectionLevel);
          var buffer = qrBitBuffer();

          for (var i = 0; i < _dataList.length; i++) {
            var data = _dataList[i];
            buffer.put(data.getMode(), 4);
            buffer.put(data.getLength(), QRUtil.getLengthInBits(data.getMode(), typeNumber) );
            data.write(buffer);
          }

          var totalDataCount = 0;
          for (var i = 0; i < rsBlocks.length; i++) {
            totalDataCount += rsBlocks[i].dataCount;
          }

          if (buffer.getLengthInBits() <= totalDataCount * 8) {
            break;
          }
        }

        _typeNumber = typeNumber;
      }

      makeImpl(false, getBestMaskPattern() );
    };

    _this.createTableTag = function(cellSize, margin) {

      cellSize = cellSize || 2;
      margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

      var qrHtml = '';

      qrHtml += '<table style="';
      qrHtml += ' border-width: 0px; border-style: none;';
      qrHtml += ' border-collapse: collapse;';
      qrHtml += ' padding: 0px; margin: ' + margin + 'px;';
      qrHtml += '">';
      qrHtml += '<tbody>';

      for (var r = 0; r < _this.getModuleCount(); r += 1) {

        qrHtml += '<tr>';

        for (var c = 0; c < _this.getModuleCount(); c += 1) {
          qrHtml += '<td style="';
          qrHtml += ' border-width: 0px; border-style: none;';
          qrHtml += ' border-collapse: collapse;';
          qrHtml += ' padding: 0px; margin: 0px;';
          qrHtml += ' width: ' + cellSize + 'px;';
          qrHtml += ' height: ' + cellSize + 'px;';
          qrHtml += ' background-color: ';
          qrHtml += _this.isDark(r, c)? '#000000' : '#ffffff';
          qrHtml += ';';
          qrHtml += '"/>';
        }

        qrHtml += '</tr>';
      }

      qrHtml += '</tbody>';
      qrHtml += '</table>';

      return qrHtml;
    };

    _this.createSvgTag = function(cellSize, margin, alt, title) {

      var opts = {};
      if (typeof arguments[0] == 'object') {
        // Called by options.
        opts = arguments[0];
        // overwrite cellSize and margin.
        cellSize = opts.cellSize;
        margin = opts.margin;
        alt = opts.alt;
        title = opts.title;
      }

      cellSize = cellSize || 2;
      margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

      // Compose alt property surrogate
      alt = (typeof alt === 'string') ? {text: alt} : alt || {};
      alt.text = alt.text || null;
      alt.id = (alt.text) ? alt.id || 'qrcode-description' : null;

      // Compose title property surrogate
      title = (typeof title === 'string') ? {text: title} : title || {};
      title.text = title.text || null;
      title.id = (title.text) ? title.id || 'qrcode-title' : null;

      var size = _this.getModuleCount() * cellSize + margin * 2;
      var c, mc, r, mr, qrSvg='', rect;

      rect = 'l' + cellSize + ',0 0,' + cellSize +
        ' -' + cellSize + ',0 0,-' + cellSize + 'z ';

      qrSvg += '<svg version="1.1" xmlns="http://www.w3.org/2000/svg"';
      qrSvg += !opts.scalable ? ' width="' + size + 'px" height="' + size + 'px"' : '';
      qrSvg += ' viewBox="0 0 ' + size + ' ' + size + '" ';
      qrSvg += ' preserveAspectRatio="xMinYMin meet"';
      qrSvg += (title.text || alt.text) ? ' role="img" aria-labelledby="' +
          escapeXml([title.id, alt.id].join(' ').trim() ) + '"' : '';
      qrSvg += '>';
      qrSvg += (title.text) ? '<title id="' + escapeXml(title.id) + '">' +
          escapeXml(title.text) + '</title>' : '';
      qrSvg += (alt.text) ? '<description id="' + escapeXml(alt.id) + '">' +
          escapeXml(alt.text) + '</description>' : '';
      qrSvg += '<rect width="100%" height="100%" fill="white" cx="0" cy="0"/>';
      qrSvg += '<path d="';

      for (r = 0; r < _this.getModuleCount(); r += 1) {
        mr = r * cellSize + margin;
        for (c = 0; c < _this.getModuleCount(); c += 1) {
          if (_this.isDark(r, c) ) {
            mc = c*cellSize+margin;
            qrSvg += 'M' + mc + ',' + mr + rect;
          }
        }
      }

      qrSvg += '" stroke="transparent" fill="black"/>';
      qrSvg += '</svg>';

      return qrSvg;
    };

    _this.createDataURL = function(cellSize, margin) {

      cellSize = cellSize || 2;
      margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

      var size = _this.getModuleCount() * cellSize + margin * 2;
      var min = margin;
      var max = size - margin;

      return createDataURL(size, size, function(x, y) {
        if (min <= x && x < max && min <= y && y < max) {
          var c = Math.floor( (x - min) / cellSize);
          var r = Math.floor( (y - min) / cellSize);
          return _this.isDark(r, c)? 0 : 1;
        } else {
          return 1;
        }
      } );
    };

    _this.createImgTag = function(cellSize, margin, alt) {

      cellSize = cellSize || 2;
      margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

      var size = _this.getModuleCount() * cellSize + margin * 2;

      var img = '';
      img += '<img';
      img += '\u0020src="';
      img += _this.createDataURL(cellSize, margin);
      img += '"';
      img += '\u0020width="';
      img += size;
      img += '"';
      img += '\u0020height="';
      img += size;
      img += '"';
      if (alt) {
        img += '\u0020alt="';
        img += escapeXml(alt);
        img += '"';
      }
      img += '/>';

      return img;
    };

    var escapeXml = function(s) {
      var escaped = '';
      for (var i = 0; i < s.length; i += 1) {
        var c = s.charAt(i);
        switch(c) {
        case '<': escaped += '&lt;'; break;
        case '>': escaped += '&gt;'; break;
        case '&': escaped += '&amp;'; break;
        case '"': escaped += '&quot;'; break;
        default : escaped += c; break;
        }
      }
      return escaped;
    };

    var _createHalfASCII = function(margin) {
      var cellSize = 1;
      margin = (typeof margin == 'undefined')? cellSize * 2 : margin;

      var size = _this.getModuleCount() * cellSize + margin * 2;
      var min = margin;
      var max = size - margin;

      var y, x, r1, r2, p;

      var blocks = {
        '██': '█',
        '█ ': '▀',
        ' █': '▄',
        '  ': ' '
      };

      var blocksLastLineNoMargin = {
        '██': '▀',
        '█ ': '▀',
        ' █': ' ',
        '  ': ' '
      };

      var ascii = '';
      for (y = 0; y < size; y += 2) {
        r1 = Math.floor((y - min) / cellSize);
        r2 = Math.floor((y + 1 - min) / cellSize);
        for (x = 0; x < size; x += 1) {
          p = '█';

          if (min <= x && x < max && min <= y && y < max && _this.isDark(r1, Math.floor((x - min) / cellSize))) {
            p = ' ';
          }

          if (min <= x && x < max && min <= y+1 && y+1 < max && _this.isDark(r2, Math.floor((x - min) / cellSize))) {
            p += ' ';
          }
          else {
            p += '█';
          }

          // Output 2 characters per pixel, to create full square. 1 character per pixels gives only half width of square.
          ascii += (margin < 1 && y+1 >= max) ? blocksLastLineNoMargin[p] : blocks[p];
        }

        ascii += '\n';
      }

      if (size % 2 && margin > 0) {
        return ascii.substring(0, ascii.length - size - 1) + Array(size+1).join('▀');
      }

      return ascii.substring(0, ascii.length-1);
    };

    _this.createASCII = function(cellSize, margin) {
      cellSize = cellSize || 1;

      if (cellSize < 2) {
        return _createHalfASCII(margin);
      }

      cellSize -= 1;
      margin = (typeof margin == 'undefined')? cellSize * 2 : margin;

      var size = _this.getModuleCount() * cellSize + margin * 2;
      var min = margin;
      var max = size - margin;

      var y, x, r, p;

      var white = Array(cellSize+1).join('██');
      var black = Array(cellSize+1).join('  ');

      var ascii = '';
      var line = '';
      for (y = 0; y < size; y += 1) {
        r = Math.floor( (y - min) / cellSize);
        line = '';
        for (x = 0; x < size; x += 1) {
          p = 1;

          if (min <= x && x < max && min <= y && y < max && _this.isDark(r, Math.floor((x - min) / cellSize))) {
            p = 0;
          }

          // Output 2 characters per pixel, to create full square. 1 character per pixels gives only half width of square.
          line += p ? white : black;
        }

        for (r = 0; r < cellSize; r += 1) {
          ascii += line + '\n';
        }
      }

      return ascii.substring(0, ascii.length-1);
    };

    _this.renderTo2dContext = function(context, cellSize) {
      cellSize = cellSize || 2;
      var length = _this.getModuleCount();
      for (var row = 0; row < length; row++) {
        for (var col = 0; col < length; col++) {
          context.fillStyle = _this.isDark(row, col) ? 'black' : 'white';
          context.fillRect(row * cellSize, col * cellSize, cellSize, cellSize);
        }
      }
    }

    return _this;
  };

  //---------------------------------------------------------------------
  // qrcode.stringToBytes
  //---------------------------------------------------------------------

  qrcode.stringToBytesFuncs = {
    'default' : function(s) {
      var bytes = [];
      for (var i = 0; i < s.length; i += 1) {
        var c = s.charCodeAt(i);
        bytes.push(c & 0xff);
      }
      return bytes;
    }
  };

  qrcode.stringToBytes = qrcode.stringToBytesFuncs['default'];

  //---------------------------------------------------------------------
  // qrcode.createStringToBytes
  //---------------------------------------------------------------------

  /**
   * @param unicodeData base64 string of byte array.
   * [16bit Unicode],[16bit Bytes], ...
   * @param numChars
   */
  qrcode.createStringToBytes = function(unicodeData, numChars) {

    // create conversion map.

    var unicodeMap = function() {

      var bin = base64DecodeInputStream(unicodeData);
      var read = function() {
        var b = bin.read();
        if (b == -1) throw 'eof';
        return b;
      };

      var count = 0;
      var unicodeMap = {};
      while (true) {
        var b0 = bin.read();
        if (b0 == -1) break;
        var b1 = read();
        var b2 = read();
        var b3 = read();
        var k = String.fromCharCode( (b0 << 8) | b1);
        var v = (b2 << 8) | b3;
        unicodeMap[k] = v;
        count += 1;
      }
      if (count != numChars) {
        throw count + ' != ' + numChars;
      }

      return unicodeMap;
    }();

    var unknownChar = '?'.charCodeAt(0);

    return function(s) {
      var bytes = [];
      for (var i = 0; i < s.length; i += 1) {
        var c = s.charCodeAt(i);
        if (c < 128) {
          bytes.push(c);
        } else {
          var b = unicodeMap[s.charAt(i)];
          if (typeof b == 'number') {
            if ( (b & 0xff) == b) {
              // 1byte
              bytes.push(b);
            } else {
              // 2bytes
              bytes.push(b >>> 8);
              bytes.push(b & 0xff);
            }
          } else {
            bytes.push(unknownChar);
          }
        }
      }
      return bytes;
    };
  };

  //---------------------------------------------------------------------
  // QRMode
  //---------------------------------------------------------------------

  var QRMode = {
    MODE_NUMBER :    1 << 0,
    MODE_ALPHA_NUM : 1 << 1,
    MODE_8BIT_BYTE : 1 << 2,
    MODE_KANJI :     1 << 3
  };

  //---------------------------------------------------------------------
  // QRErrorCorrectionLevel
  //---------------------------------------------------------------------

  var QRErrorCorrectionLevel = {
    L : 1,
    M : 0,
    Q : 3,
    H : 2
  };

  //---------------------------------------------------------------------
  // QRMaskPattern
  //---------------------------------------------------------------------

  var QRMaskPattern = {
    PATTERN000 : 0,
    PATTERN001 : 1,
    PATTERN010 : 2,
    PATTERN011 : 3,
    PATTERN100 : 4,
    PATTERN101 : 5,
    PATTERN110 : 6,
    PATTERN111 : 7
  };

  //---------------------------------------------------------------------
  // QRUtil
  //---------------------------------------------------------------------

  var QRUtil = function() {

    var PATTERN_POSITION_TABLE = [
      [],
      [6, 18],
      [6, 22],
      [6, 26],
      [6, 30],
      [6, 34],
      [6, 22, 38],
      [6, 24, 42],
      [6, 26, 46],
      [6, 28, 50],
      [6, 30, 54],
      [6, 32, 58],
      [6, 34, 62],
      [6, 26, 46, 66],
      [6, 26, 48, 70],
      [6, 26, 50, 74],
      [6, 30, 54, 78],
      [6, 30, 56, 82],
      [6, 30, 58, 86],
      [6, 34, 62, 90],
      [6, 28, 50, 72, 94],
      [6, 26, 50, 74, 98],
      [6, 30, 54, 78, 102],
      [6, 28, 54, 80, 106],
      [6, 32, 58, 84, 110],
      [6, 30, 58, 86, 114],
      [6, 34, 62, 90, 118],
      [6, 26, 50, 74, 98, 122],
      [6, 30, 54, 78, 102, 126],
      [6, 26, 52, 78, 104, 130],
      [6, 30, 56, 82, 108, 134],
      [6, 34, 60, 86, 112, 138],
      [6, 30, 58, 86, 114, 142],
      [6, 34, 62, 90, 118, 146],
      [6, 30, 54, 78, 102, 126, 150],
      [6, 24, 50, 76, 102, 128, 154],
      [6, 28, 54, 80, 106, 132, 158],
      [6, 32, 58, 84, 110, 136, 162],
      [6, 26, 54, 82, 110, 138, 166],
      [6, 30, 58, 86, 114, 142, 170]
    ];
    var G15 = (1 << 10) | (1 << 8) | (1 << 5) | (1 << 4) | (1 << 2) | (1 << 1) | (1 << 0);
    var G18 = (1 << 12) | (1 << 11) | (1 << 10) | (1 << 9) | (1 << 8) | (1 << 5) | (1 << 2) | (1 << 0);
    var G15_MASK = (1 << 14) | (1 << 12) | (1 << 10) | (1 << 4) | (1 << 1);

    var _this = {};

    var getBCHDigit = function(data) {
      var digit = 0;
      while (data != 0) {
        digit += 1;
        data >>>= 1;
      }
      return digit;
    };

    _this.getBCHTypeInfo = function(data) {
      var d = data << 10;
      while (getBCHDigit(d) - getBCHDigit(G15) >= 0) {
        d ^= (G15 << (getBCHDigit(d) - getBCHDigit(G15) ) );
      }
      return ( (data << 10) | d) ^ G15_MASK;
    };

    _this.getBCHTypeNumber = function(data) {
      var d = data << 12;
      while (getBCHDigit(d) - getBCHDigit(G18) >= 0) {
        d ^= (G18 << (getBCHDigit(d) - getBCHDigit(G18) ) );
      }
      return (data << 12) | d;
    };

    _this.getPatternPosition = function(typeNumber) {
      return PATTERN_POSITION_TABLE[typeNumber - 1];
    };

    _this.getMaskFunction = function(maskPattern) {

      switch (maskPattern) {

      case QRMaskPattern.PATTERN000 :
        return function(i, j) { return (i + j) % 2 == 0; };
      case QRMaskPattern.PATTERN001 :
        return function(i, j) { return i % 2 == 0; };
      case QRMaskPattern.PATTERN010 :
        return function(i, j) { return j % 3 == 0; };
      case QRMaskPattern.PATTERN011 :
        return function(i, j) { return (i + j) % 3 == 0; };
      case QRMaskPattern.PATTERN100 :
        return function(i, j) { return (Math.floor(i / 2) + Math.floor(j / 3) ) % 2 == 0; };
      case QRMaskPattern.PATTERN101 :
        return function(i, j) { return (i * j) % 2 + (i * j) % 3 == 0; };
      case QRMaskPattern.PATTERN110 :
        return function(i, j) { return ( (i * j) % 2 + (i * j) % 3) % 2 == 0; };
      case QRMaskPattern.PATTERN111 :
        return function(i, j) { return ( (i * j) % 3 + (i + j) % 2) % 2 == 0; };

      default :
        throw 'bad maskPattern:' + maskPattern;
      }
    };

    _this.getErrorCorrectPolynomial = function(errorCorrectLength) {
      var a = qrPolynomial([1], 0);
      for (var i = 0; i < errorCorrectLength; i += 1) {
        a = a.multiply(qrPolynomial([1, QRMath.gexp(i)], 0) );
      }
      return a;
    };

    _this.getLengthInBits = function(mode, type) {

      if (1 <= type && type < 10) {

        // 1 - 9

        switch(mode) {
        case QRMode.MODE_NUMBER    : return 10;
        case QRMode.MODE_ALPHA_NUM : return 9;
        case QRMode.MODE_8BIT_BYTE : return 8;
        case QRMode.MODE_KANJI     : return 8;
        default :
          throw 'mode:' + mode;
        }

      } else if (type < 27) {

        // 10 - 26

        switch(mode) {
        case QRMode.MODE_NUMBER    : return 12;
        case QRMode.MODE_ALPHA_NUM : return 11;
        case QRMode.MODE_8BIT_BYTE : return 16;
        case QRMode.MODE_KANJI     : return 10;
        default :
          throw 'mode:' + mode;
        }

      } else if (type < 41) {

        // 27 - 40

        switch(mode) {
        case QRMode.MODE_NUMBER    : return 14;
        case QRMode.MODE_ALPHA_NUM : return 13;
        case QRMode.MODE_8BIT_BYTE : return 16;
        case QRMode.MODE_KANJI     : return 12;
        default :
          throw 'mode:' + mode;
        }

      } else {
        throw 'type:' + type;
      }
    };

    _this.getLostPoint = function(qrcode) {

      var moduleCount = qrcode.getModuleCount();

      var lostPoint = 0;

      // LEVEL1

      for (var row = 0; row < moduleCount; row += 1) {
        for (var col = 0; col < moduleCount; col += 1) {

          var sameCount = 0;
          var dark = qrcode.isDark(row, col);

          for (var r = -1; r <= 1; r += 1) {

            if (row + r < 0 || moduleCount <= row + r) {
              continue;
            }

            for (var c = -1; c <= 1; c += 1) {

              if (col + c < 0 || moduleCount <= col + c) {
                continue;
              }

              if (r == 0 && c == 0) {
                continue;
              }

              if (dark == qrcode.isDark(row + r, col + c) ) {
                sameCount += 1;
              }
            }
          }

          if (sameCount > 5) {
            lostPoint += (3 + sameCount - 5);
          }
        }
      };

      // LEVEL2

      for (var row = 0; row < moduleCount - 1; row += 1) {
        for (var col = 0; col < moduleCount - 1; col += 1) {
          var count = 0;
          if (qrcode.isDark(row, col) ) count += 1;
          if (qrcode.isDark(row + 1, col) ) count += 1;
          if (qrcode.isDark(row, col + 1) ) count += 1;
          if (qrcode.isDark(row + 1, col + 1) ) count += 1;
          if (count == 0 || count == 4) {
            lostPoint += 3;
          }
        }
      }

      // LEVEL3

      for (var row = 0; row < moduleCount; row += 1) {
        for (var col = 0; col < moduleCount - 6; col += 1) {
          if (qrcode.isDark(row, col)
              && !qrcode.isDark(row, col + 1)
              &&  qrcode.isDark(row, col + 2)
              &&  qrcode.isDark(row, col + 3)
              &&  qrcode.isDark(row, col + 4)
              && !qrcode.isDark(row, col + 5)
              &&  qrcode.isDark(row, col + 6) ) {
            lostPoint += 40;
          }
        }
      }

      for (var col = 0; col < moduleCount; col += 1) {
        for (var row = 0; row < moduleCount - 6; row += 1) {
          if (qrcode.isDark(row, col)
              && !qrcode.isDark(row + 1, col)
              &&  qrcode.isDark(row + 2, col)
              &&  qrcode.isDark(row + 3, col)
              &&  qrcode.isDark(row + 4, col)
              && !qrcode.isDark(row + 5, col)
              &&  qrcode.isDark(row + 6, col) ) {
            lostPoint += 40;
          }
        }
      }

      // LEVEL4

      var darkCount = 0;

      for (var col = 0; col < moduleCount; col += 1) {
        for (var row = 0; row < moduleCount; row += 1) {
          if (qrcode.isDark(row, col) ) {
            darkCount += 1;
          }
        }
      }

      var ratio = Math.abs(100 * darkCount / moduleCount / moduleCount - 50) / 5;
      lostPoint += ratio * 10;

      return lostPoint;
    };

    return _this;
  }();

  //---------------------------------------------------------------------
  // QRMath
  //---------------------------------------------------------------------

  var QRMath = function() {

    var EXP_TABLE = new Array(256);
    var LOG_TABLE = new Array(256);

    // initialize tables
    for (var i = 0; i < 8; i += 1) {
      EXP_TABLE[i] = 1 << i;
    }
    for (var i = 8; i < 256; i += 1) {
      EXP_TABLE[i] = EXP_TABLE[i - 4]
        ^ EXP_TABLE[i - 5]
        ^ EXP_TABLE[i - 6]
        ^ EXP_TABLE[i - 8];
    }
    for (var i = 0; i < 255; i += 1) {
      LOG_TABLE[EXP_TABLE[i] ] = i;
    }

    var _this = {};

    _this.glog = function(n) {

      if (n < 1) {
        throw 'glog(' + n + ')';
      }

      return LOG_TABLE[n];
    };

    _this.gexp = function(n) {

      while (n < 0) {
        n += 255;
      }

      while (n >= 256) {
        n -= 255;
      }

      return EXP_TABLE[n];
    };

    return _this;
  }();

  //---------------------------------------------------------------------
  // qrPolynomial
  //---------------------------------------------------------------------

  function qrPolynomial(num, shift) {

    if (typeof num.length == 'undefined') {
      throw num.length + '/' + shift;
    }

    var _num = function() {
      var offset = 0;
      while (offset < num.length && num[offset] == 0) {
        offset += 1;
      }
      var _num = new Array(num.length - offset + shift);
      for (var i = 0; i < num.length - offset; i += 1) {
        _num[i] = num[i + offset];
      }
      return _num;
    }();

    var _this = {};

    _this.getAt = function(index) {
      return _num[index];
    };

    _this.getLength = function() {
      return _num.length;
    };

    _this.multiply = function(e) {

      var num = new Array(_this.getLength() + e.getLength() - 1);

      for (var i = 0; i < _this.getLength(); i += 1) {
        for (var j = 0; j < e.getLength(); j += 1) {
          num[i + j] ^= QRMath.gexp(QRMath.glog(_this.getAt(i) ) + QRMath.glog(e.getAt(j) ) );
        }
      }

      return qrPolynomial(num, 0);
    };

    _this.mod = function(e) {

      if (_this.getLength() - e.getLength() < 0) {
        return _this;
      }

      var ratio = QRMath.glog(_this.getAt(0) ) - QRMath.glog(e.getAt(0) );

      var num = new Array(_this.getLength() );
      for (var i = 0; i < _this.getLength(); i += 1) {
        num[i] = _this.getAt(i);
      }

      for (var i = 0; i < e.getLength(); i += 1) {
        num[i] ^= QRMath.gexp(QRMath.glog(e.getAt(i) ) + ratio);
      }

      // recursive call
      return qrPolynomial(num, 0).mod(e);
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // QRRSBlock
  //---------------------------------------------------------------------

  var QRRSBlock = function() {

    var RS_BLOCK_TABLE = [

      // L
      // M
      // Q
      // H

      // 1
      [1, 26, 19],
      [1, 26, 16],
      [1, 26, 13],
      [1, 26, 9],

      // 2
      [1, 44, 34],
      [1, 44, 28],
      [1, 44, 22],
      [1, 44, 16],

      // 3
      [1, 70, 55],
      [1, 70, 44],
      [2, 35, 17],
      [2, 35, 13],

      // 4
      [1, 100, 80],
      [2, 50, 32],
      [2, 50, 24],
      [4, 25, 9],

      // 5
      [1, 134, 108],
      [2, 67, 43],
      [2, 33, 15, 2, 34, 16],
      [2, 33, 11, 2, 34, 12],

      // 6
      [2, 86, 68],
      [4, 43, 27],
      [4, 43, 19],
      [4, 43, 15],

      // 7
      [2, 98, 78],
      [4, 49, 31],
      [2, 32, 14, 4, 33, 15],
      [4, 39, 13, 1, 40, 14],

      // 8
      [2, 121, 97],
      [2, 60, 38, 2, 61, 39],
      [4, 40, 18, 2, 41, 19],
      [4, 40, 14, 2, 41, 15],

      // 9
      [2, 146, 116],
      [3, 58, 36, 2, 59, 37],
      [4, 36, 16, 4, 37, 17],
      [4, 36, 12, 4, 37, 13],

      // 10
      [2, 86, 68, 2, 87, 69],
      [4, 69, 43, 1, 70, 44],
      [6, 43, 19, 2, 44, 20],
      [6, 43, 15, 2, 44, 16],

      // 11
      [4, 101, 81],
      [1, 80, 50, 4, 81, 51],
      [4, 50, 22, 4, 51, 23],
      [3, 36, 12, 8, 37, 13],

      // 12
      [2, 116, 92, 2, 117, 93],
      [6, 58, 36, 2, 59, 37],
      [4, 46, 20, 6, 47, 21],
      [7, 42, 14, 4, 43, 15],

      // 13
      [4, 133, 107],
      [8, 59, 37, 1, 60, 38],
      [8, 44, 20, 4, 45, 21],
      [12, 33, 11, 4, 34, 12],

      // 14
      [3, 145, 115, 1, 146, 116],
      [4, 64, 40, 5, 65, 41],
      [11, 36, 16, 5, 37, 17],
      [11, 36, 12, 5, 37, 13],

      // 15
      [5, 109, 87, 1, 110, 88],
      [5, 65, 41, 5, 66, 42],
      [5, 54, 24, 7, 55, 25],
      [11, 36, 12, 7, 37, 13],

      // 16
      [5, 122, 98, 1, 123, 99],
      [7, 73, 45, 3, 74, 46],
      [15, 43, 19, 2, 44, 20],
      [3, 45, 15, 13, 46, 16],

      // 17
      [1, 135, 107, 5, 136, 108],
      [10, 74, 46, 1, 75, 47],
      [1, 50, 22, 15, 51, 23],
      [2, 42, 14, 17, 43, 15],

      // 18
      [5, 150, 120, 1, 151, 121],
      [9, 69, 43, 4, 70, 44],
      [17, 50, 22, 1, 51, 23],
      [2, 42, 14, 19, 43, 15],

      // 19
      [3, 141, 113, 4, 142, 114],
      [3, 70, 44, 11, 71, 45],
      [17, 47, 21, 4, 48, 22],
      [9, 39, 13, 16, 40, 14],

      // 20
      [3, 135, 107, 5, 136, 108],
      [3, 67, 41, 13, 68, 42],
      [15, 54, 24, 5, 55, 25],
      [15, 43, 15, 10, 44, 16],

      // 21
      [4, 144, 116, 4, 145, 117],
      [17, 68, 42],
      [17, 50, 22, 6, 51, 23],
      [19, 46, 16, 6, 47, 17],

      // 22
      [2, 139, 111, 7, 140, 112],
      [17, 74, 46],
      [7, 54, 24, 16, 55, 25],
      [34, 37, 13],

      // 23
      [4, 151, 121, 5, 152, 122],
      [4, 75, 47, 14, 76, 48],
      [11, 54, 24, 14, 55, 25],
      [16, 45, 15, 14, 46, 16],

      // 24
      [6, 147, 117, 4, 148, 118],
      [6, 73, 45, 14, 74, 46],
      [11, 54, 24, 16, 55, 25],
      [30, 46, 16, 2, 47, 17],

      // 25
      [8, 132, 106, 4, 133, 107],
      [8, 75, 47, 13, 76, 48],
      [7, 54, 24, 22, 55, 25],
      [22, 45, 15, 13, 46, 16],

      // 26
      [10, 142, 114, 2, 143, 115],
      [19, 74, 46, 4, 75, 47],
      [28, 50, 22, 6, 51, 23],
      [33, 46, 16, 4, 47, 17],

      // 27
      [8, 152, 122, 4, 153, 123],
      [22, 73, 45, 3, 74, 46],
      [8, 53, 23, 26, 54, 24],
      [12, 45, 15, 28, 46, 16],

      // 28
      [3, 147, 117, 10, 148, 118],
      [3, 73, 45, 23, 74, 46],
      [4, 54, 24, 31, 55, 25],
      [11, 45, 15, 31, 46, 16],

      // 29
      [7, 146, 116, 7, 147, 117],
      [21, 73, 45, 7, 74, 46],
      [1, 53, 23, 37, 54, 24],
      [19, 45, 15, 26, 46, 16],

      // 30
      [5, 145, 115, 10, 146, 116],
      [19, 75, 47, 10, 76, 48],
      [15, 54, 24, 25, 55, 25],
      [23, 45, 15, 25, 46, 16],

      // 31
      [13, 145, 115, 3, 146, 116],
      [2, 74, 46, 29, 75, 47],
      [42, 54, 24, 1, 55, 25],
      [23, 45, 15, 28, 46, 16],

      // 32
      [17, 145, 115],
      [10, 74, 46, 23, 75, 47],
      [10, 54, 24, 35, 55, 25],
      [19, 45, 15, 35, 46, 16],

      // 33
      [17, 145, 115, 1, 146, 116],
      [14, 74, 46, 21, 75, 47],
      [29, 54, 24, 19, 55, 25],
      [11, 45, 15, 46, 46, 16],

      // 34
      [13, 145, 115, 6, 146, 116],
      [14, 74, 46, 23, 75, 47],
      [44, 54, 24, 7, 55, 25],
      [59, 46, 16, 1, 47, 17],

      // 35
      [12, 151, 121, 7, 152, 122],
      [12, 75, 47, 26, 76, 48],
      [39, 54, 24, 14, 55, 25],
      [22, 45, 15, 41, 46, 16],

      // 36
      [6, 151, 121, 14, 152, 122],
      [6, 75, 47, 34, 76, 48],
      [46, 54, 24, 10, 55, 25],
      [2, 45, 15, 64, 46, 16],

      // 37
      [17, 152, 122, 4, 153, 123],
      [29, 74, 46, 14, 75, 47],
      [49, 54, 24, 10, 55, 25],
      [24, 45, 15, 46, 46, 16],

      // 38
      [4, 152, 122, 18, 153, 123],
      [13, 74, 46, 32, 75, 47],
      [48, 54, 24, 14, 55, 25],
      [42, 45, 15, 32, 46, 16],

      // 39
      [20, 147, 117, 4, 148, 118],
      [40, 75, 47, 7, 76, 48],
      [43, 54, 24, 22, 55, 25],
      [10, 45, 15, 67, 46, 16],

      // 40
      [19, 148, 118, 6, 149, 119],
      [18, 75, 47, 31, 76, 48],
      [34, 54, 24, 34, 55, 25],
      [20, 45, 15, 61, 46, 16]
    ];

    var qrRSBlock = function(totalCount, dataCount) {
      var _this = {};
      _this.totalCount = totalCount;
      _this.dataCount = dataCount;
      return _this;
    };

    var _this = {};

    var getRsBlockTable = function(typeNumber, errorCorrectionLevel) {

      switch(errorCorrectionLevel) {
      case QRErrorCorrectionLevel.L :
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 0];
      case QRErrorCorrectionLevel.M :
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 1];
      case QRErrorCorrectionLevel.Q :
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 2];
      case QRErrorCorrectionLevel.H :
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 3];
      default :
        return undefined;
      }
    };

    _this.getRSBlocks = function(typeNumber, errorCorrectionLevel) {

      var rsBlock = getRsBlockTable(typeNumber, errorCorrectionLevel);

      if (typeof rsBlock == 'undefined') {
        throw 'bad rs block @ typeNumber:' + typeNumber +
            '/errorCorrectionLevel:' + errorCorrectionLevel;
      }

      var length = rsBlock.length / 3;

      var list = [];

      for (var i = 0; i < length; i += 1) {

        var count = rsBlock[i * 3 + 0];
        var totalCount = rsBlock[i * 3 + 1];
        var dataCount = rsBlock[i * 3 + 2];

        for (var j = 0; j < count; j += 1) {
          list.push(qrRSBlock(totalCount, dataCount) );
        }
      }

      return list;
    };

    return _this;
  }();

  //---------------------------------------------------------------------
  // qrBitBuffer
  //---------------------------------------------------------------------

  var qrBitBuffer = function() {

    var _buffer = [];
    var _length = 0;

    var _this = {};

    _this.getBuffer = function() {
      return _buffer;
    };

    _this.getAt = function(index) {
      var bufIndex = Math.floor(index / 8);
      return ( (_buffer[bufIndex] >>> (7 - index % 8) ) & 1) == 1;
    };

    _this.put = function(num, length) {
      for (var i = 0; i < length; i += 1) {
        _this.putBit( ( (num >>> (length - i - 1) ) & 1) == 1);
      }
    };

    _this.getLengthInBits = function() {
      return _length;
    };

    _this.putBit = function(bit) {

      var bufIndex = Math.floor(_length / 8);
      if (_buffer.length <= bufIndex) {
        _buffer.push(0);
      }

      if (bit) {
        _buffer[bufIndex] |= (0x80 >>> (_length % 8) );
      }

      _length += 1;
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // qrNumber
  //---------------------------------------------------------------------

  var qrNumber = function(data) {

    var _mode = QRMode.MODE_NUMBER;
    var _data = data;

    var _this = {};

    _this.getMode = function() {
      return _mode;
    };

    _this.getLength = function(buffer) {
      return _data.length;
    };

    _this.write = function(buffer) {

      var data = _data;

      var i = 0;

      while (i + 2 < data.length) {
        buffer.put(strToNum(data.substring(i, i + 3) ), 10);
        i += 3;
      }

      if (i < data.length) {
        if (data.length - i == 1) {
          buffer.put(strToNum(data.substring(i, i + 1) ), 4);
        } else if (data.length - i == 2) {
          buffer.put(strToNum(data.substring(i, i + 2) ), 7);
        }
      }
    };

    var strToNum = function(s) {
      var num = 0;
      for (var i = 0; i < s.length; i += 1) {
        num = num * 10 + chatToNum(s.charAt(i) );
      }
      return num;
    };

    var chatToNum = function(c) {
      if ('0' <= c && c <= '9') {
        return c.charCodeAt(0) - '0'.charCodeAt(0);
      }
      throw 'illegal char :' + c;
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // qrAlphaNum
  //---------------------------------------------------------------------

  var qrAlphaNum = function(data) {

    var _mode = QRMode.MODE_ALPHA_NUM;
    var _data = data;

    var _this = {};

    _this.getMode = function() {
      return _mode;
    };

    _this.getLength = function(buffer) {
      return _data.length;
    };

    _this.write = function(buffer) {

      var s = _data;

      var i = 0;

      while (i + 1 < s.length) {
        buffer.put(
          getCode(s.charAt(i) ) * 45 +
          getCode(s.charAt(i + 1) ), 11);
        i += 2;
      }

      if (i < s.length) {
        buffer.put(getCode(s.charAt(i) ), 6);
      }
    };

    var getCode = function(c) {

      if ('0' <= c && c <= '9') {
        return c.charCodeAt(0) - '0'.charCodeAt(0);
      } else if ('A' <= c && c <= 'Z') {
        return c.charCodeAt(0) - 'A'.charCodeAt(0) + 10;
      } else {
        switch (c) {
        case ' ' : return 36;
        case '$' : return 37;
        case '%' : return 38;
        case '*' : return 39;
        case '+' : return 40;
        case '-' : return 41;
        case '.' : return 42;
        case '/' : return 43;
        case ':' : return 44;
        default :
          throw 'illegal char :' + c;
        }
      }
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // qr8BitByte
  //---------------------------------------------------------------------

  var qr8BitByte = function(data) {

    var _mode = QRMode.MODE_8BIT_BYTE;
    var _data = data;
    var _bytes = qrcode.stringToBytes(data);

    var _this = {};

    _this.getMode = function() {
      return _mode;
    };

    _this.getLength = function(buffer) {
      return _bytes.length;
    };

    _this.write = function(buffer) {
      for (var i = 0; i < _bytes.length; i += 1) {
        buffer.put(_bytes[i], 8);
      }
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // qrKanji
  //---------------------------------------------------------------------

  var qrKanji = function(data) {

    var _mode = QRMode.MODE_KANJI;
    var _data = data;

    var stringToBytes = qrcode.stringToBytesFuncs['SJIS'];
    if (!stringToBytes) {
      throw 'sjis not supported.';
    }
    !function(c, code) {
      // self test for sjis support.
      var test = stringToBytes(c);
      if (test.length != 2 || ( (test[0] << 8) | test[1]) != code) {
        throw 'sjis not supported.';
      }
    }('\u53cb', 0x9746);

    var _bytes = stringToBytes(data);

    var _this = {};

    _this.getMode = function() {
      return _mode;
    };

    _this.getLength = function(buffer) {
      return ~~(_bytes.length / 2);
    };

    _this.write = function(buffer) {

      var data = _bytes;

      var i = 0;

      while (i + 1 < data.length) {

        var c = ( (0xff & data[i]) << 8) | (0xff & data[i + 1]);

        if (0x8140 <= c && c <= 0x9FFC) {
          c -= 0x8140;
        } else if (0xE040 <= c && c <= 0xEBBF) {
          c -= 0xC140;
        } else {
          throw 'illegal char at ' + (i + 1) + '/' + c;
        }

        c = ( (c >>> 8) & 0xff) * 0xC0 + (c & 0xff);

        buffer.put(c, 13);

        i += 2;
      }

      if (i < data.length) {
        throw 'illegal char at ' + (i + 1);
      }
    };

    return _this;
  };

  //=====================================================================
  // GIF Support etc.
  //

  //---------------------------------------------------------------------
  // byteArrayOutputStream
  //---------------------------------------------------------------------

  var byteArrayOutputStream = function() {

    var _bytes = [];

    var _this = {};

    _this.writeByte = function(b) {
      _bytes.push(b & 0xff);
    };

    _this.writeShort = function(i) {
      _this.writeByte(i);
      _this.writeByte(i >>> 8);
    };

    _this.writeBytes = function(b, off, len) {
      off = off || 0;
      len = len || b.length;
      for (var i = 0; i < len; i += 1) {
        _this.writeByte(b[i + off]);
      }
    };

    _this.writeString = function(s) {
      for (var i = 0; i < s.length; i += 1) {
        _this.writeByte(s.charCodeAt(i) );
      }
    };

    _this.toByteArray = function() {
      return _bytes;
    };

    _this.toString = function() {
      var s = '';
      s += '[';
      for (var i = 0; i < _bytes.length; i += 1) {
        if (i > 0) {
          s += ',';
        }
        s += _bytes[i];
      }
      s += ']';
      return s;
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // base64EncodeOutputStream
  //---------------------------------------------------------------------

  var base64EncodeOutputStream = function() {

    var _buffer = 0;
    var _buflen = 0;
    var _length = 0;
    var _base64 = '';

    var _this = {};

    var writeEncoded = function(b) {
      _base64 += String.fromCharCode(encode(b & 0x3f) );
    };

    var encode = function(n) {
      if (n < 0) {
        // error.
      } else if (n < 26) {
        return 0x41 + n;
      } else if (n < 52) {
        return 0x61 + (n - 26);
      } else if (n < 62) {
        return 0x30 + (n - 52);
      } else if (n == 62) {
        return 0x2b;
      } else if (n == 63) {
        return 0x2f;
      }
      throw 'n:' + n;
    };

    _this.writeByte = function(n) {

      _buffer = (_buffer << 8) | (n & 0xff);
      _buflen += 8;
      _length += 1;

      while (_buflen >= 6) {
        writeEncoded(_buffer >>> (_buflen - 6) );
        _buflen -= 6;
      }
    };

    _this.flush = function() {

      if (_buflen > 0) {
        writeEncoded(_buffer << (6 - _buflen) );
        _buffer = 0;
        _buflen = 0;
      }

      if (_length % 3 != 0) {
        // padding
        var padlen = 3 - _length % 3;
        for (var i = 0; i < padlen; i += 1) {
          _base64 += '=';
        }
      }
    };

    _this.toString = function() {
      return _base64;
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // base64DecodeInputStream
  //---------------------------------------------------------------------

  var base64DecodeInputStream = function(str) {

    var _str = str;
    var _pos = 0;
    var _buffer = 0;
    var _buflen = 0;

    var _this = {};

    _this.read = function() {

      while (_buflen < 8) {

        if (_pos >= _str.length) {
          if (_buflen == 0) {
            return -1;
          }
          throw 'unexpected end of file./' + _buflen;
        }

        var c = _str.charAt(_pos);
        _pos += 1;

        if (c == '=') {
          _buflen = 0;
          return -1;
        } else if (c.match(/^\s$/) ) {
          // ignore if whitespace.
          continue;
        }

        _buffer = (_buffer << 6) | decode(c.charCodeAt(0) );
        _buflen += 6;
      }

      var n = (_buffer >>> (_buflen - 8) ) & 0xff;
      _buflen -= 8;
      return n;
    };

    var decode = function(c) {
      if (0x41 <= c && c <= 0x5a) {
        return c - 0x41;
      } else if (0x61 <= c && c <= 0x7a) {
        return c - 0x61 + 26;
      } else if (0x30 <= c && c <= 0x39) {
        return c - 0x30 + 52;
      } else if (c == 0x2b) {
        return 62;
      } else if (c == 0x2f) {
        return 63;
      } else {
        throw 'c:' + c;
      }
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // gifImage (B/W)
  //---------------------------------------------------------------------

  var gifImage = function(width, height) {

    var _width = width;
    var _height = height;
    var _data = new Array(width * height);

    var _this = {};

    _this.setPixel = function(x, y, pixel) {
      _data[y * _width + x] = pixel;
    };

    _this.write = function(out) {

      //---------------------------------
      // GIF Signature

      out.writeString('GIF87a');

      //---------------------------------
      // Screen Descriptor

      out.writeShort(_width);
      out.writeShort(_height);

      out.writeByte(0x80); // 2bit
      out.writeByte(0);
      out.writeByte(0);

      //---------------------------------
      // Global Color Map

      // black
      out.writeByte(0x00);
      out.writeByte(0x00);
      out.writeByte(0x00);

      // white
      out.writeByte(0xff);
      out.writeByte(0xff);
      out.writeByte(0xff);

      //---------------------------------
      // Image Descriptor

      out.writeString(',');
      out.writeShort(0);
      out.writeShort(0);
      out.writeShort(_width);
      out.writeShort(_height);
      out.writeByte(0);

      //---------------------------------
      // Local Color Map

      //---------------------------------
      // Raster Data

      var lzwMinCodeSize = 2;
      var raster = getLZWRaster(lzwMinCodeSize);

      out.writeByte(lzwMinCodeSize);

      var offset = 0;

      while (raster.length - offset > 255) {
        out.writeByte(255);
        out.writeBytes(raster, offset, 255);
        offset += 255;
      }

      out.writeByte(raster.length - offset);
      out.writeBytes(raster, offset, raster.length - offset);
      out.writeByte(0x00);

      //---------------------------------
      // GIF Terminator
      out.writeString(';');
    };

    var bitOutputStream = function(out) {

      var _out = out;
      var _bitLength = 0;
      var _bitBuffer = 0;

      var _this = {};

      _this.write = function(data, length) {

        if ( (data >>> length) != 0) {
          throw 'length over';
        }

        while (_bitLength + length >= 8) {
          _out.writeByte(0xff & ( (data << _bitLength) | _bitBuffer) );
          length -= (8 - _bitLength);
          data >>>= (8 - _bitLength);
          _bitBuffer = 0;
          _bitLength = 0;
        }

        _bitBuffer = (data << _bitLength) | _bitBuffer;
        _bitLength = _bitLength + length;
      };

      _this.flush = function() {
        if (_bitLength > 0) {
          _out.writeByte(_bitBuffer);
        }
      };

      return _this;
    };

    var getLZWRaster = function(lzwMinCodeSize) {

      var clearCode = 1 << lzwMinCodeSize;
      var endCode = (1 << lzwMinCodeSize) + 1;
      var bitLength = lzwMinCodeSize + 1;

      // Setup LZWTable
      var table = lzwTable();

      for (var i = 0; i < clearCode; i += 1) {
        table.add(String.fromCharCode(i) );
      }
      table.add(String.fromCharCode(clearCode) );
      table.add(String.fromCharCode(endCode) );

      var byteOut = byteArrayOutputStream();
      var bitOut = bitOutputStream(byteOut);

      // clear code
      bitOut.write(clearCode, bitLength);

      var dataIndex = 0;

      var s = String.fromCharCode(_data[dataIndex]);
      dataIndex += 1;

      while (dataIndex < _data.length) {

        var c = String.fromCharCode(_data[dataIndex]);
        dataIndex += 1;

        if (table.contains(s + c) ) {

          s = s + c;

        } else {

          bitOut.write(table.indexOf(s), bitLength);

          if (table.size() < 0xfff) {

            if (table.size() == (1 << bitLength) ) {
              bitLength += 1;
            }

            table.add(s + c);
          }

          s = c;
        }
      }

      bitOut.write(table.indexOf(s), bitLength);

      // end code
      bitOut.write(endCode, bitLength);

      bitOut.flush();

      return byteOut.toByteArray();
    };

    var lzwTable = function() {

      var _map = {};
      var _size = 0;

      var _this = {};

      _this.add = function(key) {
        if (_this.contains(key) ) {
          throw 'dup key:' + key;
        }
        _map[key] = _size;
        _size += 1;
      };

      _this.size = function() {
        return _size;
      };

      _this.indexOf = function(key) {
        return _map[key];
      };

      _this.contains = function(key) {
        return typeof _map[key] != 'undefined';
      };

      return _this;
    };

    return _this;
  };

  var createDataURL = function(width, height, getPixel) {
    var gif = gifImage(width, height);
    for (var y = 0; y < height; y += 1) {
      for (var x = 0; x < width; x += 1) {
        gif.setPixel(x, y, getPixel(x, y) );
      }
    }

    var b = byteArrayOutputStream();
    gif.write(b);

    var base64 = base64EncodeOutputStream();
    var bytes = b.toByteArray();
    for (var i = 0; i < bytes.length; i += 1) {
      base64.writeByte(bytes[i]);
    }
    base64.flush();

    return 'data:image/gif;base64,' + base64;
  };

  //---------------------------------------------------------------------
  // returns qrcode function.

  return qrcode;
}();

// multibyte support
!function() {

  qrcode.stringToBytesFuncs['UTF-8'] = function(s) {
    // http://stackoverflow.com/questions/18729405/how-to-convert-utf8-string-to-byte-array
    function toUTF8Array(str) {
      var utf8 = [];
      for (var i=0; i < str.length; i++) {
        var charcode = str.charCodeAt(i);
        if (charcode < 0x80) utf8.push(charcode);
        else if (charcode < 0x800) {
          utf8.push(0xc0 | (charcode >> 6),
              0x80 | (charcode & 0x3f));
        }
        else if (charcode < 0xd800 || charcode >= 0xe000) {
          utf8.push(0xe0 | (charcode >> 12),
              0x80 | ((charcode>>6) & 0x3f),
              0x80 | (charcode & 0x3f));
        }
        // surrogate pair
        else {
          i++;
          // UTF-16 encodes 0x10000-0x10FFFF by
          // subtracting 0x10000 and splitting the
          // 20 bits of 0x0-0xFFFFF into two halves
          charcode = 0x10000 + (((charcode & 0x3ff)<<10)
            | (str.charCodeAt(i) & 0x3ff));
          utf8.push(0xf0 | (charcode >>18),
              0x80 | ((charcode>>12) & 0x3f),
              0x80 | ((charcode>>6) & 0x3f),
              0x80 | (charcode & 0x3f));
        }
      }
      return utf8;
    }
    return toUTF8Array(s);
  };

}();

(function (factory) {
  if (typeof define === 'function' && define.amd) {
      define([], factory);
  } else if (typeof exports === 'object') {
      module.exports = factory();
  }
}(function () {
    return qrcode;
}));

/* ==========================================================================
   CONTROL CENTER — QRCode.encode(text, { ecLevel, type })

   text   the address (or any text) the code holds
   ecLevel  "L" | "M" | "Q" | "H" (default "M"); the old numbers still work:
            1 = L, 0 = M, 3 = Q, 2 = H
   type   1-40 to force a version (the text must fit in it); 0 or left out
          picks the smallest version that fits

   Returns { moduleCount, modules } where modules[row][col] is 1 for a dark
   module. The generator above is Kazuhiko Arase's qrcode-generator 1.4.4
   (MIT licence); this is the only thing the Control Center calls.
   ========================================================================== */

var QRCode = (function () {
  "use strict";

  var LEVELS = { L: "L", M: "M", Q: "Q", H: "H" };
  var NUMBERS = { 1: "L", 0: "M", 3: "Q", 2: "H" };

  function level(value) {
    if (typeof value === "string" && LEVELS[value.toUpperCase()]) return value.toUpperCase();
    return NUMBERS[value] || "M";
  }

  /* Letters outside ASCII (a name with ñ, for one) go in as UTF-8, which is
     what the cameras of today expect. */
  if (qrcode.stringToBytesFuncs && qrcode.stringToBytesFuncs["UTF-8"]) {
    qrcode.stringToBytes = qrcode.stringToBytesFuncs["UTF-8"];
  }

  function encode(text, opts) {
    var options = opts || {};
    var value = String(text === null || text === undefined ? "" : text);
    if (!value) throw new Error("A QR code needs something to encode.");
    var type = Number(options.type) > 0 ? Math.floor(Number(options.type)) : 0;
    var code;
    try {
      code = qrcode(type, level(options.ecLevel === undefined ? "M" : options.ecLevel));
      code.addData(value);
      code.make();
    } catch (e) {
      /* the generator throws plain strings when the text does not fit */
      throw new Error("The QR code could not be made: " + String(e && e.message ? e.message : e));
    }
    var count = code.getModuleCount();
    var modules = [];
    for (var r = 0; r < count; r++) {
      var row = [];
      for (var c = 0; c < count; c++) row.push(code.isDark(r, c) ? 1 : 0);
      modules.push(row);
    }
    return { moduleCount: count, modules: modules };
  }

  return { encode: encode };
})();
return QRCode;
})();

// ===================== EMBEDDED CAPTION FONT OUTLINES (from repo api/_qrfont.js — SIL OFL 1.1) =====================
/* ==========================================================================
   CONTROL CENTER — the letters of the caption under a QR picture

   Space Grotesk Bold, the font of the 2x2 QR badge tool, reduced to the
   glyphs a name and a program need. Outlines are in font units (y up).
   Generated from SpaceGrotesk-Bold.ttf; do not edit by hand.

   Copyright 2020 The Space Grotesk Project Authors
   (https://github.com/floriankarsten/space-grotesk)
   SIL Open Font License, Version 1.1 — https://openfontlicense.org
   ========================================================================== */
var BV2_QRFONT = {
  unitsPerEm: 1000,
  capHeight: 700,
  ascender: 984,
  descender: -292,
  /* glyph: [advance width, "M x y L x y Q x1 y1 x y Z"] */
  glyphs: {"0":[648,"M324 -14L324 -14Q200 -14 125 55Q50 123 50 262L50 262L50 438Q50 573 125 644Q200 714 324 714L324 714Q449 714 524 644Q598 573 598 438L598 438L598 262Q598 123 524 55Q449 -14 324 -14ZM324 100L324 100Q399 100 435 141Q470 182 470 258L470 258L470 444Q470 521 431 561Q391 600 324 600L324 600Q255 600 217 559Q178 518 178 444L178 444L178 258Q178 179 215 140Q251 100 324 100Z"],"1":[452,"M386 0L258 0L258 606L240 606L146 384L12 384L155 700L386 700L386 0Z"],"2":[594,"M550 0L42 0L42 84Q42 157 66 206Q90 254 136 286Q181 317 247 337L247 337L314 358Q351 370 376 388Q401 405 415 430Q428 455 428 487L428 487L428 491Q428 541 394 571Q360 600 301 600L301 600Q243 600 208 569Q172 537 172 478L172 478L172 460L44 460L44 476Q44 552 78 605Q112 658 171 686Q229 714 301 714L301 714Q373 714 431 687Q489 659 523 610Q556 560 556 493L556 493L556 483Q556 416 529 370Q501 323 454 294Q407 264 347 245L347 245L283 225Q240 212 216 197Q192 181 183 163Q173 144 173 118L173 118L173 114L550 114L550 0Z"],"3":[608,"M304 -14L304 -14Q225 -14 164 14Q103 42 69 95Q34 147 34 219L34 219L34 237L162 237L162 223Q162 167 201 134Q240 100 304 100L304 100Q369 100 405 131Q440 162 440 209L440 209L440 219Q440 251 424 271Q408 291 381 301Q354 310 320 310L320 310L180 310L180 450L406 570L406 586L52 586L52 700L548 700L548 530L337 418L337 402L374 402Q421 402 466 383Q510 364 539 325Q568 285 568 222L568 222L568 210Q568 142 535 92Q502 41 443 14Q383 -14 304 -14Z"],"4":[636,"M498 0L370 0L370 142L26 142L26 290L268 700L498 700L498 256L614 256L614 142L498 142L498 0ZM148 272L148 256L370 256L370 618L352 618L148 272Z"],"5":[600,"M303 -14L303 -14Q221 -14 162 15Q102 44 70 97Q38 150 38 220L38 220L38 230L168 230L168 221Q168 171 202 136Q235 100 301 100L301 100Q367 100 403 136Q438 171 438 228L438 228L438 238Q438 294 403 327Q367 360 314 360L314 360Q285 360 266 352Q247 344 235 332Q223 320 215 308L215 308L60 308L60 700L538 700L538 584L188 584L188 413L206 413Q216 426 233 438Q250 450 277 458Q304 466 341 466L341 466Q403 466 454 440Q505 414 536 364Q566 313 566 239L566 239L566 227Q566 153 535 99Q503 45 444 16Q385 -14 303 -14Z"],"6":[618,"M312 -14L312 -14Q232 -14 173 16Q114 46 82 99Q50 152 50 221L50 221L50 460Q50 545 85 602Q119 658 180 686Q240 714 318 714L318 714Q396 714 454 688Q511 662 543 613Q574 564 574 496L574 496L444 496Q444 538 415 569Q386 600 318 600L318 600Q251 600 215 565Q178 530 178 468L178 468L178 396L196 396Q213 416 248 434Q283 452 350 452L350 452Q411 452 463 426Q514 400 546 351Q578 301 578 231L578 231L578 219Q578 150 545 98Q512 45 452 16Q392 -14 312 -14ZM314 100L314 100Q377 100 414 133Q450 166 450 221L450 221L450 229Q450 266 434 293Q417 320 387 335Q356 350 314 350L314 350Q273 350 242 335Q211 320 195 293Q178 266 178 229L178 229L178 221Q178 166 215 133Q251 100 314 100Z"],"7":[554,"M259 0L131 0L131 26Q131 65 137 93Q143 120 163 155L163 155L398 570L398 586L26 586L26 700L530 700L530 548L282 105Q269 82 264 64Q259 46 259 20L259 20L259 0Z"],"8":[600,"M300 -14L300 -14Q220 -14 159 10Q97 34 63 80Q28 125 28 187L28 187L28 199Q28 247 45 279Q62 310 88 328Q113 346 136 353L136 353L136 371Q113 379 90 397Q67 415 53 445Q38 475 38 517L38 517L38 529Q38 584 71 626Q103 667 162 691Q221 714 300 714L300 714Q379 714 438 691Q497 667 530 626Q562 584 562 529L562 529L562 517Q562 475 548 445Q533 415 511 397Q488 379 464 371L464 371L464 353Q488 346 513 328Q538 310 555 279Q572 247 572 199L572 199L572 187Q572 125 538 80Q503 34 442 10Q380 -14 300 -14ZM300 100L300 100Q369 100 407 127Q444 153 444 197L444 197L444 205Q444 249 408 276Q371 302 300 302L300 302Q230 302 193 276Q156 249 156 205L156 205L156 197Q156 153 194 127Q231 100 300 100ZM300 416L300 416Q364 416 399 439Q434 462 434 504L434 504L434 512Q434 554 398 577Q362 600 300 600L300 600Q238 600 202 577Q166 554 166 512L166 512L166 504Q166 462 201 439Q236 416 300 416Z"],"9":[618,"M300 -14L300 -14Q222 -14 165 12Q107 38 76 87Q44 136 44 204L44 204L174 204Q174 162 204 131Q233 100 300 100L300 100Q368 100 404 136Q440 171 440 232L440 232L440 304L422 304Q405 284 371 266Q336 248 268 248L268 248Q208 248 156 274Q104 300 72 350Q40 399 40 469L40 469L40 481Q40 551 73 603Q106 655 166 685Q226 714 306 714L306 714Q386 714 445 684Q504 654 536 601Q568 548 568 479L568 479L568 240Q568 155 534 99Q499 42 439 14Q378 -14 300 -14ZM304 350L304 350Q346 350 377 365Q407 380 424 407Q440 434 440 471L440 471L440 479Q440 535 404 568Q367 600 304 600L304 600Q241 600 205 568Q168 535 168 479L168 479L168 471Q168 434 185 407Q201 380 232 365Q263 350 304 350Z"]," ":[254,""],"!":[298,"M213 230L85 230L85 700L213 700L213 230ZM150 -14L150 -14Q109 -14 82 13Q54 39 54 81L54 81Q54 123 82 150Q109 176 150 176L150 176Q190 176 217 150Q244 123 244 81L244 81Q244 39 217 13Q190 -14 150 -14Z"],"\"":[514,"M128 393L79 393L79 461L118 461Q164 461 164 507L164 507L164 539L147 539Q107 539 81 563Q54 587 54 624L54 624Q54 664 81 689Q107 714 147 714L147 714Q188 714 214 689Q240 663 240 620L240 620L240 505Q240 393 128 393L128 393ZM348 393L299 393L299 461L338 461Q384 461 384 507L384 507L384 539L367 539Q327 539 301 563Q274 587 274 624L274 624Q274 664 301 689Q327 714 367 714L367 714Q408 714 434 689Q460 663 460 620L460 620L460 505Q460 393 348 393L348 393Z"],"#":[636,"M262 0L148 0L148 186L40 186L40 294L148 294L148 406L40 406L40 514L148 514L148 700L262 700L262 514L374 514L374 700L488 700L488 514L596 514L596 406L488 406L488 294L596 294L596 186L488 186L488 0L374 0L374 186L262 186L262 0ZM262 406L262 294L374 294L374 406L262 406Z"],"$":[606,"M309 -14L309 -14Q228 -14 166 15Q104 44 69 98Q34 152 34 228L34 228L34 256L164 256L164 228Q164 165 203 134Q242 102 309 102L309 102Q377 102 411 129Q444 156 444 198L444 198Q444 227 428 245Q412 263 381 275Q350 286 305 296L305 296L282 301Q210 317 159 342Q107 366 80 406Q52 446 52 510L52 510Q52 574 83 620Q113 665 169 690Q224 714 299 714L299 714Q374 714 433 689Q491 663 525 613Q558 562 558 486L558 486L558 456L428 456L428 486Q428 526 413 551Q397 575 368 587Q339 598 299 598L299 598Q239 598 211 576Q182 553 182 514L182 514Q182 488 196 470Q209 452 236 440Q263 428 305 419L305 419L328 414Q403 398 458 373Q513 348 544 307Q574 266 574 202L574 202Q574 138 542 90Q509 41 450 14Q390 -14 309 -14ZM368 -116L248 -116L248 816L368 816L368 -116Z"],"%":[758,"M686 652L148 -13L72 48L610 713L686 652ZM570 -10L570 -10Q494 -10 451 31Q408 71 408 141L408 141L408 148Q408 219 451 260Q494 300 570 300L570 300Q644 300 688 260Q732 219 732 148L732 148L732 141Q732 71 689 31Q646 -10 570 -10ZM570 72L570 72Q599 72 616 90Q632 108 632 137L632 137L632 153Q632 182 616 200Q599 218 570 218L570 218Q541 218 525 200Q508 182 508 153L508 153L508 137Q508 108 525 90Q541 72 570 72ZM188 400L188 400Q112 400 69 441Q26 481 26 551L26 551L26 558Q26 629 69 670Q112 710 188 710L188 710Q262 710 306 670Q350 629 350 558L350 558L350 551Q350 481 307 441Q264 400 188 400ZM188 482L188 482Q217 482 234 500Q250 518 250 547L250 547L250 563Q250 592 234 610Q217 628 188 628L188 628Q159 628 143 610Q126 592 126 563L126 563L126 547Q126 518 143 500Q159 482 188 482Z"],"&":[591,"M485 0L235 0Q173 0 127 23Q80 45 54 88Q28 130 28 189L28 189Q28 232 44 264Q59 296 86 317Q113 338 146 348L146 348L146 362Q96 377 64 414Q32 451 32 512L32 512Q32 573 59 615Q86 657 133 679Q179 700 239 700L239 700L348 700L348 596L262 596Q217 596 188 572Q158 548 158 501L158 501Q158 468 173 447Q187 426 211 416Q234 406 262 406L262 406L359 406L359 496L485 496L485 406L577 406L577 302L485 302L485 0ZM258 104L258 104L359 104L359 302L258 302Q214 302 184 277Q154 252 154 203L154 203Q154 153 186 129Q217 104 258 104Z"],"'":[294,"M128 393L79 393L79 461L118 461Q164 461 164 507L164 507L164 539L147 539Q107 539 81 563Q54 587 54 624L54 624Q54 664 81 689Q107 714 147 714L147 714Q188 714 214 689Q240 663 240 620L240 620L240 505Q240 393 128 393L128 393Z"],"(":[398,"M390 -138L390 -246Q279 -246 203 -207Q127 -168 89 -88Q50 -8 50 116L50 116L50 394Q50 518 89 598Q127 678 203 717Q279 756 390 756L390 756L390 648Q281 648 227 586Q172 523 172 390L172 390L172 120Q172 -13 227 -75Q281 -138 390 -138L390 -138Z"],")":[390,"M0 -246L0 -246L0 -138Q110 -138 164 -75Q218 -13 218 120L218 120L218 390Q218 523 164 586Q110 648 0 648L0 648L0 756Q112 756 188 717Q263 678 302 598Q340 518 340 394L340 394L340 116Q340 -8 302 -88Q263 -168 188 -207Q112 -246 0 -246Z"],"*":[540,"M122 437L44 437L44 511L122 511L194 498L199 511L139 552L84 608L136 660L192 605L233 545L246 550L233 622L233 700L307 700L307 622L294 550L307 545L348 605L404 660L456 608L401 552L341 511L346 498L418 511L496 511L496 437L418 437L346 450L341 437L401 396L456 340L404 288L348 343L307 403L294 398L307 326L307 248L233 248L233 326L246 398L233 403L192 343L136 288L84 340L139 396L199 437L194 450L122 437Z"],"+":[620,"M369 141L251 141L251 293L101 293L101 407L251 407L251 559L369 559L369 407L519 407L519 293L369 293L369 141Z"],",":[294,"M128 -147L79 -147L79 -79L118 -79Q164 -79 164 -33L164 -33L164 -1L147 -1Q107 -1 81 23Q54 47 54 84L54 84Q54 124 81 149Q107 174 147 174L147 174Q188 174 214 149Q240 123 240 80L240 80L240 -35Q240 -147 128 -147L128 -147Z"],"-":[432,"M364 198L68 198L68 312L364 312L364 198Z"],".":[298,"M150 -14L150 -14Q109 -14 82 13Q54 39 54 81L54 81Q54 123 82 150Q109 176 150 176L150 176Q190 176 217 150Q244 123 244 81L244 81Q244 39 217 13Q190 -14 150 -14Z"],"/":[388,"M110 -200L-16 -200L278 700L404 700L110 -200Z"],":":[298,"M150 -14L150 -14Q109 -14 82 13Q54 39 54 81L54 81Q54 123 82 150Q109 176 150 176L150 176Q190 176 217 150Q244 123 244 81L244 81Q244 39 217 13Q190 -14 150 -14ZM150 320L150 320Q109 320 82 347Q54 373 54 415L54 415Q54 457 82 484Q109 510 150 510L150 510Q190 510 217 484Q244 457 244 415L244 415Q244 373 217 347Q190 320 150 320Z"],";":[298,"M150 320L150 320Q109 320 82 347Q54 373 54 415L54 415Q54 457 82 484Q109 510 150 510L150 510Q190 510 217 484Q244 457 244 415L244 415Q244 373 217 347Q190 320 150 320ZM130 -147L81 -147L81 -79L120 -79Q166 -79 166 -33L166 -33L166 -1L149 -1Q109 -1 83 23Q56 47 56 84L56 84Q56 124 83 149Q109 174 149 174L149 174Q190 174 216 149Q242 123 242 80L242 80L242 -35Q242 -147 130 -147L130 -147Z"],"<":[620,"M520 250L520 130L100 272L100 428L520 570L520 450L222 359L222 341L520 250Z"],"=":[620,"M519 380L101 380L101 494L519 494L519 380ZM519 206L101 206L101 320L519 320L519 206Z"],">":[620,"M520 272L100 130L100 250L398 341L398 359L100 450L100 570L520 428L520 272Z"],"?":[578,"M341 230L209 230L209 254Q209 305 230 338Q250 371 296 393L296 393L313 401Q358 422 382 446Q406 470 406 510L406 510Q406 539 392 560Q377 580 351 591Q325 602 290 602L290 602Q254 602 226 590Q197 578 181 554Q164 530 164 494L164 494L164 472L34 472L34 492Q34 561 68 611Q102 661 160 688Q218 714 290 714L290 714Q361 714 417 688Q472 662 504 616Q536 570 536 510L536 510Q536 450 514 412Q492 373 459 350Q425 326 390 309L390 309L373 301Q355 293 348 282Q341 270 341 248L341 248L341 230ZM279 -14L279 -14Q239 -14 212 13Q184 39 184 81L184 81Q184 123 212 150Q239 176 279 176L279 176Q320 176 347 150Q374 123 374 81L374 81Q374 39 347 13Q320 -14 279 -14Z"],"@":[1014,"M740 -200L524 -200Q381 -200 279 -145Q176 -91 121 9Q66 109 66 246L66 246L66 270Q66 407 120 507Q174 606 274 660Q374 714 512 714L512 714L534 714Q660 714 754 662Q848 609 900 515Q952 421 952 296L952 296L952 222Q952 117 909 59Q866 0 780 0L780 0L722 0Q675 0 650 19Q625 38 625 70L625 70L625 72L607 72Q599 51 584 33Q568 15 544 5Q520 -6 483 -6L483 -6Q420 -6 375 28Q329 61 305 117Q280 173 280 242L280 242L280 258Q280 328 304 384Q327 440 371 473Q414 506 473 506L473 506Q510 506 534 497Q558 488 573 473Q588 458 598 440L598 440L616 440L616 500L738 500L738 146Q738 129 745 121Q752 112 769 112L769 112L773 112Q802 112 815 140Q828 167 828 222L828 222L828 294Q828 389 796 458Q763 526 697 563Q631 600 530 600L530 600L516 600Q415 600 342 562Q269 524 230 450Q190 375 190 266L190 266L190 250Q190 141 231 66Q271 -9 348 -47Q424 -86 532 -86L532 -86L740 -86L740 -200ZM509 102L509 102Q558 102 587 140Q616 178 616 244L616 244L616 256Q616 322 587 360Q558 398 509 398L509 398Q460 398 432 360Q404 322 404 256L404 256L404 244Q404 178 432 140Q460 102 509 102Z"],"A":[634,"M154 0L18 0L202 700L432 700L616 0L480 0L442 154L192 154L154 0ZM308 617L223 276L411 276L326 617L308 617Z"],"B":[664,"M410 0L46 0L46 116L138 116L138 584L46 584L46 700L406 700Q470 700 518 679Q565 657 592 618Q618 578 618 523L618 523L618 513Q618 465 600 435Q582 404 558 388Q533 371 511 364L511 364L511 346Q533 340 559 324Q585 307 604 276Q622 245 622 195L622 195L622 185Q622 127 595 86Q568 44 521 22Q473 0 410 0L410 0ZM270 292L270 120L394 120Q437 120 464 141Q490 162 490 201L490 201L490 211Q490 250 464 271Q438 292 394 292L394 292L270 292ZM270 580L270 412L392 412Q433 412 460 433Q486 454 486 491L486 491L486 501Q486 539 460 560Q434 580 392 580L392 580L270 580Z"],"C":[644,"M332 -14L332 -14Q202 -14 126 59Q50 131 50 266L50 266L50 434Q50 569 126 642Q202 714 332 714L332 714Q461 714 532 644Q602 573 602 450L602 450L602 444L472 444L472 454Q472 516 438 556Q403 596 332 596L332 596Q262 596 222 553Q182 510 182 436L182 436L182 264Q182 191 222 148Q262 104 332 104L332 104Q403 104 438 145Q472 185 472 246L472 246L472 264L602 264L602 250Q602 127 532 57Q461 -14 332 -14Z"],"D":[666,"M334 0L46 0L46 116L138 116L138 584L46 584L46 700L334 700Q475 700 549 629Q622 557 622 416L622 416L622 284Q622 143 549 72Q475 0 334 0L334 0ZM270 580L270 120L336 120Q416 120 453 162Q490 204 490 280L490 280L490 420Q490 497 453 539Q416 580 336 580L336 580L270 580Z"],"E":[554,"M522 0L66 0L66 700L516 700L516 580L198 580L198 413L488 413L488 293L198 293L198 120L522 120L522 0Z"],"F":[534,"M198 0L66 0L66 700L506 700L506 580L198 580L198 411L482 411L482 291L198 291L198 0Z"],"G":[662,"M308 -14L308 -14Q236 -14 178 19Q119 51 85 114Q50 176 50 266L50 266L50 434Q50 569 126 642Q202 714 332 714L332 714Q461 714 532 646Q602 577 602 460L602 460L602 456L472 456L472 464Q472 501 457 531Q441 561 410 579Q379 596 332 596L332 596Q262 596 222 553Q182 510 182 436L182 436L182 264Q182 191 222 147Q262 102 334 102L334 102Q406 102 439 140Q472 178 472 236L472 236L472 246L306 246L306 358L602 358L602 0L480 0L480 67L462 67Q455 50 440 31Q424 12 393 -1Q362 -14 308 -14Z"],"H":[656,"M198 0L66 0L66 700L198 700L198 411L458 411L458 700L590 700L590 0L458 0L458 291L198 291L198 0Z"],"I":[264,"M198 0L66 0L66 700L198 700L198 0Z"],"J":[610,"M267 -14L267 -14Q159 -14 96 45Q32 104 32 210L32 210L32 276L164 276L164 210Q164 163 190 137Q216 110 263 110L263 110Q307 110 332 136Q356 162 356 210L356 210L356 580L236 580L236 700L568 700L568 580L488 580L488 210Q488 101 429 44Q370 -14 267 -14Z"],"K":[626,"M198 0L66 0L66 700L198 700L198 422L216 422L443 700L612 700L320 355L622 0L448 0L216 284L198 284L198 0Z"],"L":[542,"M518 0L66 0L66 700L198 700L198 120L518 120L518 0Z"],"M":[882,"M194 0L66 0L66 700L311 700L432 90L450 90L571 700L816 700L816 0L688 0L688 603L670 603L550 0L332 0L212 603L194 603L194 0Z"],"N":[670,"M196 0L66 0L66 700L317 700L456 90L474 90L474 700L604 700L604 0L353 0L214 610L196 610L196 0Z"],"O":[676,"M338 -14L338 -14Q206 -14 128 59Q50 131 50 266L50 266L50 434Q50 569 128 642Q206 714 338 714L338 714Q470 714 548 642Q626 569 626 434L626 434L626 266Q626 131 548 59Q470 -14 338 -14ZM338 104L338 104Q412 104 453 147Q494 190 494 262L494 262L494 438Q494 510 453 553Q412 596 338 596L338 596Q265 596 224 553Q182 510 182 438L182 438L182 262Q182 190 224 147Q265 104 338 104Z"],"P":[604,"M198 0L66 0L66 700L354 700Q420 700 471 674Q521 647 550 599Q578 551 578 485L578 485L578 471Q578 406 549 358Q519 309 469 283Q418 256 354 256L354 256L198 256L198 0ZM198 580L198 376L341 376Q388 376 417 402Q446 428 446 473L446 473L446 483Q446 528 417 554Q388 580 341 580L341 580L198 580Z"],"Q":[676,"M338 -14L338 -14Q206 -14 128 59Q50 131 50 266L50 266L50 434Q50 569 128 642Q206 714 338 714L338 714Q470 714 548 642Q626 569 626 434L626 434L626 266Q626 131 548 59Q470 -14 338 -14ZM338 104L338 104Q412 104 453 147Q494 190 494 262L494 262L494 438Q494 510 453 553Q412 596 338 596L338 596Q265 596 224 553Q182 510 182 438L182 438L182 262Q182 190 224 147Q265 104 338 104ZM489 -180L384 -180Q335 -180 305 -149Q274 -119 274 -68L274 -68L274 0L402 0L402 -48Q402 -78 430 -78L430 -78L489 -78L489 -180Z"],"R":[632,"M198 0L66 0L66 700L370 700Q436 700 485 677Q534 654 561 612Q588 570 588 513L588 513L588 501Q588 438 558 399Q528 360 484 342L484 342L484 324Q524 322 546 297Q568 271 568 229L568 229L568 0L436 0L436 210Q436 234 424 249Q411 264 382 264L382 264L198 264L198 0ZM198 580L198 384L356 384Q403 384 430 410Q456 435 456 477L456 477L456 487Q456 529 430 555Q404 580 356 580L356 580L198 580Z"],"S":[606,"M309 -14L309 -14Q228 -14 166 15Q104 44 69 98Q34 152 34 228L34 228L34 256L164 256L164 228Q164 165 203 134Q242 102 309 102L309 102Q377 102 411 129Q444 156 444 198L444 198Q444 227 428 245Q411 263 380 275Q348 286 303 296L303 296L280 301Q208 317 157 342Q105 366 78 406Q50 446 50 510L50 510Q50 574 81 620Q111 665 167 690Q222 714 297 714L297 714Q372 714 431 689Q489 663 523 613Q556 562 556 486L556 486L556 456L426 456L426 486Q426 526 411 551Q395 575 366 587Q337 598 297 598L297 598Q237 598 209 576Q180 553 180 514L180 514Q180 488 194 470Q207 452 234 440Q261 428 303 419L303 419L326 414Q401 398 457 373Q512 348 543 307Q574 266 574 202L574 202Q574 138 542 90Q509 41 450 14Q390 -14 309 -14Z"],"T":[588,"M360 0L228 0L228 580L24 580L24 700L564 700L564 580L360 580L360 0Z"],"U":[672,"M336 -14L336 -14Q250 -14 189 18Q127 49 95 108Q62 166 62 246L62 246L62 700L194 700L194 242Q194 178 231 141Q267 104 336 104L336 104Q405 104 442 141Q478 178 478 242L478 242L478 700L610 700L610 246Q610 166 578 108Q545 49 484 18Q422 -14 336 -14Z"],"V":[618,"M422 0L196 0L18 700L154 700L302 85L316 85L464 700L600 700L422 0Z"],"W":[898,"M350 0L122 0L30 700L161 700L229 92L247 92L335 700L563 700L651 92L669 92L737 700L868 700L776 0L548 0L458 622L440 622L350 0Z"],"X":[644,"M172 0L22 0L227 353L24 700L174 700L313 447L331 447L470 700L620 700L417 353L622 0L472 0L331 259L313 259L172 0Z"],"Y":[624,"M378 0L246 0L246 241L8 700L155 700L303 400L321 400L469 700L616 700L378 241L378 0Z"],"Z":[576,"M532 0L46 0L46 168L392 566L392 582L56 582L56 700L530 700L530 532L184 134L184 118L532 118L532 0Z"],"[":[358,"M342 -246L172 -246Q127 -246 99 -217Q70 -189 70 -144L70 -144L70 654Q70 699 99 728Q127 756 172 756L172 756L342 756L342 648L219 648Q192 648 192 618L192 618L192 -108Q192 -138 219 -138L219 -138L342 -138L342 -246Z"],"\\":[388,"M404 -200L278 -200L-16 700L110 700L404 -200Z"],"]":[358,"M186 -246L16 -246L16 -138L139 -138Q166 -138 166 -108L166 -108L166 618Q166 648 139 648L139 648L16 648L16 756L186 756Q231 756 260 728Q288 699 288 654L288 654L288 -144Q288 -189 260 -217Q231 -246 186 -246L186 -246Z"],"^":[620,"M210 424L70 424L216 700L404 700L550 424L410 424L319 620L301 620L210 424Z"],"_":[620,"M555 -162L65 -162L65 -48L555 -48L555 -162Z"],"`":[296,"M256 552L146 552L40 700L182 700L256 552Z"],"a":[578,"M224 -14L224 -14Q171 -14 129 5Q87 23 63 59Q38 94 38 145L38 145Q38 196 63 231Q87 265 131 283Q174 300 230 300L230 300L366 300L366 328Q366 363 344 386Q322 408 274 408L274 408Q227 408 204 387Q181 365 174 331L174 331L58 370Q70 408 97 440Q123 471 168 491Q212 510 276 510L276 510Q374 510 431 461Q488 412 488 319L488 319L488 134Q488 104 516 104L516 104L556 104L556 0L472 0Q435 0 411 18Q387 36 387 66L387 66L387 67L368 67Q364 55 350 36Q336 16 306 1Q276 -14 224 -14ZM246 88L246 88Q299 88 333 118Q366 147 366 196L366 196L366 206L239 206Q204 206 184 191Q164 176 164 149L164 149Q164 122 185 105Q206 88 246 88Z"],"b":[638,"M368 -14L368 -14Q301 -14 265 9Q229 32 212 60L212 60L194 60L194 0L70 0L70 700L196 700L196 439L214 439Q225 457 244 473Q262 489 293 500Q323 510 368 510L368 510Q428 510 479 481Q530 451 561 394Q592 337 592 256L592 256L592 240Q592 159 561 102Q530 45 479 16Q428 -14 368 -14ZM330 96L330 96Q388 96 427 134Q466 171 466 243L466 243L466 253Q466 325 428 363Q389 400 330 400L330 400Q272 400 233 363Q194 325 194 253L194 253L194 243Q194 171 233 134Q272 96 330 96Z"],"c":[586,"M303 -14L303 -14Q231 -14 173 16Q114 46 80 103Q46 160 46 241L46 241L46 255Q46 336 80 393Q114 450 173 480Q231 510 303 510L303 510Q374 510 425 485Q476 460 508 417Q539 373 549 318L549 318L427 292Q423 322 409 346Q395 370 370 384Q344 398 306 398L306 398Q268 398 238 382Q207 365 190 333Q172 300 172 253L172 253L172 243Q172 196 190 164Q207 131 238 115Q268 98 306 98L306 98Q363 98 393 128Q422 157 430 205L430 205L552 176Q539 123 508 80Q476 36 425 11Q374 -14 303 -14Z"],"d":[638,"M270 -14L270 -14Q211 -14 160 16Q108 45 77 102Q46 159 46 240L46 240L46 256Q46 337 77 394Q108 451 159 481Q210 510 270 510L270 510Q315 510 346 500Q376 489 395 473Q414 457 424 439L424 439L442 439L442 700L568 700L568 0L444 0L444 60L426 60Q409 32 374 9Q338 -14 270 -14ZM308 96L308 96Q366 96 405 134Q444 171 444 243L444 243L444 253Q444 325 406 363Q367 400 308 400L308 400Q250 400 211 363Q172 325 172 253L172 253L172 243Q172 171 211 134Q250 96 308 96Z"],"e":[577,"M296 -14L296 -14Q222 -14 166 18Q109 49 78 107Q46 164 46 242L46 242L46 254Q46 332 77 390Q108 447 164 479Q220 510 294 510L294 510Q367 510 421 478Q475 445 505 388Q535 330 535 254L535 254L535 211L174 211Q176 160 212 128Q248 96 300 96L300 96Q353 96 378 119Q403 142 416 170L416 170L519 116Q505 90 479 60Q452 29 408 8Q364 -14 296 -14ZM175 305L175 305L407 305Q403 348 373 374Q342 400 293 400L293 400Q242 400 212 374Q182 348 175 305Z"],"f":[436,"M278 0L152 0L152 392L26 392L26 496L152 496L152 588Q152 639 183 670Q213 700 262 700L262 700L392 700L392 596L306 596Q278 596 278 566L278 566L278 496L408 496L408 392L278 392L278 0Z"],"g":[638,"M46 246L46 246L46 262Q46 340 77 396Q108 451 160 481Q211 510 272 510L272 510Q340 510 375 486Q410 462 426 436L426 436L444 436L444 496L568 496L568 -88Q568 -139 538 -169Q508 -200 458 -200L458 -200L126 -200L126 -90L414 -90Q442 -90 442 -60L442 -60L442 69L424 69Q414 53 396 37Q378 20 348 9Q318 -2 272 -2L272 -2Q211 -2 160 28Q108 57 77 113Q46 168 46 246ZM308 108L308 108Q366 108 405 145Q444 182 444 249L444 249L444 259Q444 327 406 364Q367 400 308 400L308 400Q250 400 211 364Q172 327 172 259L172 259L172 249Q172 182 211 145Q250 108 308 108Z"],"h":[616,"M196 0L70 0L70 700L196 700L196 435L214 435Q222 451 239 467Q256 483 285 494Q313 504 357 504L357 504Q415 504 459 478Q502 451 526 405Q550 358 550 296L550 296L550 0L424 0L424 286Q424 342 397 370Q369 398 318 398L318 398Q260 398 228 360Q196 321 196 252L196 252L196 0Z"],"i":[266,"M196 0L70 0L70 496L196 496L196 0ZM133 554L133 554Q99 554 76 576Q52 598 52 634L52 634Q52 670 76 692Q99 714 133 714L133 714Q168 714 191 692Q214 670 214 634L214 634Q214 598 191 576Q168 554 133 554Z"],"j":[268,"M88 -200L-22 -200L-22 -92L44 -92Q72 -92 72 -62L72 -62L72 496L198 496L198 -88Q198 -139 168 -169Q138 -200 88 -200L88 -200ZM135 554L135 554Q101 554 78 576Q54 598 54 634L54 634Q54 670 78 692Q101 714 135 714L135 714Q170 714 193 692Q216 670 216 634L216 634Q216 598 193 576Q170 554 135 554Z"],"k":[564,"M196 0L70 0L70 700L196 700L196 313L214 313L378 496L542 496L313 256L550 0L388 0L214 197L196 197L196 0Z"],"l":[266,"M196 0L70 0L70 700L196 700L196 0Z"],"m":[854,"M196 0L70 0L70 496L194 496L194 442L212 442Q225 467 255 486Q285 504 334 504L334 504Q387 504 419 484Q451 463 468 430L468 430L486 430Q503 462 534 483Q565 504 622 504L622 504Q668 504 706 485Q743 465 766 426Q788 386 788 326L788 326L788 0L662 0L662 317Q662 358 641 379Q620 399 582 399L582 399Q539 399 516 372Q492 344 492 293L492 293L492 0L366 0L366 317Q366 358 345 379Q324 399 286 399L286 399Q243 399 220 372Q196 344 196 293L196 293L196 0Z"],"n":[616,"M196 0L70 0L70 496L194 496L194 431L212 431Q224 457 257 481Q290 504 357 504L357 504Q415 504 459 478Q502 451 526 405Q550 358 550 296L550 296L550 0L424 0L424 286Q424 342 397 370Q369 398 318 398L318 398Q260 398 228 360Q196 321 196 252L196 252L196 0Z"],"o":[612,"M306 -14L306 -14Q232 -14 173 16Q114 46 80 103Q46 160 46 240L46 240L46 256Q46 336 80 393Q114 450 173 480Q232 510 306 510L306 510Q380 510 439 480Q498 450 532 393Q566 336 566 256L566 256L566 240Q566 160 532 103Q498 46 439 16Q380 -14 306 -14ZM306 98L306 98Q364 98 402 136Q440 173 440 243L440 243L440 253Q440 323 403 361Q365 398 306 398L306 398Q248 398 210 361Q172 323 172 253L172 253L172 243Q172 173 210 136Q248 98 306 98Z"],"p":[638,"M196 -200L70 -200L70 496L194 496L194 436L212 436Q229 465 265 488Q301 510 368 510L368 510Q428 510 479 481Q530 451 561 394Q592 337 592 256L592 256L592 240Q592 159 561 102Q530 45 479 16Q428 -14 368 -14L368 -14Q323 -14 293 -3Q262 7 244 24Q225 40 214 57L214 57L196 57L196 -200ZM330 96L330 96Q389 96 428 134Q466 171 466 243L466 243L466 253Q466 325 427 363Q388 400 330 400L330 400Q272 400 233 363Q194 325 194 253L194 253L194 243Q194 171 233 134Q272 96 330 96Z"],"q":[638,"M568 -200L442 -200L442 57L424 57Q414 40 395 24Q376 7 346 -3Q315 -14 270 -14L270 -14Q210 -14 159 16Q108 45 77 102Q46 159 46 240L46 240L46 256Q46 337 77 394Q108 451 160 481Q211 510 270 510L270 510Q338 510 374 488Q409 465 426 436L426 436L444 436L444 496L568 496L568 -200ZM308 96L308 96Q367 96 406 134Q444 171 444 243L444 243L444 253Q444 325 405 363Q366 400 308 400L308 400Q250 400 211 363Q172 325 172 253L172 253L172 243Q172 171 211 134Q250 96 308 96Z"],"r":[396,"M196 0L70 0L70 496L194 496L194 440L212 440Q223 470 249 484Q274 498 308 498L308 498L368 498L368 386L306 386Q258 386 227 361Q196 335 196 282L196 282L196 0Z"],"s":[524,"M276 -14L276 -14Q179 -14 117 28Q55 70 42 148L42 148L158 178Q165 143 182 123Q198 103 223 95Q247 86 276 86L276 86Q320 86 341 102Q362 117 362 140L362 140Q362 163 342 176Q322 188 278 196L278 196L250 201Q198 211 155 229Q112 246 86 277Q60 308 60 357L60 357Q60 431 114 471Q168 510 256 510L256 510Q339 510 394 473Q449 436 466 376L466 376L349 340Q341 378 317 394Q292 410 256 410L256 410Q220 410 201 398Q182 385 182 363L182 363Q182 339 202 328Q222 316 256 310L256 310L284 305Q340 295 386 279Q431 262 458 232Q484 201 484 149L484 149Q484 71 428 29Q371 -14 276 -14Z"],"t":[456,"M400 0L260 0Q211 0 181 31Q150 61 150 112L150 112L150 392L26 392L26 496L150 496L150 650L276 650L276 496L412 496L412 392L276 392L276 134Q276 104 304 104L304 104L400 104L400 0Z"],"u":[616,"M259 -8L259 -8Q201 -8 158 19Q114 45 90 92Q66 139 66 200L66 200L66 496L192 496L192 210Q192 154 220 126Q247 98 298 98L298 98Q356 98 388 137Q420 175 420 244L420 244L420 496L546 496L546 0L422 0L422 65L404 65Q392 40 359 16Q326 -8 259 -8Z"],"v":[548,"M374 0L174 0L16 496L150 496L265 92L283 92L398 496L532 496L374 0Z"],"w":[784,"M319 0L110 0L40 496L165 496L209 85L227 85L291 496L493 496L557 85L575 85L619 496L744 496L674 0L465 0L401 411L383 411L319 0Z"],"x":[592,"M174 0L26 0L206 250L28 496L174 496L287 331L305 331L418 496L564 496L386 250L566 0L418 0L305 167L287 167L174 0Z"],"y":[616,"M436 -200L124 -200L124 -90L394 -90Q422 -90 422 -60L422 -60L422 65L404 65Q396 48 379 31Q362 14 333 3Q304 -8 259 -8L259 -8Q201 -8 158 19Q114 45 90 92Q66 139 66 200L66 200L66 496L192 496L192 210Q192 154 220 126Q247 98 298 98L298 98Q356 98 388 137Q420 175 420 244L420 244L420 496L546 496L546 -88Q546 -139 516 -169Q486 -200 436 -200L436 -200Z"],"z":[518,"M470 0L52 0L52 150L324 376L324 392L62 392L62 496L462 496L462 346L190 120L190 104L470 104L470 0Z"],"{":[466,"M450 -246L280 -246Q235 -246 207 -217Q178 -189 178 -144L178 -144L178 166Q178 195 151 195L151 195L36 195L36 315L151 315Q178 315 178 344L178 344L178 654Q178 699 207 728Q235 756 280 756L280 756L450 756L450 648L327 648Q300 648 300 618L300 618L300 344Q300 310 279 287Q257 264 222 264L222 264L206 264L206 246L222 246Q257 246 279 223Q300 200 300 166L300 166L300 -108Q300 -138 327 -138L327 -138L450 -138L450 -246Z"],"|":[258,"M192 -246L66 -246L66 806L192 806L192 -246Z"],"}":[466,"M186 -246L16 -246L16 -138L139 -138Q166 -138 166 -108L166 -108L166 166Q166 200 188 223Q209 246 244 246L244 246L260 246L260 264L244 264Q209 264 188 287Q166 310 166 344L166 344L166 618Q166 648 139 648L139 648L16 648L16 756L186 756Q231 756 260 728Q288 699 288 654L288 654L288 344Q288 315 315 315L315 315L430 315L430 195L315 195Q288 195 288 166L288 166L288 -144Q288 -189 260 -217Q231 -246 186 -246L186 -246Z"],"~":[620,"M192 296L113 237L43 330L163 420Q183 436 206 447Q228 457 257 457L257 457Q286 457 306 446Q325 434 338 416L338 416Q352 397 360 389Q368 381 381 381L381 381Q393 381 404 388Q414 394 427 404L427 404L506 463L576 370L456 280Q436 264 414 254Q391 243 362 243L362 243Q333 243 314 255Q294 266 281 284L281 284Q267 304 260 312Q252 319 238 319L238 319Q226 319 216 313Q205 306 192 296L192 296Z"],"Ñ":[670,"M196 0L66 0L66 700L317 700L456 90L474 90L474 700L604 700L604 0L353 0L214 610L196 610L196 0ZM234 768L217 746L153 797L185 840Q203 864 224 877Q244 890 272 890L272 890Q296 890 311 883Q326 876 343 862L343 862Q353 854 364 846Q374 837 389 837L389 837Q405 837 415 847Q425 857 434 868L434 868L451 890L515 839L483 796Q465 772 445 759Q424 746 396 746L396 746Q372 746 357 753Q342 760 325 774L325 774Q315 782 305 791Q294 799 279 799L279 799Q263 799 253 789Q243 779 234 768L234 768Z"],"ñ":[616,"M196 0L70 0L70 496L194 496L194 431L212 431Q224 457 257 481Q290 504 357 504L357 504Q415 504 459 478Q502 451 526 405Q550 358 550 296L550 296L550 0L424 0L424 286Q424 342 397 370Q369 398 318 398L318 398Q260 398 228 360Q196 321 196 252L196 252L196 0ZM207 566L191 542L122 586L155 643Q170 669 192 681Q213 692 238 692L238 692Q260 692 277 684Q293 675 309 661L309 661Q318 653 329 645Q339 637 352 637L352 637Q367 637 377 647Q386 657 393 668L393 668L409 692L478 648L445 591Q430 566 409 554Q388 542 362 542L362 542Q340 542 324 551Q307 559 291 573L291 573Q282 581 272 589Q262 597 248 597L248 597Q233 597 224 587Q215 577 207 566L207 566Z"],"Á":[634,"M154 0L18 0L202 700L432 700L616 0L480 0L442 154L192 154L154 0ZM308 617L223 276L411 276L326 617L308 617ZM351 758L239 758L309 888L455 888L351 758Z"],"É":[554,"M522 0L66 0L66 700L516 700L516 580L198 580L198 413L488 413L488 293L198 293L198 120L522 120L522 0ZM330 758L218 758L288 888L434 888L330 758Z"],"Í":[264,"M198 0L66 0L66 700L198 700L198 0ZM166 758L54 758L124 888L270 888L166 758Z"],"Ó":[676,"M338 -14L338 -14Q206 -14 128 59Q50 131 50 266L50 266L50 434Q50 569 128 642Q206 714 338 714L338 714Q470 714 548 642Q626 569 626 434L626 434L626 266Q626 131 548 59Q470 -14 338 -14ZM338 104L338 104Q412 104 453 147Q494 190 494 262L494 262L494 438Q494 510 453 553Q412 596 338 596L338 596Q265 596 224 553Q182 510 182 438L182 438L182 262Q182 190 224 147Q265 104 338 104ZM372 758L260 758L330 888L476 888L372 758Z"],"Ú":[672,"M336 -14L336 -14Q250 -14 189 18Q127 49 95 108Q62 166 62 246L62 246L62 700L194 700L194 242Q194 178 231 141Q267 104 336 104L336 104Q405 104 442 141Q478 178 478 242L478 242L478 700L610 700L610 246Q610 166 578 108Q545 49 484 18Q422 -14 336 -14ZM370 758L258 758L328 888L474 888L370 758Z"],"Ü":[672,"M336 -14L336 -14Q250 -14 189 18Q127 49 95 108Q62 166 62 246L62 246L62 700L194 700L194 242Q194 178 231 141Q267 104 336 104L336 104Q405 104 442 141Q478 178 478 242L478 242L478 700L610 700L610 246Q610 166 578 108Q545 49 484 18Q422 -14 336 -14ZM447 754L447 754Q413 754 390 776Q366 797 366 834L366 834Q366 871 390 893Q413 914 447 914L447 914Q482 914 505 893Q528 871 528 834L528 834Q528 797 505 776Q482 754 447 754ZM225 754L225 754Q191 754 168 776Q144 797 144 834L144 834Q144 871 168 893Q191 914 225 914L225 914Q260 914 283 893Q306 871 306 834L306 834Q306 797 283 776Q260 754 225 754Z"],"Ö":[676,"M338 -14L338 -14Q206 -14 128 59Q50 131 50 266L50 266L50 434Q50 569 128 642Q206 714 338 714L338 714Q470 714 548 642Q626 569 626 434L626 434L626 266Q626 131 548 59Q470 -14 338 -14ZM338 104L338 104Q412 104 453 147Q494 190 494 262L494 262L494 438Q494 510 453 553Q412 596 338 596L338 596Q265 596 224 553Q182 510 182 438L182 438L182 262Q182 190 224 147Q265 104 338 104ZM449 754L449 754Q415 754 392 776Q368 797 368 834L368 834Q368 871 392 893Q415 914 449 914L449 914Q484 914 507 893Q530 871 530 834L530 834Q530 797 507 776Q484 754 449 754ZM227 754L227 754Q193 754 170 776Q146 797 146 834L146 834Q146 871 170 893Q193 914 227 914L227 914Q262 914 285 893Q308 871 308 834L308 834Q308 797 285 776Q262 754 227 754Z"],"Ä":[634,"M154 0L18 0L202 700L432 700L616 0L480 0L442 154L192 154L154 0ZM308 617L223 276L411 276L326 617L308 617ZM428 754L428 754Q394 754 371 776Q347 797 347 834L347 834Q347 871 371 893Q394 914 428 914L428 914Q463 914 486 893Q509 871 509 834L509 834Q509 797 486 776Q463 754 428 754ZM206 754L206 754Q172 754 149 776Q125 797 125 834L125 834Q125 871 149 893Q172 914 206 914L206 914Q241 914 264 893Q287 871 287 834L287 834Q287 797 264 776Q241 754 206 754Z"],"À":[634,"M154 0L18 0L202 700L432 700L616 0L480 0L442 154L192 154L154 0ZM308 617L223 276L411 276L326 617L308 617ZM395 758L283 758L179 888L325 888L395 758Z"],"Â":[634,"M154 0L18 0L202 700L432 700L616 0L480 0L442 154L192 154L154 0ZM308 617L223 276L411 276L326 617L308 617ZM259 758L125 758L239 888L395 888L509 758L375 758L326 824L308 824L259 758Z"],"Ç":[644,"M332 -14L332 -14Q202 -14 126 59Q50 131 50 266L50 266L50 434Q50 569 126 642Q202 714 332 714L332 714Q461 714 532 644Q602 573 602 450L602 450L602 444L472 444L472 454Q472 516 438 556Q403 596 332 596L332 596Q262 596 222 553Q182 510 182 436L182 436L182 264Q182 191 222 148Q262 104 332 104L332 104Q403 104 438 145Q472 185 472 246L472 246L472 264L602 264L602 250Q602 127 532 57Q461 -14 332 -14ZM332 -214L332 -214Q300 -214 270 -208Q239 -202 217 -195L217 -195L237 -120Q256 -126 278 -131Q299 -136 326 -136L326 -136Q346 -136 359 -129Q372 -122 372 -107L372 -107Q372 -93 361 -86Q349 -80 323 -80L323 -80L285 -80L292 20L378 20L374 -39Q412 -39 439 -60Q465 -81 465 -122L465 -122Q465 -154 446 -174Q427 -195 397 -204Q366 -214 332 -214Z"],"È":[554,"M522 0L66 0L66 700L516 700L516 580L198 580L198 413L488 413L488 293L198 293L198 120L522 120L522 0ZM374 758L262 758L158 888L304 888L374 758Z"],"Ê":[554,"M522 0L66 0L66 700L516 700L516 580L198 580L198 413L488 413L488 293L198 293L198 120L522 120L522 0ZM238 758L104 758L218 888L374 888L488 758L354 758L305 824L287 824L238 758Z"],"Ë":[554,"M522 0L66 0L66 700L516 700L516 580L198 580L198 413L488 413L488 293L198 293L198 120L522 120L522 0ZM407 754L407 754Q373 754 350 776Q326 797 326 834L326 834Q326 871 350 893Q373 914 407 914L407 914Q442 914 465 893Q488 871 488 834L488 834Q488 797 465 776Q442 754 407 754ZM185 754L185 754Q151 754 128 776Q104 797 104 834L104 834Q104 871 128 893Q151 914 185 914L185 914Q220 914 243 893Q266 871 266 834L266 834Q266 797 243 776Q220 754 185 754Z"],"Î":[264,"M198 0L66 0L66 700L198 700L198 0ZM74 758L-60 758L54 888L210 888L324 758L190 758L141 824L123 824L74 758Z"],"Ï":[264,"M198 0L66 0L66 700L198 700L198 0ZM243 754L243 754Q209 754 186 776Q162 797 162 834L162 834Q162 871 186 893Q209 914 243 914L243 914Q278 914 301 893Q324 871 324 834L324 834Q324 797 301 776Q278 754 243 754ZM21 754L21 754Q-13 754 -36 776Q-60 797 -60 834L-60 834Q-60 871 -36 893Q-13 914 21 914L21 914Q56 914 79 893Q102 871 102 834L102 834Q102 797 79 776Q56 754 21 754Z"],"Ô":[676,"M338 -14L338 -14Q206 -14 128 59Q50 131 50 266L50 266L50 434Q50 569 128 642Q206 714 338 714L338 714Q470 714 548 642Q626 569 626 434L626 434L626 266Q626 131 548 59Q470 -14 338 -14ZM338 104L338 104Q412 104 453 147Q494 190 494 262L494 262L494 438Q494 510 453 553Q412 596 338 596L338 596Q265 596 224 553Q182 510 182 438L182 438L182 262Q182 190 224 147Q265 104 338 104ZM280 758L146 758L260 888L416 888L530 758L396 758L347 824L329 824L280 758Z"],"Û":[672,"M336 -14L336 -14Q250 -14 189 18Q127 49 95 108Q62 166 62 246L62 246L62 700L194 700L194 242Q194 178 231 141Q267 104 336 104L336 104Q405 104 442 141Q478 178 478 242L478 242L478 700L610 700L610 246Q610 166 578 108Q545 49 484 18Q422 -14 336 -14ZM278 758L144 758L258 888L414 888L528 758L394 758L345 824L327 824L278 758Z"],"Ù":[672,"M336 -14L336 -14Q250 -14 189 18Q127 49 95 108Q62 166 62 246L62 246L62 700L194 700L194 242Q194 178 231 141Q267 104 336 104L336 104Q405 104 442 141Q478 178 478 242L478 242L478 700L610 700L610 246Q610 166 578 108Q545 49 484 18Q422 -14 336 -14ZM414 758L302 758L198 888L344 888L414 758Z"],"á":[578,"M224 -14L224 -14Q171 -14 129 5Q87 23 63 59Q38 94 38 145L38 145Q38 196 63 231Q87 265 131 283Q174 300 230 300L230 300L366 300L366 328Q366 363 344 386Q322 408 274 408L274 408Q227 408 204 387Q181 365 174 331L174 331L58 370Q70 408 97 440Q123 471 168 491Q212 510 276 510L276 510Q374 510 431 461Q488 412 488 319L488 319L488 134Q488 104 516 104L516 104L556 104L556 0L472 0Q435 0 411 18Q387 36 387 66L387 66L387 67L368 67Q364 55 350 36Q336 16 306 1Q276 -14 224 -14ZM246 88L246 88Q299 88 333 118Q366 147 366 196L366 196L366 206L239 206Q204 206 184 191Q164 176 164 149L164 149Q164 122 185 105Q206 88 246 88ZM315 552L205 552L279 700L421 700L315 552Z"],"é":[577,"M296 -14L296 -14Q222 -14 166 18Q109 49 78 107Q46 164 46 242L46 242L46 254Q46 332 77 390Q108 447 164 479Q220 510 294 510L294 510Q367 510 421 478Q475 445 505 388Q535 330 535 254L535 254L535 211L174 211Q176 160 212 128Q248 96 300 96L300 96Q353 96 378 119Q403 142 416 170L416 170L519 116Q505 90 479 60Q452 29 408 8Q364 -14 296 -14ZM175 305L175 305L407 305Q403 348 373 374Q342 400 293 400L293 400Q242 400 212 374Q182 348 175 305ZM328 552L218 552L292 700L434 700L328 552Z"],"í":[266,"M196 0L70 0L70 496L196 496L196 0ZM167 552L57 552L131 700L273 700L167 552Z"],"ó":[612,"M306 -14L306 -14Q232 -14 173 16Q114 46 80 103Q46 160 46 240L46 240L46 256Q46 336 80 393Q114 450 173 480Q232 510 306 510L306 510Q380 510 439 480Q498 450 532 393Q566 336 566 256L566 256L566 240Q566 160 532 103Q498 46 439 16Q380 -14 306 -14ZM306 98L306 98Q364 98 402 136Q440 173 440 243L440 243L440 253Q440 323 403 361Q365 398 306 398L306 398Q248 398 210 361Q172 323 172 253L172 253L172 243Q172 173 210 136Q248 98 306 98ZM340 552L230 552L304 700L446 700L340 552Z"],"ú":[616,"M259 -8L259 -8Q201 -8 158 19Q114 45 90 92Q66 139 66 200L66 200L66 496L192 496L192 210Q192 154 220 126Q247 98 298 98L298 98Q356 98 388 137Q420 175 420 244L420 244L420 496L546 496L546 0L422 0L422 65L404 65Q392 40 359 16Q326 -8 259 -8ZM340 552L230 552L304 700L446 700L340 552Z"],"ü":[616,"M259 -8L259 -8Q201 -8 158 19Q114 45 90 92Q66 139 66 200L66 200L66 496L192 496L192 210Q192 154 220 126Q247 98 298 98L298 98Q356 98 388 137Q420 175 420 244L420 244L420 496L546 496L546 0L422 0L422 65L404 65Q392 40 359 16Q326 -8 259 -8ZM409 550L409 550Q375 550 352 572Q328 593 328 630L328 630Q328 667 352 689Q375 710 409 710L409 710Q444 710 467 689Q490 667 490 630L490 630Q490 593 467 572Q444 550 409 550ZM203 550L203 550Q169 550 146 572Q122 593 122 630L122 630Q122 667 146 689Q169 710 203 710L203 710Q238 710 261 689Q284 667 284 630L284 630Q284 593 261 572Q238 550 203 550Z"],"ö":[612,"M306 -14L306 -14Q232 -14 173 16Q114 46 80 103Q46 160 46 240L46 240L46 256Q46 336 80 393Q114 450 173 480Q232 510 306 510L306 510Q380 510 439 480Q498 450 532 393Q566 336 566 256L566 256L566 240Q566 160 532 103Q498 46 439 16Q380 -14 306 -14ZM306 98L306 98Q364 98 402 136Q440 173 440 243L440 243L440 253Q440 323 403 361Q365 398 306 398L306 398Q248 398 210 361Q172 323 172 253L172 253L172 243Q172 173 210 136Q248 98 306 98ZM409 550L409 550Q375 550 352 572Q328 593 328 630L328 630Q328 667 352 689Q375 710 409 710L409 710Q444 710 467 689Q490 667 490 630L490 630Q490 593 467 572Q444 550 409 550ZM203 550L203 550Q169 550 146 572Q122 593 122 630L122 630Q122 667 146 689Q169 710 203 710L203 710Q238 710 261 689Q284 667 284 630L284 630Q284 593 261 572Q238 550 203 550Z"],"ä":[578,"M224 -14L224 -14Q171 -14 129 5Q87 23 63 59Q38 94 38 145L38 145Q38 196 63 231Q87 265 131 283Q174 300 230 300L230 300L366 300L366 328Q366 363 344 386Q322 408 274 408L274 408Q227 408 204 387Q181 365 174 331L174 331L58 370Q70 408 97 440Q123 471 168 491Q212 510 276 510L276 510Q374 510 431 461Q488 412 488 319L488 319L488 134Q488 104 516 104L516 104L556 104L556 0L472 0Q435 0 411 18Q387 36 387 66L387 66L387 67L368 67Q364 55 350 36Q336 16 306 1Q276 -14 224 -14ZM246 88L246 88Q299 88 333 118Q366 147 366 196L366 196L366 206L239 206Q204 206 184 191Q164 176 164 149L164 149Q164 122 185 105Q206 88 246 88ZM384 550L384 550Q350 550 327 572Q303 593 303 630L303 630Q303 667 327 689Q350 710 384 710L384 710Q419 710 442 689Q465 667 465 630L465 630Q465 593 442 572Q419 550 384 550ZM178 550L178 550Q144 550 121 572Q97 593 97 630L97 630Q97 667 121 689Q144 710 178 710L178 710Q213 710 236 689Q259 667 259 630L259 630Q259 593 236 572Q213 550 178 550Z"],"à":[578,"M224 -14L224 -14Q171 -14 129 5Q87 23 63 59Q38 94 38 145L38 145Q38 196 63 231Q87 265 131 283Q174 300 230 300L230 300L366 300L366 328Q366 363 344 386Q322 408 274 408L274 408Q227 408 204 387Q181 365 174 331L174 331L58 370Q70 408 97 440Q123 471 168 491Q212 510 276 510L276 510Q374 510 431 461Q488 412 488 319L488 319L488 134Q488 104 516 104L516 104L556 104L556 0L472 0Q435 0 411 18Q387 36 387 66L387 66L387 67L368 67Q364 55 350 36Q336 16 306 1Q276 -14 224 -14ZM246 88L246 88Q299 88 333 118Q366 147 366 196L366 196L366 206L239 206Q204 206 184 191Q164 176 164 149L164 149Q164 122 185 105Q206 88 246 88ZM357 552L247 552L141 700L283 700L357 552Z"],"â":[578,"M224 -14L224 -14Q171 -14 129 5Q87 23 63 59Q38 94 38 145L38 145Q38 196 63 231Q87 265 131 283Q174 300 230 300L230 300L366 300L366 328Q366 363 344 386Q322 408 274 408L274 408Q227 408 204 387Q181 365 174 331L174 331L58 370Q70 408 97 440Q123 471 168 491Q212 510 276 510L276 510Q374 510 431 461Q488 412 488 319L488 319L488 134Q488 104 516 104L516 104L556 104L556 0L472 0Q435 0 411 18Q387 36 387 66L387 66L387 67L368 67Q364 55 350 36Q336 16 306 1Q276 -14 224 -14ZM246 88L246 88Q299 88 333 118Q366 147 366 196L366 196L366 206L239 206Q204 206 184 191Q164 176 164 149L164 149Q164 122 185 105Q206 88 246 88ZM216 552L89 552L206 700L356 700L473 552L346 552L290 626L272 626L216 552Z"],"ç":[586,"M303 -14L303 -14Q231 -14 173 16Q114 46 80 103Q46 160 46 241L46 241L46 255Q46 336 80 393Q114 450 173 480Q231 510 303 510L303 510Q374 510 425 485Q476 460 508 417Q539 373 549 318L549 318L427 292Q423 322 409 346Q395 370 370 384Q344 398 306 398L306 398Q268 398 238 382Q207 365 190 333Q172 300 172 253L172 253L172 243Q172 196 190 164Q207 131 238 115Q268 98 306 98L306 98Q363 98 393 128Q422 157 430 205L430 205L552 176Q539 123 508 80Q476 36 425 11Q374 -14 303 -14ZM303 -214L303 -214Q271 -214 241 -208Q210 -202 188 -195L188 -195L208 -120Q227 -126 249 -131Q270 -136 297 -136L297 -136Q317 -136 330 -129Q343 -122 343 -107L343 -107Q343 -93 332 -86Q320 -80 294 -80L294 -80L256 -80L263 20L349 20L345 -39Q383 -39 410 -60Q436 -81 436 -122L436 -122Q436 -154 417 -174Q398 -195 368 -204Q337 -214 303 -214Z"],"è":[577,"M296 -14L296 -14Q222 -14 166 18Q109 49 78 107Q46 164 46 242L46 242L46 254Q46 332 77 390Q108 447 164 479Q220 510 294 510L294 510Q367 510 421 478Q475 445 505 388Q535 330 535 254L535 254L535 211L174 211Q176 160 212 128Q248 96 300 96L300 96Q353 96 378 119Q403 142 416 170L416 170L519 116Q505 90 479 60Q452 29 408 8Q364 -14 296 -14ZM175 305L175 305L407 305Q403 348 373 374Q342 400 293 400L293 400Q242 400 212 374Q182 348 175 305ZM370 552L260 552L154 700L296 700L370 552Z"],"ê":[577,"M296 -14L296 -14Q222 -14 166 18Q109 49 78 107Q46 164 46 242L46 242L46 254Q46 332 77 390Q108 447 164 479Q220 510 294 510L294 510Q367 510 421 478Q475 445 505 388Q535 330 535 254L535 254L535 211L174 211Q176 160 212 128Q248 96 300 96L300 96Q353 96 378 119Q403 142 416 170L416 170L519 116Q505 90 479 60Q452 29 408 8Q364 -14 296 -14ZM175 305L175 305L407 305Q403 348 373 374Q342 400 293 400L293 400Q242 400 212 374Q182 348 175 305ZM229 552L102 552L219 700L369 700L486 552L359 552L303 626L285 626L229 552Z"],"ë":[577,"M296 -14L296 -14Q222 -14 166 18Q109 49 78 107Q46 164 46 242L46 242L46 254Q46 332 77 390Q108 447 164 479Q220 510 294 510L294 510Q367 510 421 478Q475 445 505 388Q535 330 535 254L535 254L535 211L174 211Q176 160 212 128Q248 96 300 96L300 96Q353 96 378 119Q403 142 416 170L416 170L519 116Q505 90 479 60Q452 29 408 8Q364 -14 296 -14ZM175 305L175 305L407 305Q403 348 373 374Q342 400 293 400L293 400Q242 400 212 374Q182 348 175 305ZM397 550L397 550Q363 550 340 572Q316 593 316 630L316 630Q316 667 340 689Q363 710 397 710L397 710Q432 710 455 689Q478 667 478 630L478 630Q478 593 455 572Q432 550 397 550ZM191 550L191 550Q157 550 134 572Q110 593 110 630L110 630Q110 667 134 689Q157 710 191 710L191 710Q226 710 249 689Q272 667 272 630L272 630Q272 593 249 572Q226 550 191 550Z"],"î":[266,"M196 0L70 0L70 496L196 496L196 0ZM68 552L-59 552L58 700L208 700L325 552L198 552L142 626L124 626L68 552Z"],"ï":[266,"M196 0L70 0L70 496L196 496L196 0ZM236 550L236 550Q202 550 179 572Q155 593 155 630L155 630Q155 667 179 689Q202 710 236 710L236 710Q271 710 294 689Q317 667 317 630L317 630Q317 593 294 572Q271 550 236 550ZM30 550L30 550Q-4 550 -27 572Q-51 593 -51 630L-51 630Q-51 667 -27 689Q-4 710 30 710L30 710Q65 710 88 689Q111 667 111 630L111 630Q111 593 88 572Q65 550 30 550Z"],"ô":[612,"M306 -14L306 -14Q232 -14 173 16Q114 46 80 103Q46 160 46 240L46 240L46 256Q46 336 80 393Q114 450 173 480Q232 510 306 510L306 510Q380 510 439 480Q498 450 532 393Q566 336 566 256L566 256L566 240Q566 160 532 103Q498 46 439 16Q380 -14 306 -14ZM306 98L306 98Q364 98 402 136Q440 173 440 243L440 243L440 253Q440 323 403 361Q365 398 306 398L306 398Q248 398 210 361Q172 323 172 253L172 253L172 243Q172 173 210 136Q248 98 306 98ZM241 552L114 552L231 700L381 700L498 552L371 552L315 626L297 626L241 552Z"],"û":[616,"M259 -8L259 -8Q201 -8 158 19Q114 45 90 92Q66 139 66 200L66 200L66 496L192 496L192 210Q192 154 220 126Q247 98 298 98L298 98Q356 98 388 137Q420 175 420 244L420 244L420 496L546 496L546 0L422 0L422 65L404 65Q392 40 359 16Q326 -8 259 -8ZM241 552L114 552L231 700L381 700L498 552L371 552L315 626L297 626L241 552Z"],"ù":[616,"M259 -8L259 -8Q201 -8 158 19Q114 45 90 92Q66 139 66 200L66 200L66 496L192 496L192 210Q192 154 220 126Q247 98 298 98L298 98Q356 98 388 137Q420 175 420 244L420 244L420 496L546 496L546 0L422 0L422 65L404 65Q392 40 359 16Q326 -8 259 -8ZM382 552L272 552L166 700L308 700L382 552Z"],"’":[294,"M128 393L79 393L79 461L118 461Q164 461 164 507L164 507L164 539L147 539Q107 539 81 563Q54 587 54 624L54 624Q54 664 81 689Q107 714 147 714L147 714Q188 714 214 689Q240 663 240 620L240 620L240 505Q240 393 128 393L128 393Z"],"‘":[294,"M166 714L215 714L215 646L176 646Q130 646 130 600L130 600L130 568L147 568Q187 568 214 544Q240 520 240 483L240 483Q240 443 214 418Q187 393 147 393L147 393Q106 393 80 419Q54 444 54 487L54 487L54 602Q54 714 166 714L166 714Z"],"“":[514,"M386 714L435 714L435 646L396 646Q350 646 350 600L350 600L350 568L367 568Q407 568 434 544Q460 520 460 483L460 483Q460 443 434 418Q407 393 367 393L367 393Q326 393 300 419Q274 444 274 487L274 487L274 602Q274 714 386 714L386 714ZM166 714L215 714L215 646L176 646Q130 646 130 600L130 600L130 568L147 568Q187 568 214 544Q240 520 240 483L240 483Q240 443 214 418Q187 393 147 393L147 393Q106 393 80 419Q54 444 54 487L54 487L54 602Q54 714 166 714L166 714Z"],"”":[514,"M128 393L79 393L79 461L118 461Q164 461 164 507L164 507L164 539L147 539Q107 539 81 563Q54 587 54 624L54 624Q54 664 81 689Q107 714 147 714L147 714Q188 714 214 689Q240 663 240 620L240 620L240 505Q240 393 128 393L128 393ZM348 393L299 393L299 461L338 461Q384 461 384 507L384 507L384 539L367 539Q327 539 301 563Q274 587 274 624L274 624Q274 664 301 689Q327 714 367 714L367 714Q408 714 434 689Q460 663 460 620L460 620L460 505Q460 393 348 393L348 393Z"],"–":[584,"M516 198L68 198L68 312L516 312L516 198Z"],"—":[888,"M820 198L68 198L68 312L820 312L820 198Z"],"…":[798,"M150 -14L150 -14Q109 -14 82 13Q54 39 54 81L54 81Q54 123 82 150Q109 176 150 176L150 176Q190 176 217 150Q244 123 244 81L244 81Q244 39 217 13Q190 -14 150 -14ZM400 -14L400 -14Q359 -14 332 13Q304 39 304 81L304 81Q304 123 332 150Q359 176 400 176L400 176Q440 176 467 150Q494 123 494 81L494 81Q494 39 467 13Q440 -14 400 -14ZM650 -14L650 -14Q609 -14 582 13Q554 39 554 81L554 81Q554 123 582 150Q609 176 650 176L650 176Q690 176 717 150Q744 123 744 81L744 81Q744 39 717 13Q690 -14 650 -14Z"],"•":[400,"M200 111L200 111Q160 111 128 130Q95 149 76 182Q56 215 56 256L56 256Q56 296 75 329Q93 361 126 380Q159 399 200 399L200 399Q242 399 275 381Q307 362 326 330Q344 297 344 255L344 255Q344 213 325 181Q305 148 272 130Q239 111 200 111Z"]},
  /* pair: kerning in font units */
  kerning: {"24":-16,"27":-10,"29":-4,"31":-18,"41":-38,"47":-42,"51":-18,"52":-8,"57":-12,"61":-4,"62":-4,"67":-16,"70":-4,"71":-10,"72":-4,"74":-46,"76":-4,"87":-10,"97":-20,"AC":-6,"AG":-6,"AO":-6,"AQ":-6,"AT":-64,"AU":-10,"AV":-46,"AW":-18,"AY":-72,"A ":-12,"A-":-8,"A'":-64,"AÓ":-6,"AÚ":-10,"AÜ":-10,"AÖ":-6,"AÇ":-6,"AÔ":-6,"AÛ":-10,"AÙ":-10,"BA":-6,"BT":-12,"BV":-6,"BX":-16,"BY":-14,"BÁ":-6,"BÄ":-6,"BÀ":-6,"BÂ":-6,"CA":-8,"CT":-14,"CV":-8,"CX":-12,"CY":-18,"CZ":-6,"CÁ":-8,"CÄ":-8,"CÀ":-8,"CÂ":-8,"DA":-6,"DB":-22,"DD":-22,"DT":-28,"DV":-14,"DW":-6,"DX":-24,"DY":-28,"DZ":-12,"D.":-18,"D,":-18,"DÁ":-6,"DÄ":-6,"DÀ":-6,"DÂ":-6,"FA":-44,"FC":-6,"FG":-6,"FO":-6,"FQ":-6,"F.":-74,"F,":-74,"FÁ":-44,"FÓ":-6,"FÖ":-6,"FÄ":-44,"FÀ":-44,"FÂ":-44,"FÇ":-6,"FÔ":-6,"GT":-32,"GV":-20,"GW":-6,"GY":-34,"G'":-10,"JA":-38,"JC":-18,"JG":-18,"JJ":-36,"JO":-18,"JQ":-18,"J.":-64,"J,":-64,"J-":-54,"JÁ":-38,"JÓ":-18,"JÖ":-18,"JÄ":-38,"JÀ":-38,"JÂ":-38,"JÇ":-18,"JÔ":-18,"KC":-30,"KG":-30,"KO":-30,"KQ":-30,"KS":-8,"K-":-38,"KÓ":-30,"KÖ":-30,"KÇ":-30,"KÔ":-30,"LC":-24,"LG":-24,"LO":-24,"LQ":-24,"LT":-96,"LU":-20,"LV":-70,"LW":-12,"LY":-114,"L ":-30,"L-":-36,"L'":-104,"LÓ":-24,"LÚ":-20,"LÜ":-20,"LÖ":-24,"LÇ":-24,"LÔ":-24,"LÛ":-20,"LÙ":-20,"OA":-6,"OB":-22,"OD":-22,"OT":-28,"OV":-14,"OW":-6,"OX":-24,"OY":-28,"OZ":-12,"O.":-18,"O,":-18,"OÁ":-6,"OÄ":-6,"OÀ":-6,"OÂ":-6,"PA":-54,"PB":-4,"PD":-4,"PJ":-40,"PT":-2,"PV":-4,"PX":-22,"PY":-8,"PZ":-18,"P.":-98,"P,":-98,"P-":-30,"PÁ":-54,"PÄ":-54,"PÀ":-54,"PÂ":-54,"QA":-6,"QB":-22,"QD":-22,"QT":-28,"QV":-14,"QW":-6,"QX":-24,"QY":-28,"QZ":-12,"Q.":-18,"Q,":-18,"QÁ":-6,"QÄ":-6,"QÀ":-6,"QÂ":-6,"RT":-12,"RV":-12,"RY":-18,"SB":-4,"SD":-4,"ST":-22,"SV":-10,"SX":-14,"SY":-22,"TA":-64,"TC":-28,"TG":-28,"TJ":-88,"TO":-28,"TQ":-28,"TS":-12,"T ":-30,"T.":-96,"T,":-96,"T-":-76,"TÁ":-64,"TÓ":-28,"TÖ":-28,"TÄ":-64,"TÀ":-64,"TÂ":-64,"TÇ":-28,"TÔ":-28,"UA":-10,"U.":-14,"U,":-14,"UÁ":-10,"UÄ":-10,"UÀ":-10,"UÂ":-10,"VA":-46,"VC":-14,"VG":-14,"VO":-14,"VQ":-14,"VS":-8,"V ":-12,"V.":-66,"V,":-66,"V-":-36,"VÁ":-46,"VÓ":-14,"VÖ":-14,"VÄ":-46,"VÀ":-46,"VÂ":-46,"VÇ":-14,"VÔ":-14,"WA":-18,"WC":-6,"WG":-6,"WO":-6,"WQ":-6,"W ":-6,"W.":-38,"W,":-38,"W-":-10,"WÁ":-18,"WÓ":-6,"WÖ":-6,"WÄ":-18,"WÀ":-18,"WÂ":-18,"WÇ":-6,"WÔ":-6,"XC":-24,"XG":-24,"XJ":-8,"XO":-24,"XQ":-24,"XS":-12,"X-":-40,"XÓ":-24,"XÖ":-24,"XÇ":-24,"XÔ":-24,"YA":-72,"YC":-28,"YG":-28,"YJ":-104,"YO":-28,"YQ":-28,"YS":-20,"Y ":-10,"Y.":-110,"Y,":-110,"Y-":-98,"YÁ":-72,"YÓ":-28,"YÖ":-28,"YÄ":-72,"YÀ":-72,"YÂ":-72,"YÇ":-28,"YÔ":-28,"ZC":-12,"ZG":-12,"ZO":-12,"ZQ":-12,"Z-":-36,"ZÓ":-12,"ZÖ":-12,"ZÇ":-12,"ZÔ":-12,"07":-20,"0.":-12,"0,":-12,"4'":-40,"6.":-2,"6,":-2,"7.":-68,"7,":-68,"7-":-42,"9.":-10,"9,":-10," A":-12," T":-30," V":-12," W":-6," Y":-10," .":-30," ,":-30," -":-26," Á":-12," Ä":-12," À":-12," Â":-12,".C":-18,".G":-18,".O":-18,".Q":-18,".T":-96,".U":-14,".V":-66,".W":-38,".Y":-110,".0":-12,".1":-52,".6":-10,".7":-34,".9":-2,". ":-30,".Ó":-18,".Ú":-14,".Ü":-14,".Ö":-18,".Ç":-18,".Ô":-18,".Û":-14,".Ù":-14,",C":-18,",G":-18,",O":-18,",Q":-18,",T":-96,",U":-14,",V":-66,",W":-38,",Y":-110,",0":-12,",1":-52,",6":-10,",7":-34,",9":-2,", ":-30,",Ó":-18,",Ú":-14,",Ü":-14,",Ö":-18,",Ç":-18,",Ô":-18,",Û":-14,",Ù":-14,"-A":-8,"-T":-76,"-V":-36,"-W":-10,"-X":-40,"-Y":-98,"-Z":-16,"-7":-44,"- ":-26,"-Á":-8,"-Ä":-8,"-À":-8,"-Â":-8,"'A":-64,"'J":-78,"'4":-42,"'Á":-64,"'Ä":-64,"'À":-64,"'Â":-64,"ÁC":-6,"ÁG":-6,"ÁO":-6,"ÁQ":-6,"ÁT":-64,"ÁU":-10,"ÁV":-46,"ÁW":-18,"ÁY":-72,"Á ":-12,"Á-":-8,"Á'":-64,"ÁÓ":-6,"ÁÚ":-10,"ÁÜ":-10,"ÁÖ":-6,"ÁÇ":-6,"ÁÔ":-6,"ÁÛ":-10,"ÁÙ":-10,"ÓA":-6,"ÓB":-22,"ÓD":-22,"ÓT":-28,"ÓV":-14,"ÓW":-6,"ÓX":-24,"ÓY":-28,"ÓZ":-12,"Ó.":-18,"Ó,":-18,"ÓÁ":-6,"ÓÄ":-6,"ÓÀ":-6,"ÓÂ":-6,"ÚA":-10,"Ú.":-14,"Ú,":-14,"ÚÁ":-10,"ÚÄ":-10,"ÚÀ":-10,"ÚÂ":-10,"ÜA":-10,"Ü.":-14,"Ü,":-14,"ÜÁ":-10,"ÜÄ":-10,"ÜÀ":-10,"ÜÂ":-10,"ÖA":-6,"ÖB":-22,"ÖD":-22,"ÖT":-28,"ÖV":-14,"ÖW":-6,"ÖX":-24,"ÖY":-28,"ÖZ":-12,"Ö.":-18,"Ö,":-18,"ÖÁ":-6,"ÖÄ":-6,"ÖÀ":-6,"ÖÂ":-6,"ÄC":-6,"ÄG":-6,"ÄO":-6,"ÄQ":-6,"ÄT":-64,"ÄU":-10,"ÄV":-46,"ÄW":-18,"ÄY":-72,"Ä ":-12,"Ä-":-8,"Ä'":-64,"ÄÓ":-6,"ÄÚ":-10,"ÄÜ":-10,"ÄÖ":-6,"ÄÇ":-6,"ÄÔ":-6,"ÄÛ":-10,"ÄÙ":-10,"ÀC":-6,"ÀG":-6,"ÀO":-6,"ÀQ":-6,"ÀT":-64,"ÀU":-10,"ÀV":-46,"ÀW":-18,"ÀY":-72,"À ":-12,"À-":-8,"À'":-64,"ÀÓ":-6,"ÀÚ":-10,"ÀÜ":-10,"ÀÖ":-6,"ÀÇ":-6,"ÀÔ":-6,"ÀÛ":-10,"ÀÙ":-10,"ÂC":-6,"ÂG":-6,"ÂO":-6,"ÂQ":-6,"ÂT":-64,"ÂU":-10,"ÂV":-46,"ÂW":-18,"ÂY":-72,"Â ":-12,"Â-":-8,"Â'":-64,"ÂÓ":-6,"ÂÚ":-10,"ÂÜ":-10,"ÂÖ":-6,"ÂÇ":-6,"ÂÔ":-6,"ÂÛ":-10,"ÂÙ":-10,"ÇA":-8,"ÇT":-14,"ÇV":-8,"ÇX":-12,"ÇY":-18,"ÇZ":-6,"ÇÁ":-8,"ÇÄ":-8,"ÇÀ":-8,"ÇÂ":-8,"ÎÎ":140,"ÎÏ":140,"ÏÎ":140,"ÏÏ":140,"ÔA":-6,"ÔB":-22,"ÔD":-22,"ÔT":-28,"ÔV":-14,"ÔW":-6,"ÔX":-24,"ÔY":-28,"ÔZ":-12,"Ô.":-18,"Ô,":-18,"ÔÁ":-6,"ÔÄ":-6,"ÔÀ":-6,"ÔÂ":-6,"ÛA":-10,"Û.":-14,"Û,":-14,"ÛÁ":-10,"ÛÄ":-10,"ÛÀ":-10,"ÛÂ":-10,"ÙA":-10,"Ù.":-14,"Ù,":-14,"ÙÁ":-10,"ÙÄ":-10,"ÙÀ":-10,"ÙÂ":-10}
};

// ===================== FILE: 01_util_sheets.js =====================
// ======================================================================
// 01. UTILITIES, V2-ONLY WRITE GUARDS, READ-ONLY EXTERNAL READERS
// ======================================================================

function text(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return isFinite(v) ? String(v) : "";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (Object.prototype.toString.call(v) === "[object Date]") return isNaN(v.getTime()) ? "" : Utilities.formatDate(v, CFG.TZ, "yyyy-MM-dd");
  return String(v).replace(/\uFEFF/g, "").trim();
}
function up(v) { return text(v).toUpperCase().replace(/\s+/g, " ").trim(); }
function normEmail(v) { return text(v).toLowerCase().replace(/\s+/g, ""); }
function isEmail(v) { return CFG.EMAIL_RE.test(normEmail(v)); }
function isSharedEmail(e) { return !!SHARED_EMAILS[normEmail(e)]; }
function normHead(v) { return up(v); }
function hkey(v) { return up(v).replace(/[^A-Z0-9]/g, ""); }
function cleanOneLine(v) { return String(v === null || v === undefined ? "" : v).replace(/[\t\r\n]+/g, " ").replace(/\s+/g, " ").trim(); }
function escapeRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
function escXml(s) {
  return String(s === null || s === undefined ? "" : s)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function escHtmlJs(s) {
  return String(s === null || s === undefined ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function unescHtml(s) {
  return text(s)
    .replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&nbsp;/gi, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}
function colLetter(idx0) {
  var out = "", n = Number(idx0) + 1;
  while (n > 0) { var r = (n - 1) % 26; out = String.fromCharCode(65 + r) + out; n = Math.floor((n - 1) / 26); }
  return out;
}
function colIndexFromRef(ref) {
  var m = /^([A-Za-z]+)/.exec(String(ref || ""));
  if (!m) return 0;
  var s = m[1].toUpperCase(), n = 0;
  for (var i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
  return n - 1;
}
function nowStamp() { return Utilities.formatDate(new Date(), CFG.TZ, "yyyy-MM-dd HH:mm"); }
function nowFull() { return Utilities.formatDate(new Date(), CFG.TZ, "yyyy-MM-dd HH:mm:ss"); }

// LAHAT NG SULATAN SA GS AY DITO SA V2 WORKBOOK LANG (`1xaW06...`).
// Gagamit ng `openById(V2_SS_ID)` (hindi `getActiveSpreadsheet()`!) para gumana
// kahit galing sa Web App `doPost` kung saan walang active sheet!
function v2Book() { return SpreadsheetApp.openById(CFG.V2_SS_ID); }

function assertOwnTab(sh) {
  if (!sh) throw new Error("Missing tab in the V2 workbook — click Setup Tabs first.");
  if (String(sh.getParent().getId()) !== String(CFG.V2_SS_ID)) {
    throw new Error('SAFETY STOP: Tried to write outside the V2 workbook ("' + sh.getName() + '"). Blocked by assertOwnTab.');
  }
  return sh;
}
function v2Sheet(name, createMissing) {
  var ss = v2Book();
  var sh = ss.getSheetByName(name);
  if (!sh && createMissing) {
    sh = ss.insertSheet(name);
    var sp = specForTab(name);
    if (sp && sp.headers.length) {
      sh.getRange(1, 1, 1, sp.headers.length).setValues([sp.headers.slice()]);
      sh.getRange(1, 1, 1, sp.headers.length).setFontWeight("bold").setBackground("#e8eaf6");
      sh.setFrozenRows(1);
    }
  }
  return sh ? assertOwnTab(sh) : null;
}
function specForTab(name) {
  for (var i = 0; i < TABS_SPEC.length; i++) if (TABS_SPEC[i].name === name) return TABS_SPEC[i];
  return null;
}

// External read ONLY — `openById` + `getRange().getDisplayValues()` (ignores basic filter hidden rows!).
// Walang IMPORTRANGE at walang anumang `.set*` calls dito. `linkCols` = columns where links may be richText/HYPERLINK.
function readExtValues(ssId, tabName, widthCols, linkCols) {
  var extSs = SpreadsheetApp.openById(text(ssId)); // READ-ONLY ACCESS ONLY
  var sh = extSs.getSheetByName(tabName);
  if (!sh) {
    var tabs = extSs.getSheets().map(function (s) { return s.getName(); });
    throw new Error('No tab named "' + tabName + '" in external spreadsheet ' + ssId + ' (' + extSs.getName() + '). Available tabs there: ' + tabs.join(", "));
  }
  var lastR = sh.getLastRow();
  var w = widthCols || Math.max(1, sh.getLastColumn());
  w = Math.min(Math.max(1, w), sh.getMaxColumns());
  if (lastR < 1) return { ssName: extSs.getName(), ssId: text(ssId), tabName: tabName, headers: [], rows: [], allRows: [], lastRow: 0 };
  var vals = sh.getRange(1, 1, lastR, w).getDisplayValues();
  if (linkCols && linkCols.length) {
    for (var lc = 0; lc < linkCols.length; lc++) {
      var c = linkCols[lc];
      if (c < 0 || c >= w) continue;
      var colRng = sh.getRange(1, c + 1, lastR, 1);
      var fmls = colRng.getFormulas();
      var rts = colRng.getRichTextValues();
      for (var r = 0; r < lastR; r++) vals[r][c] = extractUrlCell(vals[r][c], fmls[r][0], rts[r][0]);
    }
  }
  return { ssName: extSs.getName(), ssId: text(ssId), tabName: tabName, headers: vals[0] || [], rows: vals.slice(1), allRows: vals, lastRow: lastR };
}

function extractUrlCell(displayVal, formula, richText) {
  if (richText && typeof richText.getLinkUrl === "function") {
    try {
      var whole = richText.getLinkUrl();
      if (whole) return String(whole).trim();
      if (typeof richText.getRuns === "function") {
        var runs = richText.getRuns();
        for (var i = 0; i < runs.length; i++) { var u = runs[i].getLinkUrl && runs[i].getLinkUrl(); if (u) return String(u).trim(); }
      }
    } catch (e) {}
  }
  if (formula) {
    var m = String(formula).match(/HYPERLINK\(\s*"([^"]+)"/i);
    if (m && m[1]) return m[1].trim();
  }
  return text(displayVal);
}

// V2 tab reader (`@` plain text formatting applied muna sa textCols bago basahin bilang strings).
function readV2Table(name, widthCols, textCols) {
  var sh = v2Sheet(name, true);
  var spec = specForTab(name);
  var w = widthCols || (spec ? spec.headers.length : Math.max(1, sh.getLastColumn()));
  var lastR = Math.max(1, sh.getLastRow());
  var maxGrid = sh.getMaxRows();
  if (textCols && textCols.length) {
    for (var t = 0; t < textCols.length; t++) {
      if (textCols[t] >= 0 && textCols[t] < w) sh.getRange(1, textCols[t] + 1, Math.min(maxGrid, 5000), 1).setNumberFormat("@");
    }
  }
  var vals = sh.getRange(1, 1, lastR, Math.min(w, sh.getMaxColumns())).getDisplayValues();
  return { sh: sh, headers: vals[0] || [], rows: vals.slice(1), width: w };
}

// Writes full table body to a V2 tab (sa V2 lamang — rectangular rows with `''` padding!).
function writeV2Full(name, headers, dataRows, opts) {
  var o = opts || {};
  var sh = v2Sheet(name, true); // calls assertOwnTab already
  assertOwnTab(sh);
  var cols = headers.length;
  if (cols < 1) throw new Error("Zero columns passed for " + name);
  if (sh.getMaxColumns() < cols) sh.insertColumnsAfter(sh.getMaxColumns(), cols - sh.getMaxColumns());
  if (sh.getMaxRows() < Math.max(dataRows.length + 1, o.minRows || 10)) {
    sh.insertRowsAfter(sh.getMaxRows(), Math.max(dataRows.length + 1, o.minRows || 10) - sh.getMaxRows());
  }
  if (o.keepHeader !== true) {
    sh.getRange(1, 1, 1, cols).setValues([headers.slice()]);
    sh.getRange(1, 1, 1, cols).setFontWeight("bold").setBackground("#e8eaf6");
    sh.setFrozenRows(1);
  }
  var clearW = Math.min(sh.getMaxColumns(), Math.max(cols, o.clearWidth || cols));
  var clearR = Math.max(sh.getLastRow(), dataRows.length + 1, o.minClearRows || 2) - 1;
  if (clearR > 0) sh.getRange(2, 1, clearR, clearW).clearContent();
  if (dataRows.length) {
    var rows = dataRows.map(function (r) {
      var out = [];
      for (var c = 0; c < cols; c++) out.push(r[c] === undefined || r[c] === null ? "" : r[c]);
      return out;
    });
    (o.textCols || []).forEach(function (tc) {
      if (tc >= 0 && tc < cols) sh.getRange(2, tc + 1, Math.max(rows.length, 1), 1).setNumberFormat("@");
    });
    sh.getRange(2, 1, rows.length, cols).setValues(rows);
  }
  SpreadsheetApp.flush();
  return v2TabUrl(name);
}

function v2TabUrl(tabName) {
  var ss = v2Book(), sh = ss.getSheetByName(tabName);
  return "https://docs.google.com/spreadsheets/d/" + CFG.V2_SS_ID + "/edit" + (sh ? ("#gid=" + sh.getSheetId()) : "");
}
function v2SheetLink(name) { return "https://docs.google.com/spreadsheets/d/" + CFG.V2_SS_ID + "/edit#gid=" + (v2Sheet(name, true).getSheetId()); }

// SETTINGS — dynamic read sa V2 `SETTINGS` tab (fresh bawat read para sa PAUSED):
function settingsMap() {
  var sh = v2Sheet("SETTINGS", true);
  var vals = sh.getRange(1, 1, Math.max(1, sh.getLastRow()), 2).getDisplayValues();
  var m = {};
  for (var i = 1; i < vals.length; i++) { var k = up(vals[i][0]); if (k && m[k] === undefined) m[k] = text(vals[i][1]); }
  return m;
}
function sVal(m, key, def) { var k = up(key); return (m && m[k] !== undefined) ? m[k] : (def === undefined ? "" : String(def)); }
function sNum(m, k, def) { var n = Number(sVal(m, k, def)); return isFinite(n) && n > 0 ? n : Number(def); }
function sOn(m, k, defBool) { return /^(1|true|yes|on)$/i.test(text(sVal(m, k, defBool ? "ON" : "OFF"))); }
function isPaused() { return up(sVal(settingsMap(), "PAUSED", "NO")) === "YES"; }

function setSettingValue(key, val) {
  var sh = v2Sheet("SETTINGS", true); // V2-only
  var vals = sh.getRange(1, 1, Math.max(2, sh.getLastRow()), 1).getDisplayValues();
  for (var i = 1; i < vals.length; i++) {
    if (up(vals[i][0]) === up(key)) {
      sh.getRange(i + 1, 2).setNumberFormat("@").setValue(String(val));
      SpreadsheetApp.flush();
      return;
    }
  }
  sh.getRange(sh.getLastRow() + 1, 1, 1, 3).setValues([[up(key), String(val), ""]]);
  SpreadsheetApp.flush();
}

// Batch RUN LOG sa V2 lang (`RUN LOG` 4 cols: TIMESTAMP, USER, ACTION, DETAILS).
var LOG_Q = [];
function logRow(user, action, details) { LOG_Q.push([nowFull(), String(user || currentEmail()), String(action || ""), String(details || "").slice(0, 3500)]); }
function flushLogs() {
  if (!LOG_Q.length) return;
  var rows = LOG_Q.splice(0, LOG_Q.length);
  try {
    var sh = v2Sheet("RUN LOG", true);
    var start = sh.getLastRow() + 1;
    var r2 = rows.map(function (r) { return [String(r[0]), String(r[1]), String(r[2]), String(r[3])]; });
    sh.getRange(start, 1, r2.length, 4).setValues(r2);
  } catch (e) { Logger.log("RUN LOG write note: " + e.message); }
}
function currentEmail() {
  try { var e = Session.getEffectiveUser().getEmail(); if (e) return e; } catch (x) {}
  try { return Session.getActiveUser().getEmail() || ""; } catch (e2) { return "apps-script"; }
}

// Script Properties chunked storage (hanggang 7,500 chars kada chunk; 500KB limit — konti lang ginagamit natin).
function spSet(key, obj) {
  var p = PropertiesService.getScriptProperties(), s = JSON.stringify(obj), chunks = [];
  for (var i = 0; i < s.length; i += 7500) chunks.push(s.slice(i, i + 7500));
  if (!chunks.length) chunks = [""];
  var old = Number(p.getProperty(key + "_N") || 0);
  p.setProperty(key + "_N", String(chunks.length));
  for (var j = 0; j < chunks.length; j++) p.setProperty(key + "_" + j, chunks[j]);
  for (var k = chunks.length; k < old; k++) p.deleteProperty(key + "_" + k);
}
function spGet(key) {
  var p = PropertiesService.getScriptProperties(), n = Number(p.getProperty(key + "_N") || 0);
  if (!n) return null;
  var s = "";
  for (var j = 0; j < n; j++) s += p.getProperty(key + "_" + j) || "";
  try { return JSON.parse(s); } catch (e) { return null; }
}
function spDel(key) {
  var p = PropertiesService.getScriptProperties(), n = Number(p.getProperty(key + "_N") || 0);
  for (var j = 0; j < Math.max(n, 1); j++) p.deleteProperty(key + "_" + j);
  p.deleteProperty(key + "_N");
}
function sha256Hex(s) {
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8);
  var h = "";
  for (var i = 0; i < b.length; i++) { var v = b[i] < 0 ? b[i] + 256 : b[i]; h += (v < 16 ? "0" : "") + v.toString(16); }
  return h;
}

// ---------- Dates (`Month D, YYYY` Manila-safe via UTC anchor) ----------

function toDate(v) {
  if (v === null || v === undefined || v === "") return null;
  if (Object.prototype.toString.call(v) === "[object Date]") {
    if (isNaN(v.getTime())) return null;
    return new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate()));
  }
  if (typeof v === "number") {
    if (!isFinite(v) || v < 1 || v > 2958465) return null;
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(v + 1e-9) * 86400000);
  }
  var raw = String(v).trim();
  if (!raw) return null;
  var m = /^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(raw);
  if (m) {
    var mi = -1, nd = m[1].slice(0, 3).toLowerCase();
    MONTHS_EN.forEach(function (mn, idx) { if (mn.slice(0, 3).toLowerCase() === nd) mi = idx; });
    if (mi >= 0) return new Date(Date.UTC(Number(m[3]), mi, Number(m[2])));
  }
  m = /^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/.exec(raw);
  if (m) return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  m = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/.exec(raw);
  if (m) {
    var mo = Number(m[1]), dy = Number(m[2]);
    if (mo > 12 && dy <= 12) { var t = mo; mo = dy; dy = t; }
    return new Date(Date.UTC(Number(m[3]), mo - 1, dy));
  }
  var p = new Date(raw);
  return isNaN(p.getTime()) ? null : new Date(Date.UTC(p.getFullYear(), p.getMonth(), p.getDate()));
}
function formatDate(v) { var d = toDate(v); return d ? (MONTHS_EN[d.getUTCMonth()] + " " + d.getUTCDate() + ", " + d.getUTCFullYear()) : ""; }
function addYears(v, years) {
  var d = toDate(v);
  if (!d) return null;
  var mo = d.getUTCMonth(), yr = d.getUTCFullYear() + Number(years || 0);
  var lastDay = new Date(Date.UTC(yr, mo + 1, 0)).getUTCDate();
  return new Date(Date.UTC(yr, mo, Math.min(d.getUTCDate(), lastDay)));
}
function weekLabel(v) {
  var d = toDate(v);
  if (!d) return "";
  var dow = d.getUTCDay(), back = dow === 0 ? 6 : dow - 1;
  var st = new Date(d.getTime() - back * 86400000), en = new Date(st.getTime() + 6 * 86400000);
  return "WEEK OF " + MONTHS_EN[st.getUTCMonth()] + " " + st.getUTCDate() + " - " + MONTHS_EN[en.getUTCMonth()] + " " + en.getUTCDate();
}
function todayManila() {
  var p = Utilities.formatDate(new Date(), CFG.TZ, "yyyy-MM-dd").split("-").map(Number);
  return new Date(Date.UTC(p[0], p[1] - 1, p[2]));
}
function cleanIdDigits(v) {
  var s = text(v);
  if (/^\d{1,25}$/.test(s)) return s;
  var m = /\/blog\/page\/edit\/\d+\/(\d{10,25})/i.exec(s) || /[?#;&]pageid=(\d{10,25})/i.exec(s);
  return m ? m[1] : "";
}
function validPageId(v, m) {
  var s = cleanIdDigits(v);
  if (!s || !/^[1-9]\d{9,24}$/.test(s)) return "";
  if (s === sVal(m || settingsMap(), "BLOG_ID", CFG.BLOG_ID_DEFAULT)) return "";
  return s;
}


// ===================== FILE: 02_names_ref.js =====================
// ======================================================================
// 02. NAMES (CLEAN, ONE M.I. ONCE, NO `U. U.`), ELIGIBILITY, PROGRAM/BATCH,
//     SCHOOLS & COURSES DETERMINISTIC MATCHING + MAPS SUGGESTIONS
// ======================================================================

var NOT_APPLICABLE = /^(n\/?a|na|none|-+|n)$/i;
var NO_POST_RE = /don'?t\s*post|do\s+not\s+post|never\s*post|huwag\s*i?\s*post/i;
var YES_RE = /^(yes|y|true|1|oo|yes po|oo po)$/i;
var NO_FB_RE = /^(no|n|false|0|hindi|no po|hindi po)$/i;
var SURNAME_PARTICLES = { DE: true, DELA: true, DEL: true, LAS: true, LOS: true, LA: true, EL: true, DI: true, DA: true, DO: true, VAN: true, VON: true, SAN: true, SANTA: true };

function noMiddle(m) {
  var s = text(m);
  if (!s || NOT_APPLICABLE.test(s)) return true;
  if (/http|www\.|drive\.google|docs\.google/i.test(s)) return true; // URL na nailagay sa Middle Name box!
  return !/[A-ZÑa-zñ0-9]/.test(s);
}

// Tinatanggal ang staff notes na nakikita natin sa `SOURCE` col E (First Name) at sa live page titles:
// - "w/ gc link", "w/gc link", at glued na "Alexisw/ gc link" → "Alexis"
// - "(WAITING FOR LMS LINK)" / "waiting for lms link", "CTP TO CSA 18", "CIAS 47", "CSA BATCH 16", "CSA 19", "(PAID 11,399)"
// - tabs/newlines, stray URLs
function stripStaffNotes(v) {
  var s = String(v === null || v === undefined ? "" : v).replace(/[\t\r\n]+/g, " ").replace(/https?:\/\/\S+/gi, " ");
  s = s.replace(/([^\s])w\/\s*gc\s*link/gi, "$1"); // glued `Alexisw/` -> `Alexis`
  s = s.replace(/\bw\/\s*gc\s*link/gi, " ").replace(/w\/\s*gc\s*link/gi, " ");
  s = s.replace(/\([^)]*(?:LINK|PAID|LMS|GC\s*LINK)[^)]*\)/gi, " ");
  s = s.replace(/\b(?:WAITING\s+FOR\s+LMS\s+LINK|FOR\s+LMS\s+LINK|LMS\s+LINK)\b/gi, " ");
  s = s.replace(/\b[A-Z]{2,6}\s+TO\s+CSA\s+\d+\b/gi, " "); // CTP TO CSA 18
  s = s.replace(/\bCIAS\s+\d+\b/gi, " ");                   // CIAS 47
  s = s.replace(/\bCSA\s+(?:BATCH\s*)?\d+\b/gi, " ");       // CSA 19, CSA BATCH 16
  s = s.replace(/\bBATCH\s+\d+\b/gi, " ");
  s = s.replace(/\bPAID\s*[\d,\.]+/gi, " ").replace(/(?:PHP|₱)\s*[\d,]+(?:\.\d+)?/gi, " ");
  s = s.replace(/\s+\./g, ".").replace(/\s+/g, " ").trim();
  return s.replace(/^[\s,\-]+|[\s,\-]+$/g, "").trim();
}

function dropTailPhrase(whole, tail) {
  var w = text(whole).replace(/\s+/g, " ").trim(), t = text(tail).replace(/\s+/g, " ").trim();
  if (!w || !t) return w;
  if (w.toUpperCase().endsWith(" " + t.toUpperCase())) return w.slice(0, w.length - t.length).replace(/[\s,.]+$/, "").trim();
  return w;
}
function initialOf(middle) {
  var raw = text(middle).replace(/\./g, " ").trim(), w = raw.split(/\s+/).filter(Boolean)[0];
  return w ? w.charAt(0).toUpperCase() + "." : "";
}

// Split ng string na buong pangalan (`MAXENE FLOR O. ABOBO`, `MARY JOY ESCALA`, `JUAN M. DELA CRUZ`).
function splitFullSimple(fullStr) {
  var c = stripStaffNotes(fullStr).toUpperCase().replace(/\s*,\s*/g, " ");
  c = c.replace(/\s+(QB&XA|NCB|CJB|CTP|CBLP|CAS|CSA|CIAS|CPS|CFRS|CFMA|CFAS)$/i, "").trim();
  c = stripStaffNotes(c);
  var toks = c.split(/\s+/).filter(Boolean);
  if (!toks.length) return { first: "", middle: "", last: "" };
  if (toks.length === 1) return { first: toks[0], middle: "", last: "" };
  var lastStart = toks.length - 1;
  while (lastStart > 0 && SURNAME_PARTICLES[toks[lastStart - 1]]) lastStart--;
  var last = toks.slice(lastStart).join(" "), rest = toks.slice(0, lastStart);
  var middle = "", fp = [];
  for (var i = 0; i < rest.length; i++) {
    if (/^[A-ZÑ]\.?$/i.test(rest[i])) { if (!middle) middle = rest[i].replace(/\./g, "").toUpperCase(); }
    else fp.push(rest[i]);
  }
  if (!fp.length) fp = rest.slice(0, 1);
  return { first: fp.join(" "), middle: middle, last: last };
}

// Clean fields from First, Middle, Last (`SOURCE` cols E/F/G or `STUDENTS` cols B/C/D):
// - `firstName` = base first name nang walang trailing M.I. (hal. `MAXENE FLOR`).
// - `middleName` = buong middle name sa CAPS (hal. `ORTECIO`, o `""` kapag `N/A`/`NONE`).
// - `mi` = `"O."` o `""`. `fullName` = `FIRST M. LAST` uppercase sa iisang M.I. lamang (`MAXENE FLOR O. ABOBO`).
// - `posterFirst` = `MAXENE FLOR O.` (format ng `FIRST NAME` col B ng CC `FOR POSTER`).
function cleanNameFields(rawFirst, rawMiddle, rawLast) {
  var sF = stripStaffNotes(rawFirst).replace(/,/g, " ").replace(/\s+/g, " ").toUpperCase().trim();
  var sM = stripStaffNotes(rawMiddle).replace(/\s+/g, " ").toUpperCase().trim();
  var sL = stripStaffNotes(rawLast).replace(/\s+/g, " ").toUpperCase().trim();
  if (noMiddle(sM)) sM = "";
  if (sM && sM === sL) sM = "";
  if (sL && sF.length > sL.length && sF.endsWith(" " + sL)) sF = sF.slice(0, sF.length - sL.length).trim();
  if (sM) {
    var wo = dropTailPhrase(sF, sM);
    if (wo !== sF && wo.split(/\s+/).filter(Boolean).length >= 2) sF = wo; // "Anna Marie" + "Marie" hindi tinatanggal
  }
  var prev;
  do {
    prev = sF;
    sF = sF.replace(/(^|\s)([A-ZÑ])\.\s+\2\.?(?=\s|$)/g, "$1$2.").replace(/\s+/g, " ").trim();
  } while (sF !== prev);

  var mi = "";
  var tm = /(?:^|\s)([A-ZÑ])\.?$/i.exec(sF);
  if (tm) {
    var tailI = tm[1].toUpperCase();
    sF = sF.slice(0, sF.length - tm[0].length).trim();
    mi = sM ? initialOf(sM) : (tailI + ".");
  } else if (sM) mi = initialOf(sM);

  var full = [sF, mi, sL].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  return {
    firstName: sF, middleName: sM, lastName: sL, mi: mi,
    posterFirst: [sF, mi].filter(Boolean).join(" "),
    fullName: full
  };
}

function cleanFieldsFromFull(fullStr) {
  var sp = splitFullSimple(fullStr);
  return cleanNameFields(sp.first, sp.middle, sp.last);
}

function nameParts(st) { return { first: text(st.firstName), middle: NOT_APPLICABLE.test(text(st.middleName)) ? "" : text(st.middleName), last: text(st.lastName) }; }

function properCase(value) {
  var raw = text(value);
  if (!raw) return "";
  var letters = raw.match(/\p{L}/gu) || [];
  var allU = letters.length > 0 && letters.every(function (c) { return c === c.toUpperCase(); });
  var allL = letters.length > 0 && letters.every(function (c) { return c === c.toLowerCase(); });
  if (!allU && !allL) return raw;
  return raw.toLowerCase().replace(/(^|[\s.'-])(\p{L})/gu, function (all, b, ch) { return b + ch.toUpperCase(); });
}

// CC `certificateName` — proper case with ONE M.I. (`Paul Christian I. Guce`, `Maxene Flor O. Abobo`).
function certificateNameOf(st) {
  var c = cleanNameFields(st.firstName || st.fullName, st.middleName, st.lastName);
  return properCase(c.fullName || st.fullName || "");
}

// CC `membershipFirstName` — first name na walang M.I. (para sa column `FIRST NAME` ng ID list).
function membershipFirstNameOf(st) {
  var first = text(st.firstName).replace(/\s+/g, " ").trim();
  var p = nameParts(st), middle = p.middle, last = p.last;
  var w1 = dropTailPhrase(first, middle);
  if (middle && w1 !== first && w1.split(/\s+/).filter(Boolean).length >= 2) first = w1;
  first = dropTailPhrase(first, last);
  var prev;
  do {
    prev = first;
    first = first.replace(/(^|\s)(\p{L})\.?\s+\2\.?(?=\s|$)/giu, "$1$2.").replace(/\s+/g, " ").trim();
  } while (first !== prev);
  var firstTail = /(?:^|\s)(\p{L})\.?$/u.exec(first), mi = initialOf(middle).replace(/\./g, "");
  if (firstTail && mi && firstTail[1].toUpperCase() === mi.toUpperCase()) first = first.replace(/\s+\p{L}\.?$/u, "").trim();
  return first.toUpperCase();
}

// CC `certificatesPlan` Membership columns: `FIRST` CAPS (walang M.I.), buong `MIDDLE` CAPS, `LAST` CAPS.
function membershipFieldsOf(st) {
  var p = nameParts(st);
  return { first: membershipFirstNameOf(st), middle: text(p.middle).toUpperCase(), last: text(p.last).toUpperCase() };
}

function normNameCmp(v) {
  return String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}
function lettersKey(s) {
  return String(s || "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Z0-9]/g, "");
}
function initialAgrees(a, b) {
  var x = normNameCmp(a).replace(/\s/g, ""), y = normNameCmp(b).replace(/\s/g, "");
  return !x || !y || x.charAt(0) === y.charAt(0);
}
function firstWordClean(s) {
  var toks = text(s).split(/\s+/).filter(function (w) { return w && !/^[A-ZÑ]\.?$/i.test(w); });
  return toks.length ? normNameCmp(toks[0]).replace(/\s/g, "") : "";
}

// Tumingin lang kung magkatugma ang pangalang nasa page vs estudyante (ginagamit sa `Sync Pages` at Phase 5 safety check):
function namesMatchCleanly(aStr, bStr) {
  if (!text(aStr) || !text(bStr)) return false;
  var sa = splitFullSimple(aStr), sb = splitFullSimple(bStr);
  if (!sa.last || !sb.last || lettersKey(sa.last) !== lettersKey(sb.last)) return false;
  if (firstWordClean(sa.first) !== firstWordClean(sb.first)) return false;
  if (sa.middle && sb.middle && !initialAgrees(sa.middle, sb.middle)) return false;
  return true;
}

function appendNoteOnce(cur, add) {
  var c = text(cur), a = text(add);
  if (!a) return c;
  return c.toUpperCase().indexOf(a.toUpperCase()) >= 0 ? c : (c ? c + " | " + a : a);
}

// `NAME DIFFERENCE` — registration name ang ginagamit sa poster/page/cert; ang file name lang ang hinihingi para sa record.
function nameDiscrepancyList(reg, upFile) {
  var out = [], rF = text(reg.firstName), rM = text(reg.middleName), rL = text(reg.lastName);
  var rFull = text(reg.fullName) || [rF, rM, rL].filter(Boolean).join(" ");
  var uF = text(upFile.firstName), uM = text(upFile.middleName), uL = text(upFile.lastName), uFull = text(upFile.fullName) || [uF, uM, uL].filter(Boolean).join(" ");
  if (uF || uL) {
    if (rF && uF && normNameCmp(rF) !== normNameCmp(uF)) out.push('first name: registration "' + rF + '", file "' + uF + '"');
    if (rL && uL && normNameCmp(rL) !== normNameCmp(uL)) out.push('last name: registration "' + rL + '", file "' + uL + '"');
    if (rM && !noMiddle(rM) && uM && !initialAgrees(initialOf(rM), uM)) out.push('middle: registration "' + rM + '", file "' + uM + '"');
  } else if (uFull) {
    var sp = splitFullSimple(uFull);
    if (rL && sp.last && normNameCmp(rL) !== normNameCmp(sp.last)) out.push('last name: registration "' + rL + '", file "' + uFull + '"');
    var rfw = firstWordClean(rF || rFull), ffw = firstWordClean(sp.first);
    if (rfw && ffw && rfw !== ffw && rfw.indexOf(ffw) !== 0 && ffw.indexOf(rfw) !== 0) out.push('name: registration "' + rFull + '", file "' + uFull + '"');
  }
  return out;
}

// ---------- Eligibility (base sa `ACTI PHASE 1` GS script na `pfEligibility_`) ----------

function normalizeEligibility(v) {
  if (!text(v)) return "";
  var out = [], seen = {};
  function add(s) { var k = normNameCmp(s); if (s && !seen[k]) { seen[k] = true; out.push(s); } }
  String(v).split(/[,;]+/).forEach(function (it) {
    var t = text(it);
    if (!t) return;
    var tl = t.toLowerCase().replace(/[\s.\-\/]/g, "");
    if (tl === "none" || tl === "na" || tl === "notapplicable" || tl === "n" || tl === "notyet") return;
    if (tl.indexOf("subprofessional") >= 0) add("CIVIL SERVICE SUB-PROFESSIONAL PASSER");
    else if (tl.indexOf("civilservice") >= 0 || tl.indexOf("csepasser") >= 0 || tl.indexOf("cseprofessional") >= 0 || tl === "cspasser" || tl === "cscpasser") add("CIVIL SERVICE PROFESSIONAL PASSER");
    else if (tl === "cpa" || tl.indexOf("certifiedpublicaccountant") >= 0) add("CERTIFIED PUBLIC ACCOUNTANT");
    else if (tl === "lpt" || tl.indexOf("licensedprofessionalteacher") >= 0) add("LICENSED PROFESSIONAL TEACHER");
    else if (tl === "ncb" || tl === "nationalcertifiedbookkeeper") add("NATIONAL CERTIFIED BOOKKEEPER");
    else if (tl === "cjb" || tl === "certifiedjuniorbookkeeper") add("CERTIFIED JUNIOR BOOKKEEPER");
    else if (tl === "ctp" || tl === "charteredtaxprofessional") add("CHARTERED TAX PROFESSIONAL");
    else if (tl === "cblp" || tl.indexOf("certifiedbusinesslawparalegal") >= 0) add("CERTIFIED BUSINESS LAW PARALEGAL");
    else if (tl === "cas" || tl === "costaccountingspecialist") add("COST ACCOUNTING SPECIALIST");
    else if (tl === "csa" || tl === "certifiedaccountingsystemauditor") add("CERTIFIED ACCOUNTING SYSTEM AUDITOR");
    else if (tl === "cias" || tl === "certifiedinternalauditspecialist") add("CERTIFIED INTERNAL AUDIT SPECIALIST");
    else if (tl === "cps" || tl === "certifiedpayrollspecialist") add("CERTIFIED PAYROLL SPECIALIST");
    else if (tl === "cfrs" || tl.indexOf("certifiedfinancialreportingspecialist") >= 0) add("CERTIFIED FINANCIAL REPORTING SPECIALIST");
    else if (tl === "cfma" || tl.indexOf("charteredfinancialmanagementanalyst") >= 0) add("CHARTERED FINANCIAL MANAGEMENT ANALYST");
    else if (tl === "cfas" || tl.indexOf("certifiedfundamentalaccountingspecialist") >= 0) add("CERTIFIED FUNDAMENTAL ACCOUNTING SPECIALIST");
    else add(t.toUpperCase());
  });
  return out.join(", ");
}

// ---------- PROGRAM & BATCH rules (`sameBatch` — hindi pinaghahalo ang `BATCH` sa `BATCH 09`) ----------

function programCodeOf(v) {
  var s = up(v);
  if (!s) return "";
  if (s.indexOf("QB") === 0 && (s.indexOf("XERO") >= 0 || s.indexOf("&") >= 0)) return "QB&XA";
  var tok = s.split(/[\s\-\/]/)[0].replace(/[^A-Z&]/g, "");
  if (PROGRAM_CODES.indexOf(tok) >= 0) return tok;
  var m = s.match(/^(QB&XA|NCB|CJB|CTP|CBLP|CFMA|CFRS|CFAS|CIAS|CPS|CSA|CAS)(?=\s|$)/);
  if (m) return m[1];
  if (s.indexOf("QUICKBOOK") >= 0 || s.indexOf("XERO") >= 0) return "QB&XA";
  if (s.indexOf("PARALEGAL") >= 0 || s.indexOf("BUSINESS LAW") >= 0) return "CBLP";
  if (s.indexOf("PAYROLL") >= 0) return "CPS";
  if (s.indexOf("INTERNAL AUDIT") >= 0) return "CIAS";
  if (s.indexOf("FUNDAMENTAL") >= 0) return "CFAS";
  if (s.indexOf("FINANCIAL REPORTING") >= 0) return "CFRS";
  if (s.indexOf("FINANCIAL MANAGEMENT") >= 0) return "CFMA";
  if (s.indexOf("SYSTEM AUDITOR") >= 0) return "CSA";
  if (s.indexOf("COST ACCOUNT") >= 0) return "CAS";
  if (s.indexOf("JUNIOR BOOKKEEP") >= 0) return "CJB";
  if (s.indexOf("BOOKKEEP") >= 0) return "NCB";
  if (s.indexOf("TAX") >= 0) return "CTP";
  return tok || s;
}

function normBatch(b) { return up(b); }
function batchNumber(v) {
  var raw = normBatch(v).replace(/\s*\([^)]*\)\s*$/, "").trim(), m = /(\d+)\s*$/.exec(raw);
  return m ? String(Number(m[1])) : "";
}
function sameBatch(a, b) {
  var x = normBatch(a), y = normBatch(b);
  if (!x || !y) return !x && !y;
  if (x === y) return true;
  var nx = batchNumber(x), ny = batchNumber(y);
  if (!nx || !ny || nx !== ny) return false;
  var tx = x.replace(/\d+\s*$/, "").trim(), ty = y.replace(/\d+\s*$/, "").trim();
  return !tx || !ty || tx === ty || tx.endsWith(ty) || ty.endsWith(tx);
}
function batchRelation(a, b) {
  var x = normBatch(a), y = normBatch(b);
  if (!x || !y) return "";
  if (x === y) return "exact";
  if (!/\d/.test(x) && y.indexOf(x + " ") === 0 && /^\d+$/.test(y.slice(x.length + 1))) return "numbered";
  return "";
}
function dateRowFor(program, batch, rows) {
  var want = programCodeOf(program) || up(program);
  var pool = (rows || []).filter(function (r) { return (programCodeOf(r.program) || up(r.program)) === want; });
  if (!pool.length) return null;
  var i;
  for (i = 0; i < pool.length; i++) if (batchRelation(batch, pool[i].batch) === "exact") return pool[i];
  for (i = 0; i < pool.length; i++) if (batchRelation(batch, pool[i].batch) === "numbered") return pool[i];
  var nb = batchNumber(batch);
  if (nb) for (i = 0; i < pool.length; i++) if (batchNumber(pool[i].batch) === nb && sameBatch(batch, pool[i].batch)) return pool[i];
  var plain = null;
  for (i = 0; i < pool.length; i++) { var b = normBatch(pool[i].batch); if (!b || b === "ALL" || !batchNumber(b)) { plain = pool[i]; break; } }
  if (!plain) return null;
  if (!nb) return plain;
  var newest = 0;
  pool.forEach(function (r) { var n = Number(batchNumber(r.batch)); if (n > newest) newest = n; });
  return Number(nb) > newest ? plain : null;
}
function qrFolderName(program, batch) {
  var p = up(programCodeOf(program) || program), b = normBatch(batch);
  if (!p) return b || "BATCH";
  if (!b || b === p) return p;
  if (/^\d+$/.test(b)) return p + " BATCH " + b;
  if (/^BATCH\b/.test(b)) return p + " " + b;
  if (b.indexOf(p + " ") === 0) return b;
  return p + " " + b;
}

// ---------- SCHOOLS & COURSES (136 & 127 — deterministic exact matching lang) ----------

function courseKey(raw) {
  var s = up(raw)
    .replace(/\bBACHELOR\s+OF\s+SCIENCE\s+IN\b/gi, "BS IN").replace(/\bBACHELOR\s+OF\s+SCIENCE\b/gi, "BS IN")
    .replace(/\bBACHELOR\s+OF\s+ARTS\s+IN\b/gi, "BA IN").replace(/\bBACHELOR\s+OF\s+ARTS\b/gi, "BA IN")
    .replace(/\bBSBA\s+MAJOR\s+IN\b/gi, "BSBA - ").replace(/\bMAJOR\s+IN\b/gi, "");
  s = s.replace(/[^A-Z0-9]/g, "");
  if (s.indexOf("BSIN") === 0) s = "BS" + s.slice(4);
  else if (s.indexOf("BAIN") === 0) s = "BA" + s.slice(4);
  s = s.replace(/INFORMATIONSYSTEMS/g, "INFORMATIONSYSTEM"); // SYSTEM/SYSTEMS ng AIS ay iisang course
  return s;
}
function buildCourseLookup(list) {
  var m = {};
  (list || []).forEach(function (c) { var k = courseKey(c); if (!k) return; m[k] = (m[k] === undefined) ? text(c) : null; });
  return m;
}
function buildSchoolLookup(pairs) {
  var m = {};
  (pairs || []).forEach(function (p) { var k = lettersKey(p[0]); if (k && !m[k]) m[k] = { name: text(p[0]), address: text(p[1]) }; });
  return m;
}

function simScore(a, b) {
  var x = up(a).replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim(), y = up(b).replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  if (!x || !y) return 0;
  if (x === y) return 100;
  function bg(s) { var o = {}; for (var i = 0; i < s.length - 1; i++) { var g = s.substr(i, 2); o[g] = (o[g] || 0) + 1; } return o; }
  var bx = bg(x), by = bg(y), ix = 0, nx = 0, ny = 0;
  for (var k in bx) { nx += bx[k]; if (by[k]) ix += Math.min(bx[k], by[k]); }
  for (var k2 in by) ny += by[k2];
  var tx = x.split(" "), ty = y.split(" "), ti = 0, tm = {};
  tx.forEach(function (t) { tm[t] = true; });
  ty.forEach(function (t) { if (tm[t]) ti++; });
  var d = nx + ny > 0 ? (2 * ix) / (nx + ny) : 0, tS = tx.length + ty.length > 0 ? (2 * ti) / (tx.length + ty.length) : 0;
  return Math.min(100, Math.round((0.55 * d + 0.45 * tS) * 100));
}
function bestSuggestion(raw, list) {
  var bName = "", bSc = -1;
  for (var i = 0; i < list.length; i++) {
    var nm = text(list[i]); if (!nm) continue;
    var sc = simScore(raw, nm);
    if (sc > bSc) { bSc = sc; bName = nm; }
  }
  return { name: bName, score: Math.max(0, bSc) };
}


// ===================== FILE: 03_blogger_api_html.js =====================
// ======================================================================
// 03. BLOGGER API v3 (`UrlFetchApp` gamit ang OAuth token ng deployer — `blogger` scope)
//     AT PAGE HTML HELPERS (safe sa logo, safe sa URL slug, non-distorting photo)
// ======================================================================

function blogIdString(m) {
  var s = m || settingsMap(), id = text(sVal(s, "BLOG_ID", CFG.BLOG_ID_DEFAULT));
  if (!/^[1-9]\d*$/.test(id)) throw new Error('Invalid `BLOG_ID` in SETTINGS: "' + id + '" (must be the numeric Blog ID, not a Page ID).');
  return id;
}

// Laging bumabalik ng object na `{ ok, status, data, message, quota, disabled }` — hindi nagpapasabog ng raw stack!
function bloggerApi(method, path, bodyObj) {
  var url = CFG.BLOGGER_API + path, opts = {
    method: String(method || "get").toLowerCase(),
    headers: { "Authorization": "Bearer " + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
    redirect: "follow"
  };
  if (bodyObj !== undefined && bodyObj !== null) { opts.contentType = "application/json"; opts.payload = JSON.stringify(bodyObj); }
  var resp;
  try { resp = UrlFetchApp.fetch(url, opts); }
  catch (e) { return { ok: false, status: 0, data: null, message: "Network/timeout on Blogger API call: " + String(e && e.message ? e.message : e), quota: false, disabled: false }; }
  var code = resp.getResponseCode(), txt = resp.getContentText() || "", data = null;
  try { data = txt.trim() ? JSON.parse(txt) : null; } catch (x) {}
  var msg = (data && data.error && data.error.message) ? String(data.error.message) : String(txt).replace(/\s+/g, " ").slice(0, 200);
  if (!msg) msg = "HTTP " + code;
  var low = txt.toLowerCase();
  var dis = /service_disabled|accessnotconfigured|has not been used in project|blogger api.*disabled|it is disabled/.test(low);
  var q = code === 429 || (code === 403 && /ratelimitexceeded|userratelimitexceeded|quotaexceeded|dailylimitexceeded|resource_exhausted/.test(low));
  if (dis) msg += " [Blogger API v3 is NOT enabled in the Google Cloud project of this Apps Script yet! Open https://console.cloud.google.com/apis/library/blogger.googleapis.com -> select the script's Cloud project -> click ENABLE.]";
  return { ok: code >= 200 && code < 300, status: code, data: data, message: msg, quota: q, disabled: dis };
}
function bPath(m) { return "/blogs/" + encodeURIComponent(blogIdString(m)); }

function bGetBlog(m) { return bloggerApi("get", bPath(m), null); }
function bGetAdminProbe(m) { // `GET` sa admin list kung kaya ng account niya ang drafts (`view=ADMIN`):
  return bloggerApi("get", bPath(m) + "/pages?view=ADMIN&status=DRAFT&status=LIVE&fetchBodies=false&maxResults=1&fields=" + encodeURIComponent("items(id),nextPageToken"), null);
}
function bGetPage(pageId, m) {
  var id = cleanIdDigits(pageId);
  if (!id) return { ok: false, status: 400, data: null, message: "Invalid PAGE ID" };
  return bloggerApi("get", bPath(m) + "/pages/" + encodeURIComponent(id), null);
}
// 1 batch ng `pages.list` (500 pages max — hindi kasama ang HTML `content` sa listahan, kaya magaan!):
function bListPagesOnePage(pageToken, m) {
  var q = "?view=ADMIN&status=LIVE&status=DRAFT&fetchBodies=false&maxResults=500&fields=" + encodeURIComponent("nextPageToken,items(id,title,url,status)");
  if (pageToken) q += "&pageToken=" + encodeURIComponent(String(pageToken));
  var r = bloggerApi("get", bPath(m) + "/pages" + q, null);
  if (!r.ok) return { ok: false, status: r.status, message: r.message, items: [], nextPageToken: "" };
  var items = ((r.data && r.data.items) || []).map(function (p) { return { id: String(p.id || ""), title: text(p.title), url: text(p.url), status: up(p.status) || "LIVE" }; });
  return { ok: true, items: items, nextPageToken: (r.data && r.data.nextPageToken) ? String(r.data.nextPageToken) : "" };
}
// Pag-gawa ng bagong page (`POST ?isDraft=true` para DRAFT o `?isDraft=false` para LIVE — body `{title, content}` LANG):
function bInsertPage(title, html, asDraft, m) {
  return bloggerApi("post", bPath(m) + "/pages?isDraft=" + (asDraft ? "true" : "false"), { title: text(title), content: String(html || "") });
}
// Pag-update (`PUT ?publish=false` — body `{title, content}` LANG! Walang `url`/`status`/`etag` sa body!):
function bUpdatePage(pageId, title, html, publishFlag, m) {
  return bloggerApi("put", bPath(m) + "/pages/" + encodeURIComponent(cleanIdDigits(pageId)) + "?publish=" + (publishFlag ? "true" : "false"), { title: text(title), content: String(html || "") });
}
// Blogger Trash — `useTrash=true` ay gumagana LANG sa mga LIVE pages ayon sa Blogger docs (~30 days recoverable):
function bTrashLive(pageId, m) {
  return bloggerApi("delete", bPath(m) + "/pages/" + encodeURIComponent(cleanIdDigits(pageId)) + "?useTrash=true", null);
}
// Permanent delete sa DRAFT — tinatawag LAMANG kapag `allowDrafts` ay explicit na true mula sa Phase 5 preview lock:
function bDeletePermanentDraft(pageId, m) {
  return bloggerApi("delete", bPath(m) + "/pages/" + encodeURIComponent(cleanIdDigits(pageId)) + "?useTrash=false", null);
}

// ---------- HTML helpers (`student-image` non-distorting, logo untouched when LOGO_URL blank, table cell safe) ----------

var STU_IMG_RE = /<img\b[^>]*\bclass\s*=\s*["'][^"']*\bstudent-image\b[^"']*["'][^>]*>/i;
var STU_IMG_ALT_RE = /<img\b[^>]*\balt\s*=\s*["']\s*Student Image\s*["'][^>]*>/i;
var LOGO_IMG_RE = /<img\b[^>]*\bid\s*=\s*["']certificationLogo["'][^>]*>/i;
var STU_IMG_STYLE = {
  "width": "100% !important", "height": "auto !important", "max-width": "240px !important",
  "max-height": "none !important", "display": "block !important", "margin": "0 auto !important"
};
var LOGO_PROPS = ["width", "height", "max-width", "max-height", "object-fit", "object-position", "aspect-ratio"];
var BLANK_PIXEL = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

function htmlEsc(s) { return text(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
function getTagAttr(tag, name) {
  var m = String(tag || "").match(new RegExp("\\s" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i"));
  if (!m) return "";
  return m[1] !== undefined ? m[1] : (m[2] !== undefined ? m[2] : (m[3] || ""));
}
function setTagAttr(tag, name, val) {
  var re = new RegExp("\\s" + name + "\\s*=\\s*(?:\"[^\"]*\"|'[^']*'|[^\\s>]+)", "i");
  var repl = " " + name + '="' + String(val).replace(/"/g, "&quot;") + '"';
  var s = String(tag);
  if (re.test(s)) return s.replace(re, function () { return repl; });
  return s.replace(/(\s*\/?>)$/, function (_, e) { return repl + e; });
}
function remAttr(tag, name) { return String(tag || "").replace(new RegExp("\\s" + name + "\\s*=\\s*(?:\"[^\"]*\"|'[^']*'|[^\\s>]+)", "gi"), ""); }
function setTagStyle(tag, decls) {
  var sm = String(tag).match(/\sstyle\s*=\s*(["'])([\s\S]*?)\1/i), st = sm ? sm[2] : "";
  Object.keys(decls).forEach(function (k) { st = st.replace(new RegExp("(^|;)\\s*" + escapeRe(k) + "\\s*:[^;]*", "gi"), "$1"); });
  st = st.replace(/;+/g, ";").replace(/^\s*;|\s*;$/g, "").trim();
  var p = [];
  if (st) p.push(st.replace(/;?\s*$/, ";"));
  Object.keys(decls).forEach(function (k) { p.push(k + ": " + decls[k] + ";"); });
  return setTagAttr(tag, "style", p.join(" "));
}
function removeTagStyle(tag, props) {
  var sm = String(tag).match(/\sstyle\s*=\s*(["'])([\s\S]*?)\1/i);
  if (!sm) return tag;
  var st = sm[2];
  props.forEach(function (k) { st = st.replace(new RegExp("(^|;)\\s*" + escapeRe(k) + "\\s*:[^;]*", "gi"), "$1"); });
  st = st.replace(/;+/g, ";").replace(/^\s*;|\s*;$/g, "").trim();
  if (!st) return remAttr(tag, "style");
  if (!/;\s*$/.test(st)) st += ";";
  return setTagAttr(tag, "style", st);
}

function driveFileId(v) {
  var raw = text(v);
  if (!raw) return "";
  if (/^[A-Za-z0-9_-]{15,}$/.test(raw)) return raw;
  var m = /(?:lh3\.googleusercontent\.com\/d\/|\/file\/d\/|[?&]id=)([A-Za-z0-9_-]{10,})/i.exec(raw);
  return m ? m[1] : "";
}
function normalizePhoto(v, width) {
  var raw = text(v), id = driveFileId(raw);
  if (id) { var w = Number(width) > 0 ? Math.round(width) : 1200; return { kind: "drive", fileId: id, url: "https://lh3.googleusercontent.com/d/" + id + "=w" + w }; }
  if (/^https?:\/\//i.test(raw)) return { kind: "other", fileId: "", url: raw };
  return { kind: "none", fileId: "", url: "" };
}
function samePhoto(a, b) {
  if (!text(a) || !text(b)) return false;
  if (text(a) === text(b)) return true;
  var ia = driveFileId(a);
  return !!ia && ia === driveFileId(b);
}

// Photo sa `.student-image` LANG — CSS `height:auto` (hindi tinatamaan ng 1200×630 television box na pumipipiit ng portrait):
function applyStudentPicture(html, srcUrl) {
  var c = String(html || ""), target = STU_IMG_RE.test(c) ? STU_IMG_RE : STU_IMG_ALT_RE;
  if (!target.test(c)) return { content: c, found: false, changed: false };
  var changed = false;
  var out = c.replace(target, function (tag) {
    var n = tag;
    if (srcUrl && getTagAttr(n, "src") !== srcUrl) { n = setTagAttr(n, "src", srcUrl); changed = true; }
    var bef = n;
    n = removeTagStyle(n, ["aspect-ratio", "object-fit"]);
    n = setTagStyle(n, STU_IMG_STYLE);
    n = setTagAttr(n, "width", "1200");
    n = remAttr(n, "height");
    if (n !== bef) changed = true;
    return n;
  });
  return { content: out, found: true, changed: changed };
}

// Logo rule: kapag `logoUrl` blank → `src` ng `#certificationLogo` ay HINDI GINAGALAWAN (mananatiling `5L3LOXc.png`!):
function applyLogoSafe(html, logoUrl, photoUrl) {
  var h = String(html || "");
  if (!LOGO_IMG_RE.test(h)) return { content: h, found: false, changed: false, overwritten: false };
  var changed = false, over = false;
  var out = h.replace(LOGO_IMG_RE, function (tag) {
    var n = tag, cur = getTagAttr(n, "src");
    if (photoUrl && samePhoto(cur, photoUrl)) {
      over = true;
      if (logoUrl) { n = setTagAttr(n, "src", logoUrl); changed = true; }
    } else if (logoUrl && cur !== logoUrl) { n = setTagAttr(n, "src", logoUrl); changed = true; }
    var bef = n;
    n = removeTagStyle(remAttr(remAttr(n, "width"), "height"), LOGO_PROPS);
    if (n !== bef) changed = true;
    return n;
  });
  return { content: out, found: true, changed: changed, overwritten: over };
}

// `<tr>` / `<td>` cells reader at writer — reliable kahit may attributes ang `<td>` at tags sa loob (`<b>`):
function trCells(html, trStart) {
  var re = /<td\b[^>]*>[\s\S]*?<\/td\s*>/gi, out = [], m;
  while ((m = re.exec(html)) !== null) {
    var w = m[0], o = w.indexOf(">"), cl = w.toLowerCase().lastIndexOf("</td");
    if (o < 0 || cl < o) continue;
    out.push({ inner: w.slice(o + 1, cl), start: trStart + m.index + o + 1, end: trStart + m.index + cl });
  }
  return out;
}
function labelCells(html, labelUpper) {
  var s = String(html || ""), re = /<tr\b[^>]*>[\s\S]*?<\/tr\s*>/gi, m, found = [];
  while ((m = re.exec(s)) !== null) {
    var cs = trCells(m[0], m.index);
    if (cs.length < 2) continue;
    var lbl = unescHtml(cs[0].inner).replace(/\s*:\s*$/, "").replace(/\s+/g, " ").toUpperCase();
    if (lbl === labelUpper) found.push(cs[1]);
  }
  return found;
}
function readCellVal(html, label) { var c = labelCells(html, String(label).toUpperCase()); return c.length ? text(unescHtml(c[0].inner)) : ""; }
function setCellVal(html, label, value) {
  var cells = labelCells(html, String(label).toUpperCase()), out = String(html || ""), changed = false, want = htmlEsc(value);
  for (var i = cells.length - 1; i >= 0; i--) {
    var c = cells[i], wrap = /^(\s*<(b|strong|span)\b[^>]*>)([\s\S]*?)(<\/\2\s*>\s*)$/i.exec(c.inner);
    var inner = wrap ? wrap[1] + want + wrap[4] : want;
    if (out.slice(c.start, c.end) !== inner) { out = out.slice(0, c.start) + inner + out.slice(c.end); changed = true; }
  }
  return { content: out, found: cells.length > 0, changed: changed };
}
function readPageFields(html) {
  var s = String(html || ""), im = (s.match(STU_IMG_RE) || s.match(STU_IMG_ALT_RE) || [""])[0], lg = (s.match(LOGO_IMG_RE) || [""])[0];
  var pw = /correctPassword\s*=\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)')/.exec(s);
  return {
    photo: getTagAttr(im, "src"), logo: getTagAttr(lg, "src"), name: readCellVal(s, "NAME"),
    program: readCellVal(s, "CERTIFICATION PROGRAM"), membershipNo: readCellVal(s, "MEMBERSHIP NUMBER"),
    since: readCellVal(s, "SINCE"), validUntil: readCellVal(s, "VALID UNTIL"), dateOfMembership: readCellVal(s, "DATE OF MEMBERSHIP"),
    finalGrade: readCellVal(s, "FINAL GRADE"), password: pw ? (pw[1] !== undefined ? pw[1] : pw[2]) : ""
  };
}
function sanitizePassword(v) { return text(v).replace(/[^A-Za-z0-9._-]/g, "").slice(0, 40); }
function generatePassword(lastName, certNo) {
  var nm = text(lastName), cn = text(certNo);
  if (!nm || !cn) return "";
  var letters = nm.normalize("NFC").replace(/[^\p{L}]/gu, "");
  if (!letters) return "";
  return (letters.charAt(0).toUpperCase() + letters.slice(1, 3).toLowerCase()) + cn.slice(-3);
}
function formatGrade(value, scale) {
  if (value === null || value === undefined) return "";
  var raw = text(value);
  if (!raw) return "";
  if (/%$/.test(raw)) return raw; // `93.53%` stays `93.53%`!
  var n = Number(raw.replace(/,/g, ""));
  if (!isFinite(n)) return raw;
  var outOf = Number(scale) > 0 ? Number(scale) : 100;
  if (outOf !== 100) return ((n / outOf) * 100).toFixed(2) + "%";
  if (n >= 0 && n <= 1) return (n * 100).toFixed(2) + "%";
  if (n > 1 && n <= 100) return n.toFixed(2) + "%"; // `92.6` → `92.60%` (HINDI `9260%`!)
  return raw;
}
function gradePctNum(v, scale) { var m = /^(\d+(?:\.\d+)?)%$/.exec(formatGrade(v, scale)); return m ? Number(m[1]) : NaN; }

// Phase 4 details updates — HINDI kasama ang `SINCE`/`DATE OF MEMBERSHIP`/`VALID UNTIL` (dates ay nasa separate menu):
function replaceDetailsOnly(content, d, opts) {
  var o = d || opts || {}, out = String(content || ""), origOut = out, fields = [], notes = [];
  if (o.photoSrc) {
    var p = applyStudentPicture(out, o.photoSrc); out = p.content;
    if (!p.found) notes.push("no student-image tag on page"); else if (p.changed) fields.push("photo");
  }
  if (text(o.membershipNo)) {
    var r1 = setCellVal(out, "MEMBERSHIP NUMBER", o.membershipNo); out = r1.content;
    if (!r1.found) notes.push("no MEMBERSHIP NUMBER cell"); else if (r1.changed) fields.push("membership number");
  }
  if (text(o.finalGrade)) {
    var r2 = setCellVal(out, "FINAL GRADE", o.finalGrade); out = r2.content;
    if (!r2.found) notes.push("no FINAL GRADE cell"); else if (r2.changed) fields.push("final grade");
  }
  if (text(o.password)) {
    var safe = sanitizePassword(o.password);
    var re = /correctPassword\s*=\s*(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/;
    if (!re.test(out)) notes.push("no correctPassword on page");
    else {
      var want = "correctPassword = " + JSON.stringify(safe), beforePw = out;
      out = out.replace(re, function () { return want; });
      if (out !== beforePw) fields.push("password");
    }
  }
  if (text(o.cleanInnerName)) {
    var r3 = setCellVal(out, "NAME", o.cleanInnerName); out = r3.content;
    if (!r3.found) notes.push("no NAME cell"); else if (r3.changed) fields.push("clean inner NAME:");
  }
  var lg = applyLogoSafe(out, text(o.logoUrl), o.photoSrc); out = lg.content;
  if (lg.changed) fields.push("logo style");
  if (lg.overwritten && !text(o.logoUrl)) notes.push("Logo on page is showing student photo — `LOGO_URL` in SETTINGS is blank, so I did not change the `src`!");
  return { content: out, fields: fields, notes: notes, changed: out !== String(content || "") };
}

function replaceDatesOnly(content, sinceText, untilText) {
  var out = String(content || ""), fields = [], list = [["SINCE", sinceText], ["DATE OF MEMBERSHIP", sinceText], ["VALID UNTIL", untilText]];
  list.forEach(function (p) {
    if (!text(p[1])) return;
    var r = setCellVal(out, p[0], p[1]); out = r.content;
    if (r.changed) fields.push(p[0]);
  });
  return { content: out, fields: fields, changed: out !== String(content || "") };
}

// Bagong pages (`Create Pages` sa Phase 2A lang) — dates mula sa `BLOG DATES` o `SETTINGS` initial (pinapakita muna sa Preview):
function newPageContentHtml(o) {
  var out = text(o.templateHtml) || PAGE_TEMPLATE, notes = [];
  out = applyStudentPicture(out, text(o.photoUrl) || BLANK_PIXEL).content;
  var cells = [
    ["NAME", o.name], ["CERTIFICATION PROGRAM", o.programName], ["MEMBERSHIP NUMBER", o.membershipNo],
    ["FINAL GRADE", o.finalGrade], ["SINCE", o.since], ["VALID UNTIL", o.until], ["DATE OF MEMBERSHIP", o.since]
  ];
  cells.forEach(function (c) {
    if (!text(c[1])) return;
    var r = setCellVal(out, c[0], c[1]); out = r.content;
    if (!r.found) notes.push("no " + c[0] + " on template");
  });
  if (text(o.password)) {
    var re = /correctPassword\s*=\s*(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/;
    if (re.test(out)) out = out.replace(re, function () { return "correctPassword = " + JSON.stringify(sanitizePassword(o.password)); });
  }
  // Sa BAGONG pages lang: gamitin ang `NEW_PAGE_LOGO_URL` (`https://i.imgur.com/5L3LOXc.png` default ng CSA logo):
  out = applyLogoSafe(out, text(o.logoUrl), text(o.photoUrl)).content;
  return { content: out, notes: notes };
}


// ===================== FILE: 04_setup_sources.js =====================
// ======================================================================
// 04. SETUP & HEALTH (3 items), Sync SOURCE / PROGRAM mirrors, MAPS suggestions,
//     reference loaders at `SCHEDULE` / `BLOG DATES` helpers
// ======================================================================

var SETTINGS_DEFAULTS = [
  ["BLOG_ID", CFG.BLOG_ID_DEFAULT, "Blog ID of acti-passers.com (text @)"],
  ["BLOG_URL", CFG.BLOG_URL_DEFAULT, "Public base URL of the blog"],
  ["INTAKE_SOURCE_ID", CFG.INTAKE_SOURCE_DEFAULT, "ACTI REGISTRATION (1Yzru0) — SOURCE tab READ-ONLY for registration details"],
  ["INTAKE_TAB", "SOURCE", "Tab in INTAKE_SOURCE_ID (30 cols; row 2 legend skipped because non-email)"],
  ["INTAKE_MASTER_ID", CFG.MASTER_SOURCE_DEFAULT, "18Rk (READ-ONLY) — PROGRAM `GROUPS` batch mirror, FOR BLOGGER PAGE ID hints (1Yzru0 has no PROGRAM tab!); you can change to the 1jEI ID"],
  ["UPDATES_SOURCE_ID", CFG.UPDATES_SOURCE_DEFAULT, "16ZF NEW BLOGGER UPDATE — READ-ONLY for the Phase 4 Blogger Updates pull"],
  ["UPDATES_SOURCE_TAB", "Sheet1", "Tab in 16ZF"],
  ["QR_FOLDER_ID", CFG.QR_FOLDER_DEFAULT, "Google Drive folder where ALL generated QR PNGs are saved (QR UPLOADING)"],
  ["QR_SIZE", "600", "QR PNG size in pixels (200–2000)"],
  ["QR_SUBFOLDER_BY_BATCH", "YES", "YES = per-batch subfolder inside QR_FOLDER_ID (e.g. QR UPLOADING / CSA BATCH 18). NO = directly in root"],
  ["QR_REPLACE_EXISTING", "OFF", "OFF = existing QR is not touched when `QR PAGE URL` still matches the current page URL on Blogger"],
  ["MEMBERSHIP_START", "October 15, 2026", "Initial SINCE for NEW pages only when there is no match in BLOG DATES (not used in Phase 4 Blogger Updates)"],
  ["MEMBERSHIP_END", "October 15, 2028", "Initial VALID UNTIL for NEW pages only (or SINCE + 2 years)"],
  ["MEMBERSHIP_PASSWORD", "123123", "Initial password for NEW pages only when the student has no CERT NO. yet"],
  ["POSTER_WINDOW_DAYS", "10", "Window in days for FOR POSTER (THIS WEEK)"],
  ["EMAIL_SENDER_NAME", "ACTI Board of Examination", "Sender display name on result emails"],
  ["EMAIL_REPLY_TO", "examresults@acti.ph", "Reply-To address on result emails"],
  ["EMAIL_APPEND_PASSWORD", "OFF", "OFF by default (the email template itself already explains the password formula)"],
  ["LOGO_URL", "", "LEAVE BLANK = existing page logos are NEVER replaced (CSA logo 5L3LOXc.png stays as is)!"],
  ["PASSWORD_MODE", "PRESERVE", "PRESERVE (default): non-blank sheet PASSWORDD/PASSWORD is used; blank -> do not touch page password. DEL_RULE = build from surname + last 3 of cert no. NEVER = never change password."],
  ["ACTIVE_PROGRAM", "CSA", "Default program code shown in the UI"],
  ["ACTIVE_BATCH", "CSA BATCH 18", "Default GROUPS / batch shown in the UI"],
  ["PAUSED", "NO", "YES = immediately stop all queue / batch apply loops at the next chunk"],
  ["SCHEDULE_SOURCE_ID", "", "Optional external SCHEDULE spreadsheet ID (read-only). Your V2 SCHEDULE tab is always prioritized and never cleared!"],
  ["TEMPLATE_PAGE_ID", "", "Optional Blogger template page ID for Create Pages. Leave blank to use the built-in ACTI template"],
  ["NEW_PAGE_LOGO_URL", "https://i.imgur.com/5L3LOXc.png", "Logo for NEW pages only (existing pages do not use this)"],
  ["PHOTO_WIDTH", "1200", "Width parameter of lh3 Drive image link on .student-image (`=w1200`)"],
  ["PASSING_GRADE", "75", "Passing grade (75) used only as fallback on GRADE when RESULT is blank/unreadable"]
];

// Action 1: `setupTabs` — missing tabs/headers/SETTINGS keys lang, HINDI binubura ang laman!
function actionSetupTabs() {
  var ss = v2Book(), created = [], hdrFixed = [], keysAdded = [];
  TABS_SPEC.forEach(function (sp) {
    var sh = ss.getSheetByName(sp.name);
    if (!sh) {
      sh = ss.insertSheet(sp.name);
      sh.getRange(1, 1, 1, sp.headers.length).setValues([sp.headers.slice()]).setFontWeight("bold");
      sh.setFrozenRows(1);
      created.push(sp.name);
    } else {
      assertOwnTab(sh);
      var lastC = Math.max(sh.getLastColumn(), sp.headers.length, 1);
      var r1 = sh.getRange(1, 1, 1, lastC).getDisplayValues()[0];
      var anyH = r1.some(function (c) { return text(c) !== ""; });
      if (!anyH) {
        sh.getRange(1, 1, 1, sp.headers.length).setValues([sp.headers.slice()]).setFontWeight("bold");
        hdrFixed.push(sp.name);
      }
      if (sh.getFrozenRows() === 0 && sp.name !== "START HERE") sh.setFrozenRows(1);
    }
    // `@` formats sa V2 ID/CERT columns:
    var lc2 = Math.max(sp.headers.length, sh.getLastColumn());
    var hs = sh.getRange(1, 1, 1, lc2).getDisplayValues()[0];
    for (var c = 0; c < hs.length; c++) {
      var hu = normHead(hs[c]);
      if (hu === "PAGE ID" || hu === "CERT NO." || hu === "CERT. NO." || hu === "CERT NUMBER" || hu === "QR FILE ID") {
        sh.getRange(2, c + 1, Math.min(Math.max(sh.getMaxRows(), 1000), 3000) - 1, 1).setNumberFormat("@");
      }
    }
  });
  // SETTINGS defaults missing keys lang:
  var sSh = v2Sheet("SETTINGS", true);
  var kVals = sSh.getRange(1, 1, Math.max(1, sSh.getLastRow()), 1).getDisplayValues(), have = {};
  for (var i = 1; i < kVals.length; i++) { var k = up(kVals[i][0]); if (k) have[k] = true; }
  var nextR = sSh.getLastRow() + 1;
  SETTINGS_DEFAULTS.forEach(function (d) {
    if (!have[d[0]]) {
      sSh.getRange(nextR, 1, 1, 3).setValues([[d[0], d[1], d[2]]]);
      nextR++; keysAdded.push(d[0]);
    }
  });
  // Make sure BLOG_ID value cell is text (`@`):
  var sv = sSh.getRange(1, 1, Math.max(2, sSh.getLastRow()), 2).getDisplayValues();
  for (var j = 1; j < sv.length; j++) if (up(sv[j][0]) === "BLOG_ID") sSh.getRange(j + 1, 2).setNumberFormat("@").setValue(text(sv[j][1]));
  SpreadsheetApp.flush();
  logRow("setup", "SETUP TABS & HEADERS", "Created " + created.length + " tabs; filled blank headers on " + hdrFixed.length + "; added " + keysAdded.length + " missing SETTINGS keys (no existing values were deleted).");
  flushLogs();
  return {
    ok: true, mode: "done", title: "Setup Tabs & Headers — DONE",
    summary: { createdTabs: created.length, headersFilled: hdrFixed.length, settingsKeysAdded: keysAdded.length },
    message: "All V2 tabs and headers are complete (nothing existing was damaged — only missing pieces were added). The `SOURCE` and `PROGRAM` mirrors are refreshed only when you click `Sync SOURCE & PROGRAM`.",
    details: { createdTabs: created, headersFilled: hdrFixed, addedSettingsKeys: keysAdded },
    links: [{ label: "Open ACTI BLOGGER V2 workbook", url: "https://docs.google.com/spreadsheets/d/" + CFG.V2_SS_ID + "/edit" }, { label: "Open V2 SETTINGS", url: v2TabUrl("SETTINGS") }]
  };
}

// Action 2: `loadRefs` — 136 SCHOOLS (+ clean address) at 127 COURSES mula sa embedded verified seeds (`17th5`).
function actionLoadRefs() {
  var sRows = SEED_SCHOOLS.map(function (p) { return [text(p[0]), text(p[1])]; });
  var cRows = SEED_COURSES.map(function (c) { return [text(c)]; });
  var sUrl = writeV2Full("SCHOOLS", ["SCHOOL", "ADDRESS"], sRows, { clearWidth: 2, minClearRows: 150 });
  var cUrl = writeV2Full("COURSES", ["COURSE"], cRows, { clearWidth: 1, minClearRows: 140 });
  logRow("setup", "LOAD SCHOOLS/COURSES REF", "Loaded " + sRows.length + " SCHOOLS and " + cRows.length + " COURSES into V2 reference tabs (embedded verified seeds).");
  flushLogs();
  return {
    ok: true, mode: "done", title: "Load SCHOOLS & COURSES — DONE",
    summary: { schools: sRows.length, courses: cRows.length },
    message: sRows.length + " SCHOOLS (with location address in column B such as `Manila, Metro Manila`) and " + cRows.length + " COURSES are loaded inside V2! These are used as the canonical school/course reference lists, and `maps` suggestions are generated only for names that do not match them yet.",
    links: [{ label: "Open V2 SCHOOLS", url: sUrl }, { label: "Open V2 COURSES", url: cUrl }]
  };
}

// Action 3: `health` — READ-ONLY sa lahat ng sheets, Blogger (`GET` lang), Drive (info lang), at Gmail quota.
function actionHealth() {
  var m = settingsMap(), checks = [];
  function add(name, ok, detail, warnOnly) { checks.push({ label: name, ok: !!ok, warnOnly: !!warnOnly, detail: detail || "" }); }
  add("V2 Workbook lock (`" + CFG.V2_SS_ID + "`)", CFG.V2_SS_ID === "1xaW06oAS7CbrbIGk-Bkg6EWedyHK3m0l4GSwOUURWVY",
    "All writes made by this script go ONLY to this V2 workbook (`assertOwnTab` guard). The engine never calls `getActiveSpreadsheet()` so it works cleanly in Web App `doPost` requests!");

  var ss = v2Book(), missT = [];
  TABS_SPEC.forEach(function (sp) { if (!ss.getSheetByName(sp.name)) missT.push(sp.name); });
  var wkSh = ss.getSheetByName("FOR POSTER (THIS WEEK)"), wkCols = 0;
  if (wkSh) { var wkHdr = wkSh.getRange(1, 1, 1, Math.max(17, wkSh.getLastColumn())).getDisplayValues()[0]; for (var c = 0; c < wkHdr.length; c++) if (normHead(wkHdr[c]) === normHead(specForTab("FOR POSTER (THIS WEEK)").headers[c] || "___")) wkCols++; }
  add("23 V2 tabs + `FOR POSTER (THIS WEEK)` = 16 cols (A–P)", missT.length === 0 && wkCols === 16,
    missT.length ? ("Missing tabs: " + missT.join(", ") + " — click Setup Tabs.") : (wkCols !== 16 ? "`FOR POSTER (THIS WEEK)` does not have 16 columns — click Setup Tabs." : "All 23 tabs are present; `FOR POSTER (THIS WEEK)` has 16 columns A–P."));

  var srcId = sVal(m, "INTAKE_SOURCE_ID", CFG.INTAKE_SOURCE_DEFAULT), tabSrc = sVal(m, "INTAKE_TAB", "SOURCE") || "SOURCE";
  try {
    var es = SpreadsheetApp.openById(srcId); // READ-ONLY `openById`!
    var hasT = !!es.getSheetByName(tabSrc);
    add("ACTI REGISTRATION (`1Yzru0` SOURCE — READ-ONLY)", hasT, "Opened read-only: `" + es.getName() + "` (`" + srcId + "`), tab `" + tabSrc + "`: " + (hasT ? "found ✓" : "MISSING ✗"), true);
  } catch (e) { add("ACTI REGISTRATION (`1Yzru0` — read-only)", false, "Could not open via `openById`: " + e.message + " — share this spreadsheet as **Viewer** with the Google account running Apps Script (read-only access is all it needs!).", true); }

  var mId = sVal(m, "INTAKE_MASTER_ID", CFG.MASTER_SOURCE_DEFAULT);
  try {
    var em = SpreadsheetApp.openById(mId); // READ-ONLY
    add("INTAKE_MASTER (`" + mId.slice(0, 6) + "…` — `PROGRAM` GROUPS, read-only)", !!em.getSheetByName("PROGRAM"),
      "`" + em.getName() + "` — tab `PROGRAM` (`GROUPS` batch labels): " + (em.getSheetByName("PROGRAM") ? "found ✓" : "missing ✗") + ". (Note: `1Yzru0` has no `PROGRAM` tab, so batches come from `18Rk` or `1jEI`.)", true);
  } catch (e2) { add("INTAKE_MASTER (`PROGRAM` `GROUPS` source — read-only)", false, e2.message, true); }

  var uId = sVal(m, "UPDATES_SOURCE_ID", CFG.UPDATES_SOURCE_DEFAULT), uTab = sVal(m, "UPDATES_SOURCE_TAB", "Sheet1") || "Sheet1";
  try {
    var eu = SpreadsheetApp.openById(uId); // READ-ONLY
    add("16ZF (`UPDATES_SOURCE_ID` — READ-ONLY)", !!eu.getSheetByName(uTab), "`" + eu.getName() + "` tab `" + uTab + "`: " + (eu.getSheetByName(uTab) ? "found ✓" : "missing ✗"), true);
  } catch (e3) { add("16ZF (`UPDATES_SOURCE_ID` — read-only)", false, e3.message + " — share `16ZF` as Viewer with the script account for the 16ZF source option.", true); }

  // Blogger checks via `GET` lang (`UrlFetchApp` na may `blogger` scope):
  try {
    var bid = blogIdString(m), gb = bGetBlog(m), adm = bGetAdminProbe(m);
    var bDetail = (gb.ok && gb.data ? "Blog: `" + text(gb.data.name) + "` (" + text(gb.data.url) + ") ID " + bid + ". " : ("getBlog failed HTTP " + gb.status + ": " + gb.message + ". ")) +
      (adm.ok ? "Admin `pages.list` (`view=ADMIN`, LIVE + DRAFT) is OK ✓ — this account has Blog Admin access!" : "Admin `pages.list` failed (HTTP " + adm.status + "): " + adm.message + (adm.disabled ? " (Blogger API v3 must be ENABLED in the Google Cloud project of this Apps Script — see the enable link above!)" : " — the script account must be a Blog Admin."));
    add("Blogger API v3 at Blog Admin access", gb.ok && adm.ok, bDetail);
  } catch (eB) { add("Blogger API check", false, String(eB.message || eB)); }

  // Drive QR folder check (`DriveApp.getFolderById` — READ-ONLY, hindi gumagawa ng file):
  var qrId = sVal(m, "QR_FOLDER_ID", CFG.QR_FOLDER_DEFAULT);
  try {
    var qf = DriveApp.getFolderById(qrId);
      add("Drive QR destination folder (`QR UPLOADING`)", true, "Opened: `" + qf.getName() + "` (`" + qrId + "`) — all generated QR PNGs will be saved here! (`QR_SUBFOLDER_BY_BATCH` = `" + up(sVal(m, "QR_SUBFOLDER_BY_BATCH", "YES")) + "`: " + (up(sVal(m, "QR_SUBFOLDER_BY_BATCH", "YES")) !== "NO" ? "organized into per-batch subfolders inside it" : "all saved directly in the root of this folder") + ".) The script account needs Editor permission on it.", true);
  } catch (eQ) { add("Drive QR destination folder (`QR UPLOADING`)", false, "Could not open the Drive folder: " + eQ.message + " — share it as Editor with the script account or change `QR_FOLDER_ID` in SETTINGS.", true); }

  var qMail = -1;
  try { qMail = MailApp.getRemainingDailyQuota(); } catch (eMail) {}
  add("Email daily sending quota (`MailApp`)", true, qMail >= 0 ? ("Remaining recipients today: **" + qMail + "** (checked via `MailApp.getRemainingDailyQuota()` — no email was sent).") : "Could not read quota — make sure `appsscript.json` includes the `script.send_mail` scope.", true);

  var apiSecretSet = !!PropertiesService.getScriptProperties().getProperty("BV2_API_SECRET");
  add("Apps Script Web App `doPost` API secret (`BV2_API_SECRET`)", true,
    apiSecretSet ? "Secret is set in Script Properties — make sure the same value is saved as `BLOGGER_V2_GAS_TOKEN` in Vercel!" : "Reminder: Set `BV2_API_SECRET` in Apps Script Script Properties (by running `setupWebToken`) and set `BLOGGER_V2_GAS_TOKEN` in Vercel so Control Center can connect!", true);

  add("Queue `PAUSED` switch in V2 `SETTINGS`", true,
    "`PAUSED` = **" + (isPaused() ? "YES (queues are paused — apply loops will stop!)" : "NO (queues are running)") + "`. Logo policy (`LOGO_URL`): " + (sVal(m, "LOGO_URL", "") || "BLANK (existing page logos are never replaced — `5L3LOXc.png` stays!)") + ". Password mode: `" + up(sVal(m, "PASSWORD_MODE", "PRESERVE")) + "`.", true);

  var allMustOk = true;
  checks.forEach(function (c) { if (!c.warnOnly && !c.ok) allMustOk = false; });
  logRow("health", "HEALTH CHECK", "Pass=" + allMustOk + " (V2-only writes, external read-only)");
  flushLogs();
  return { ok: true, mode: "done", pass: allMustOk, title: "Health Check — " + (allMustOk ? "PASS" : "Needs Setup"), checks: checks, links: [{ label: "Open ACTI BLOGGER V2 sheet", url: v2TabUrl("SETTINGS") }] };
}

// Action 4: `syncSource` — sariling V2 `SOURCE` (mula ACTI REGISTRATION `1Yzru0`) at V2 `PROGRAM` (mula `INTAKE_MASTER_ID` `18Rk` — `GROUPS` dito!).
// Lahat ng external ay READ-ONLY (`readExtValues` ay puro `getDisplayValues()`/`getValues()` — walang writes sa kanila!).
// V2 `SCHEDULE` manual tab ay HINDI tinatamaan nito kailanman!
function actionSyncSource() {
  var m = settingsMap();
  var srcId = sVal(m, "INTAKE_SOURCE_ID", CFG.INTAKE_SOURCE_DEFAULT), tabName = sVal(m, "INTAKE_TAB", "SOURCE") || "SOURCE";
  var src = readExtValues(srcId, tabName, 30, [14, 24]); // col O (14) 2X2 at col Y (24) signature — parehong richText-safe!
  var h30 = specForTab("SOURCE").headers;
  // Kuha mula sa source headers ang 30 kung kumpleto naman:
  var useH = (src.headers && src.headers.length >= 30) ? src.headers.slice(0, 30).map(function (x) { return String(x).replace(/[\r\n]+/g, "\n"); }) : h30;
  // Hanapin ang Email column (`Email Address` sa col B index 1):
  var emIdx = 1;
  for (var i = 0; i < src.headers.length; i++) { var hk = hkey(src.headers[i]); if (hk === "EMAILADDRESS" || hk === "EMAIL") { emIdx = i; break; } }
  var mirror = [], skipped = 0;
  for (var r = 0; r < src.rows.length; r++) {
    var row = src.rows[r].slice(0, 30);
    while (row.length < 30) row.push("");
    var em = normEmail(row[emIdx]);
    if (!isEmail(em)) { skipped++; continue; } // skips row 2 legend ("Means Need to Text")!
    row[emIdx] = em;
    mirror.push(row);
  }
  var sUrl = writeV2Full("SOURCE", useH.length === 30 ? useH : h30, mirror, { clearWidth: 30 });
  logRow("sync", "SYNC SOURCE (read-only ACTI REGISTRATION)", "Mirrored " + mirror.length + " SOURCE rows into V2 from " + srcId + " (`" + tabName + "`). Skipped " + skipped + " non-email/legend rows.");

  var masterId = sVal(m, "INTAKE_MASTER_ID", CFG.MASTER_SOURCE_DEFAULT);
  var pCount = 0, gCounts = {}, pUrl = v2TabUrl("PROGRAM"), noteP = "";
  try {
    var pm = readExtValues(masterId, "PROGRAM", 7, [5, 6]); // PROGRAM 7 cols, MANUAL 2X2 col 5, MANUAL SIGNATURE col 6
    var pRows = [], pH = specForTab("PROGRAM").headers;
    pm.rows.forEach(function (r) {
      var pr = [cleanOneLine(r[0]), cleanOneLine(r[1]), normEmail(r[2]), cleanOneLine(r[3]), cleanOneLine(r[4]), cleanOneLine(r[5]), cleanOneLine(r[6])];
      if (!pr[0] && !pr[1] && !pr[2] && !pr[3]) return;
      pRows.push(pr);
      var g = pr[3] || "(NO GROUP)";
      gCounts[g] = (gCounts[g] || 0) + 1;
    });
    pCount = pRows.length;
    pUrl = writeV2Full("PROGRAM", pH, pRows, { clearWidth: 7, textCols: [4] }); // CERT NUMBER col E `@`
  } catch (eP) { noteP = "Could not mirror `PROGRAM` from `INTAKE_MASTER_ID` (" + eP.message + "). If you are using `1jEI` or `18Rk`, check `INTAKE_MASTER_ID` in V2 `SETTINGS` and make sure the script account has Viewer access to it!"; }

  // External SCHEDULE info (read-only lang — para malaman ng user na 0 rows ito ngayon):
  var schedInfo = "";
  try {
    var sId = sVal(m, "SCHEDULE_SOURCE_ID", "") || masterId;
    var sExt = readExtValues(sId, "SCHEDULE", 9);
    var validS = sExt.rows.filter(function (r) { return text(r[0]) || text(r[5]) || text(r[6]); }).length;
    schedInfo = "External `SCHEDULE` (" + sId.slice(0, 6) + "…) has **" + validS + "** valid rows." + (validS === 0 ? " It currently has headers only — enter real exam dates on the **`SCHEDULE` tab of your V2 workbook** (9 columns: `PROGRAM CODE, PROGRAM, BATCH, REGISTRATION UNTIL, REVIEW PERIOD, EXAM DATE, EXTENDED DATE, NOTE, EXTENDED BY`). Sync never clears V2 `SCHEDULE`, and V2 `SCHEDULE` is always prioritized!" : "");
  } catch (eS) { schedInfo = "External `SCHEDULE` could not be read (" + eS.message + ") — you can type exam dates directly into the V2 `SCHEDULE` tab!"; }

  flushLogs();
  return {
    ok: true, mode: "done", title: "Sync SOURCE from ACTI Registration — DONE",
    summary: { sourceRowsMirrored: mirror.length, skippedNonEmail: skipped, programRowsMirrored: pCount, groupsCount: Object.keys(gCounts).length },
    message: "The `SOURCE` mirror in V2 comes from ACTI REGISTRATION (`" + srcId + "` tab `SOURCE` — READ-ONLY). `PROGRAM` (`GROUPS` batches and `MANUAL 2X2`/`MANUAL SIGNATURE`) comes from `INTAKE_MASTER_ID` (`" + masterId.slice(0, 6) + "…` — also READ-ONLY, because `1Yzru0` has no `PROGRAM` tab!). Your V2 `SCHEDULE` tab was not changed!" + (noteP ? "\n\nNote: " + noteP : "") + "\n\n" + schedInfo,
    groupCounts: gCounts,
    links: [
      { label: "Open V2 SOURCE mirror", url: sUrl }, { label: "Open V2 PROGRAM mirror (`GROUPS`)", url: pUrl },
      { label: "Open V2 SCHEDULE (enter exam dates here!)", url: v2TabUrl("SCHEDULE") }
    ]
  };
}

// Reference data para sa poster & roster: SCHOOLS (136 sa V2 tab + seeds fallback), COURSES (127), at `APPROVED` mula sa `maps` tab.
function getRefData() {
  var schG = readV2Table("SCHOOLS", 2, []), byS = {}, ordS = [];
  SEED_SCHOOLS.forEach(function (p) { var k = lettersKey(p[0]); if (!byS[k]) { byS[k] = { name: p[0], addr: p[1] }; ordS.push(k); } });
  schG.rows.forEach(function (r) {
    var nm = text(r[0]), ad = cleanOneLine(r[1]); if (!nm) return;
    var k = lettersKey(nm);
    if (!byS[k]) { byS[k] = { name: nm, addr: ad }; ordS.push(k); } else if (ad) byS[k].addr = ad;
  });
  var sPairs = ordS.map(function (k) { return [byS[k].name, byS[k].addr]; });

  var cG = readV2Table("COURSES", 1, []), cSeen = {}, cList = [];
  SEED_COURSES.forEach(function (c) { var k = courseKey(c); if (k && !(k in cSeen)) { cSeen[k] = true; cList.push(text(c)); } });
  cG.rows.forEach(function (r) { var c = text(r[0]); var k = courseKey(c); if (k && !(k in cSeen)) { cSeen[k] = true; cList.push(c); } });

  // Approved manual mappings sa V2 `maps` tab (`STATUS = APPROVED` at `APPROVED VALUE` non-blank):
  var mG = readV2Table("maps", 6, []), appS = {}, appC = {};
  mG.rows.forEach(function (r) {
    if (up(r[4]) !== "APPROVED") return;
    var kind = up(r[0]), raw = text(r[1]), ap = text(r[5]);
    if (!raw || !ap) return;
    if (kind === "SCHOOL") appS[lettersKey(raw)] = ap;
    else if (kind === "COURSE") appC[lettersKey(raw)] = ap;
  });
  return {
    schoolPairs: sPairs, schoolLookup: buildSchoolLookup(sPairs), schoolNames: sPairs.map(function (p) { return p[0]; }),
    courseList: cList, courseLookup: buildCourseLookup(cList), appSchool: appS, appCourse: appC
  };
}

function applyRefToRaw(schoolRaw, courseRaw, schoolAddrRaw, ref) {
  var sRaw = cleanOneLine(schoolRaw), cRaw = cleanOneLine(courseRaw), sKey = lettersKey(sRaw), cKey = lettersKey(cRaw);
  var offSch = "", schAddr = cleanOneLine(schoolAddrRaw);
  if (ref.appSchool[sKey]) {
    offSch = up(ref.appSchool[sKey]);
    if (ref.schoolLookup[lettersKey(offSch)] && ref.schoolLookup[lettersKey(offSch)].addr) schAddr = ref.schoolLookup[lettersKey(offSch)].addr;
  } else if (ref.schoolLookup[sKey]) {
    offSch = ref.schoolLookup[sKey].name;
    if (ref.schoolLookup[sKey].addr) schAddr = ref.schoolLookup[sKey].addr;
  }
  var offCourse = "";
  if (ref.appCourse[cKey]) offCourse = up(ref.appCourse[cKey]);
  else if (ref.courseLookup[courseKey(cRaw)]) offCourse = ref.courseLookup[courseKey(cRaw)];
  return {
    school: offSch || up(sRaw), address: schAddr || "", course: offCourse || up(cRaw),
    schoolOfficial: !!(offSch), courseOfficial: !!(offCourse)
  };
}

// Action 5: `refreshMaps` — lalagyan lang ng SUGGESTIONS ang mga school/course mula sa SOURCE na HINDI exact/normalized match sa 136/127!
// Hindi kailanman ina-apply nang kusa ang `SUGGESTED OFFICIAL` — dapat `STATUS` = `APPROVED` mula sa iyo!
function actionRefreshMaps(p) {
  var srcWrap = getWorkingSourceRecords(settingsMap()), srcRecs = srcWrap.records, ref = getRefData();
  var shM = v2Sheet("maps", true), lastR = Math.max(2, shM.getLastRow());
  var oldM = shM.getRange(1, 1, lastR, 6).getDisplayValues(), prev = {};
  for (var i = 1; i < oldM.length; i++) prev[up(oldM[i][0]) + "|" + lettersKey(oldM[i][1])] = { st: up(oldM[i][4]) || "REVIEW", ap: text(oldM[i][5]) };

  var cRaw = {}, sRaw = {};
  srcRecs.forEach(function (r) {
    var cv = cleanOneLine(r.courseRaw), sv = cleanOneLine(r.schoolRaw);
    if (cv && !cRaw[lettersKey(cv)]) cRaw[lettersKey(cv)] = cv;
    if (sv && !sRaw[lettersKey(sv)]) sRaw[lettersKey(sv)] = sv;
  });
  var rows = [], st = { cMatch: 0, cRev: 0, sMatch: 0, sRev: 0, approvedKept: 0 };
  Object.keys(cRaw).sort(function (a, b) { return cRaw[a].localeCompare(cRaw[b]); }).forEach(function (k) {
    var raw = cRaw[k], matched = ref.courseLookup[courseKey(raw)], pr = prev["COURSE|" + k];
    if (matched && (!pr || pr.st !== "APPROVED")) { st.cMatch++; return; }
    var sg = matched ? { name: matched, score: 100 } : bestSuggestion(raw, ref.courseList);
    rows.push(["COURSE", raw, sg.name, sg.score, pr ? pr.st : "REVIEW", pr ? pr.ap : ""]);
    if (pr && pr.st === "APPROVED") st.approvedKept++;
    st.cRev++;
  });
  Object.keys(sRaw).sort(function (a, b) { return sRaw[a].localeCompare(sRaw[b]); }).forEach(function (k) {
    var raw = sRaw[k], matched = ref.schoolLookup[k], pr = prev["SCHOOL|" + k];
    if (matched && (!pr || pr.st !== "APPROVED")) { st.sMatch++; return; }
    var sg = matched ? { name: matched.name, score: 100 } : bestSuggestion(raw, ref.schoolNames);
    rows.push(["SCHOOL", raw, sg.name, sg.score, pr ? pr.st : "REVIEW", pr ? pr.ap : ""]);
    if (pr && pr.st === "APPROVED") st.approvedKept++;
    st.sRev++;
  });
  writeV2Full("maps", specForTab("maps").headers, rows, { clearWidth: 6 });
  logRow(p && p.by || "sync", "REFRESH MAPS", rows.length + " review rows in `maps` (suggestions only — only `APPROVED` rows are used on posters).");
  flushLogs();
  var sample = rows.slice(0, 80);
  return {
    ok: true, mode: "done", title: "Refresh MAPS Suggestions — DONE",
    summary: { reviewRows: rows.length, courseMatched: st.cMatch, schoolMatched: st.sMatch, approvedKept: st.approvedKept },
    message: "This tab `maps` in V2 lists raw school/course names that did not match the 136 SCHOOLS / 127 COURSES reference lists. `SUGGESTED OFFICIAL` and `SCORE` are **suggestions only** — they are never automatically applied to `FOR POSTER`! To use one: type or confirm the official name in column F (`APPROVED VALUE`) and set `STATUS` (col E) to `APPROVED`. Schools not in the 136 list are NOT blocked on posters!",
    columns: ["Kind", "Raw value in SOURCE", "Suggested (hint only)", "Score %", "Status", "Approved value"],
    rows: sample,
    links: [{ label: "Open V2 `maps` tab", url: v2TabUrl("maps") }, { label: "Open V2 SCHOOLS list", url: v2TabUrl("SCHOOLS") }, { label: "Open V2 COURSES list", url: v2TabUrl("COURSES") }]
  };
}


// ===================== FILE: 05_poster.js =====================
// ======================================================================
// 05. PHASE 1 — FOR POSTER (base sa GS script mo na `ACTI PHASE 1 CODE...` (`PF`)):
//     - `FOR POSTER` = 17 columns A–Q, merge-safe, laging `RESULT` at manual flags preserved.
//     - `FOR POSTER (THIS WEEK)` = 16 columns A–P lang sa loob ng V2 workbook —
//       HINDI kailanman sinusulatan ang 41-col tab ng `1lMW`!
//     - Registration details mula sa ACTI REGISTRATION (`1Yzru0` `SOURCE` — read-only).
//     - Batch labels (`GROUPS`) mula sa `PROGRAM` mirror (`INTAKE_MASTER_ID` = `18Rk` — read-only).
//     - Signature (`SOURCE` col Y) ay pinupunta sa `STUDENTS` col `SIGNATURE` (para sa ID) —
//       **HINDI KAILANMAN isinisama sa `FOR POSTER` `REMARKS`!**
// ======================================================================

function looksLikeUrl(v) { return /^https?:\/\//i.test(text(v)) || /drive\.google|docs\.google/i.test(text(v)); }

function parseSrcRow(row, emCol) {
  var cn = cleanNameFields(row[4], row[5], row[6]); // E First, F Middle, G Last
  var pr = cleanOneLine(row[2]); // C Certification Programs
  return {
    email: normEmail(row[emCol === undefined ? 1 : emCol]),
    progRaw: pr, progCode: programCodeOf(pr),
    firstName: cn.firstName, middleName: cn.middleName, lastName: cn.lastName,
    fullName: cn.fullName, posterFirst: cn.posterFirst,
    eligRaw: text(row[7]),                    // H Title / Eligibility
    courseRaw: cleanOneLine(row[8]),           // I Course
    schoolRaw: cleanOneLine(row[9]),           // J College/University (SCHOOL — hindi col D Diploma!)
    schoolAddrRaw: cleanOneLine(row[10]),      // K School Address (hindi shipping address col N!)
    photoUrl: cleanOneLine(row[14]),           // O 2X2 ID Picture
    consent: up(row[15]),                     // P Consent
    signatureUrl: looksLikeUrl(row[24]) ? text(row[24]) : "" // Y (index 24 — signature upload link)
  };
}

// V2 `SOURCE` mirror kung may laman na; kung wala pa (0 rows), basahin direkta mula sa ACTI REGISTRATION (`INTAKE_SOURCE_ID`) — READ-ONLY!
function getWorkingSourceRecords(m) {
  var s = m || settingsMap();
  var loc = readV2Table("SOURCE", 30, []);
  var locRecs = [];
  loc.rows.forEach(function (r) { if (isEmail(r[1])) locRecs.push(parseSrcRow(r, 1)); });
  if (locRecs.length) return { records: locRecs, fromMirror: true, mirrorRows: loc.rows.length };

  var srcId = sVal(s, "INTAKE_SOURCE_ID", CFG.INTAKE_SOURCE_DEFAULT), tabN = sVal(s, "INTAKE_TAB", "SOURCE") || "SOURCE";
  var ext = readExtValues(srcId, tabN, 30, [14, 24]); // STRICTLY READ-ONLY sa `1Yzru0`!
  var emCol = 1;
  ext.headers.forEach(function (h, idx) { var hk = hkey(h); if (hk === "EMAILADDRESS" || hk === "EMAIL") emCol = idx; });
  var recs = [];
  ext.rows.forEach(function (r) { if (isEmail(r[emCol])) recs.push(parseSrcRow(r, emCol)); });
  return { records: recs, fromMirror: false, mirrorRows: 0 };
}

function getProgramMirrorRows(m) {
  var s = m || settingsMap();
  var loc = readV2Table("PROGRAM", 7, [4]);
  var out = [];
  loc.rows.forEach(function (r) {
    if (!text(r[0]) && !text(r[1]) && !text(r[2]) && !text(r[3])) return;
    out.push({ first: cleanOneLine(r[0]), last: cleanOneLine(r[1]), email: normEmail(r[2]), group: cleanOneLine(r[3]), certNumber: text(r[4]), manual2x2: cleanOneLine(r[5]), manualSig: cleanOneLine(r[6]) });
  });
  if (out.length) return { rows: out, fromMirror: true };
  var mId = sVal(s, "INTAKE_MASTER_ID", CFG.MASTER_SOURCE_DEFAULT);
  var ext = readExtValues(mId, "PROGRAM", 7, [5, 6]); // read-only sa `18Rk` (o `1jEI`)
  var eo = [];
  ext.rows.forEach(function (r) {
    if (!text(r[0]) && !text(r[1]) && !text(r[2]) && !text(r[3])) return;
    eo.push({ first: cleanOneLine(r[0]), last: cleanOneLine(r[1]), email: normEmail(r[2]), group: cleanOneLine(r[3]), certNumber: text(r[4]), manual2x2: cleanOneLine(r[5]), manualSig: cleanOneLine(r[6]) });
  });
  return { rows: eo, fromMirror: false };
}

// `SCHEDULE` entries: external `SCHEDULE` (read-only) pinaghahalo sa V2's own `SCHEDULE` tab (piniprioritize ang V2!).
// Laging `EXTENDED DATE` (col G / index 6) muna kung may laman, kundi `EXAM DATE` (col F / index 5)!
function getScheduleEntries(m) {
  var s = m || settingsMap(), list = [];
  function addRows(rows, origin) {
    (rows || []).forEach(function (r) {
      var code = programCodeOf(r[0]) || programCodeOf(r[1]), b = cleanOneLine(r[2]);
      var eff = toDate(r[6]) || toDate(r[5]);
      if (!code || !eff) return;
      list.push({ key: code + "|" + normBatch(b), code: code, batch: b || code, eff: eff, origin: origin });
    });
  }
  var mId = sVal(s, "INTAKE_MASTER_ID", CFG.MASTER_SOURCE_DEFAULT), sId = sVal(s, "SCHEDULE_SOURCE_ID", "") || mId;
  try { var ex = readExtValues(sId, "SCHEDULE", 9); addRows(ex.rows, "External SCHEDULE (read-only)"); } catch (e) {}
  var lv = readV2Table("SCHEDULE", 9, []);
  addRows(lv.rows, "V2 SCHEDULE tab (manual)");

  // Dedupe sa `code|batch` — ang mga V2 rows (last in list) ay nananalo!
  var byK = {}, order = [];
  list.forEach(function (e) { if (!(e.key in byK)) order.push(e.key); byK[e.key] = e; });
  return { entries: order.map(function (k) { return byK[k]; }), v2Count: lv.rows.filter(function (r) { return text(r[0]) || text(r[5]) || text(r[6]); }).length };
}

function findExamFor(code, batchLabel, schedList) {
  var exact = [], rel = [];
  (schedList || []).forEach(function (e) {
    if (!e.code || e.code !== code || !e.eff) return;
    if (normBatch(e.batch) === normBatch(batchLabel)) exact.push(e);
    else if (sameBatch(e.batch, batchLabel)) rel.push(e);
  });
  var arr = exact.length ? exact : rel;
  if (!arr.length) return null;
  arr.sort(function (a, b) { return a.eff.getTime() - b.eff.getTime(); });
  return arr[0];
}

function buildSourceIndexes(recs) {
  var byE = {}, byN = {};
  recs.forEach(function (r) {
    if (isEmail(r.email) && !isSharedEmail(r.email)) { if (!byE[r.email]) byE[r.email] = []; byE[r.email].push(r); }
    if (r.lastName && r.firstName) {
      var nk = lettersKey(r.lastName) + "|" + lettersKey(r.firstName);
      if (!byN[nk]) byN[nk] = [];
      byN[nk].push(r);
    }
  });
  return { byE: byE, byN: byN };
}

function findSrcMatch(ix, email, pFirst, pLast) {
  var em = normEmail(email);
  if (em && isEmail(em) && !isSharedEmail(em) && ix.byE[em] && ix.byE[em].length) {
    var a = ix.byE[em]; return { rec: a[a.length - 1], via: "email" };
  }
  var cf = cleanNameFields(pFirst, "", pLast), nk = cf.lastName && cf.firstName ? (lettersKey(cf.lastName) + "|" + lettersKey(cf.firstName)) : "";
  if (nk && ix.byN[nk] && ix.byN[nk].length === 1) return { rec: ix.byN[nk][0], via: "name" };
  // Last + first word fallback (unique lang tanggapin):
  var fw = firstWordClean(cf.firstName || pFirst), lk = lettersKey(cf.lastName || pLast);
  if (fw && lk) {
    var cands = [];
    Object.keys(ix.byN).forEach(function (k) {
      var parts = k.split("|");
      if (parts[0] === lk && parts[1] && parts[1].indexOf(fw) === 0) (ix.byN[k] || []).forEach(function (r) { if (cands.indexOf(r) < 0) cands.push(r); });
    });
    if (cands.length === 1) return { rec: cands[0], via: "name-first" };
  }
  return { rec: null, via: "none" };
}

function cleanPosterRemarks(parts, manualStr) {
  var seen = {}, out = [];
  function add(v) {
    v = cleanOneLine(v);
    if (!v || /SIGNATURE/i.test(v)) return; // TALAGANG HINDI ISINISAMA ANG SIGNATURE SA POSTER REMARKS!
    var k = up(v);
    if (!seen[k]) { seen[k] = true; out.push(v); }
  }
  (parts || []).forEach(add);
  String(manualStr || "").split(/\s*·\s*/).forEach(function (part) {
    var p = text(part);
    if (!p || /^(MISSING:|CANNOT FIND SOURCE DETAILS)/i.test(p)) return;
    add(p); // manual flags gaya ng `DONT POST` ay pinananatili!
  });
  return out.join(" · ");
}

// Builds clean poster candidates mula sa PROGRAM `GROUPS` (o mula SOURCE kung `fromSource`):
function buildPosterCandidates(scope) {
  var m = settingsMap(), sc = scope || {};
  var wantGroup = cleanOneLine(sc.group || sVal(m, "ACTIVE_BATCH", "CSA BATCH 18"));
  var allG = up(wantGroup) === "ALL";
  var fromSrc = sc.fromSource === true;
  var wantProgCode = programCodeOf(sc.program || sVal(m, "ACTIVE_PROGRAM", "CSA")) || "CSA";

  var sInfo = getWorkingSourceRecords(m), srcIx = buildSourceIndexes(sInfo.records), ref = getRefData();
  var prInfo = getProgramMirrorRows(m), progRows = prInfo.rows, schInfo = getScheduleEntries(m), sched = schInfo.entries;

  var stMap = {};
  readV2Table("STUDENTS", 33, ST_TEXT_COLS).rows.forEach(function (r) {
    if (!text(r[4]) && !text(r[0])) return;
    var st = sFromRow(r, 0);
    stMap[(programCodeOf(st.program) || up(st.program)) + "|" + normBatch(st.batch) + "|" + lettersKey(st.fullName)] = st;
  });
  var oldP = readV2Table("FOR POSTER", 17, []).rows.filter(function (r) { return text(r[4]) || text(r[0]); });

  var pByEmail = {}, pByName = {};
  progRows.forEach(function (pr) {
    if (pr.email && !isSharedEmail(pr.email) && !pByEmail[pr.email]) pByEmail[pr.email] = pr;
    var cf = cleanNameFields(pr.first, "", pr.last), nk = cf.lastName && cf.firstName ? lettersKey(cf.lastName) + "|" + lettersKey(cf.firstName) : "";
    if (nk && pr.group && !pByName[nk]) pByName[nk] = pr;
  });

  var cands = [], seen = {};
  function pushCand(opts) {
    var src = opts.src || null, pr = opts.pr || null;
    var group = text(opts.group !== undefined ? opts.group : (pr ? pr.group : ""));
    var code = up(opts.code || programCodeOf(group) || (src ? src.progCode : "") || (pr ? programCodeOf(pr.group) : ""));
    var cn = src ? cleanNameFields(src.firstName, src.middleName, src.lastName) : cleanNameFields(opts.fFirst || "", opts.fMiddle || "", opts.fLast || "");
    var full = cn.fullName;
    var keyFull = lettersKey(full), ck = code + "|" + normBatch(group) + "|" + (keyFull || pr && normEmail(pr.email) || "");
    if (seen[ck]) return;
    seen[ck] = true;

    var refR = src ? applyRefToRaw(src.schoolRaw, src.courseRaw, src.schoolAddrRaw, ref) : applyRefToRaw("", "", "", ref);
    var photo = pr && text(pr.manual2x2) ? cleanOneLine(pr.manual2x2) : (src ? src.photoUrl : "");
    var sig = pr && text(pr.manualSig) ? cleanOneLine(pr.manualSig) : (src ? src.signatureUrl : "");
    var consent = src ? src.consent : "";
    var sK = code + "|" + normBatch(group) + "|" + keyFull, exSt = stMap[sK] || null;
    var schedM = findExamFor(code, group, sched);
    var examStr = schedM && schedM.eff ? formatDate(schedM.eff) : (exSt && exSt.examDate ? (formatDate(exSt.examDate) || text(exSt.examDate)) : "");
    var weekStr = examStr ? weekLabel(examStr) : "";

    // Hanapin dating FOR POSTER row para sa manual RESULT (`col Q`) at manual `REMARKS`:
    var exP = null;
    for (var i = 0; i < oldP.length; i++) {
      var op = oldP[i];
      if (up(op[12]) === up(code) && lettersKey(op[4]) === keyFull && (normBatch(op[13]) === normBatch(group) || !group)) { exP = op; break; }
    }
    var resText = exSt && text(exSt.result) ? up(exSt.result) : (exP ? up(exP[16]) : "");
    var miss = [];
    if (!photo) miss.push("2X2");
    if (!text(consent)) miss.push("CONSENT");
    var remParts = [];
    if (!src && !fromSrc) remParts.push("CANNOT FIND SOURCE DETAILS");
    if (miss.length) remParts.push("MISSING: " + miss.join(", "));
    if (NO_POST_RE.test(consent)) remParts.push("DONT POST");
    else if (consent && !YES_RE.test(consent)) remParts.push(NO_FB_RE.test(consent) ? "NO CONSENT" : "CONSENT: " + consent);

    var emailOut = (src && src.email) ? src.email : (pr && !isSharedEmail(pr.email) ? normEmail(pr.email) : (pr ? pr.email : ""));
    cands.push({
      email: emailOut, srcEmail: src ? src.email : "",
      firstName: cn.firstName, middleName: cn.middleName, lastName: cn.lastName, posterFirst: cn.posterFirst || cn.firstName,
      fullName: full, eligibility: src ? normalizeEligibility(src.eligRaw) : "",
      course: refR.course, school: refR.school, address: refR.address,
      schoolOfficial: refR.schoolOfficial, courseOfficial: refR.courseOfficial,
      photo: photo, signature: sig, consent: consent,
      remarks: cleanPosterRemarks(remParts, exP ? exP[11] : ""),
      program: code, batch: group, examDate: examStr, week: weekStr, result: resText,
      certNumber: pr && text(pr.certNumber) ? pr.certNumber : (exSt ? exSt.certNo : ""),
      titleName: [full, code].filter(Boolean).join(", "),
      matchedSource: !!src, noConsent: !YES_RE.test(consent), dontPost: NO_POST_RE.test(consent) || NO_POST_RE.test(exP ? exP[11] : ""),
      schedMatched: !!(schedM && schedM.eff)
    });
  }

  if (fromSrc) {
    sInfo.records.forEach(function (sr) {
      if (sr.progCode !== wantProgCode) return;
      var pr = (sr.email && !isSharedEmail(sr.email) ? pByEmail[sr.email] : null) || pByName[lettersKey(sr.lastName) + "|" + lettersKey(sr.firstName)] || null;
      if (pr && pr.email !== sr.email && lettersKey(cleanNameFields(pr.first, "", pr.last).lastName) !== lettersKey(sr.lastName)) pr = null;
      pushCand({ src: sr, pr: pr, group: pr ? pr.group : "", code: wantProgCode });
    });
  } else {
    progRows.forEach(function (pr) {
      if (!pr.group) return;
      if (!allG && normBatch(pr.group) !== normBatch(wantGroup)) return;
      var m = findSrcMatch(srcIx, pr.email, pr.first, pr.last);
      pushCand({ src: m.rec, pr: pr, group: pr.group, code: programCodeOf(pr.group), fFirst: pr.first, fLast: pr.last });
    });
  }
  return {
    candidates: cands, scopeLabel: fromSrc ? ("SOURCE program code `" + wantProgCode + "`") : (allG ? "ALL `GROUPS` in PROGRAM mirror" : ("GROUPS = `" + wantGroup + "`")),
    fromSourceMode: fromSrc, sourceFromMirror: sInfo.fromMirror, programFromMirror: prInfo.fromMirror, schedV2Count: schInfo.v2Count, schedTotalCount: sched.length
  };
}

function posterRow17(p) {
  return [
    p.email || p.srcEmail || "", p.posterFirst || p.firstName || "", p.middleName || "", p.lastName || "",
    p.fullName || "", p.eligibility || "", p.course || "", p.school || "", p.address || "",
    p.photo || "", p.consent || "", cleanPosterRemarks([], p.remarks), p.program || "", p.batch || "",
    p.examDate || "", p.week || "", p.result || ""
  ]; // EXACT 17 cols A–Q (`RESULT` sa index 16)
}

function summarizePosterCands(cands) {
  var noS = 0, noP = 0, nonS = 0, nonC = 0, withEx = 0, exC = 0;
  cands.forEach(function (c) {
    if (!c.matchedSource) noS++;
    if (!c.photo) noP++;
    if (!c.schoolOfficial) nonS++;
    if (!c.courseOfficial) nonC++;
    if (c.schedMatched) withEx++;
  });
  exC = Math.round(cands.length * 0);
  return { total: cands.length, noSource: noS, missing2x2: noP, schoolNotIn136: nonS, courseNotExactIn127: nonC, withScheduleExamDate: withEx };
}

function actionPreviewPoster(p) {
  var res = buildPosterCandidates({ group: p.group || "ALL", program: p.program, fromSource: p.fromSource === true });
  var sum = summarizePosterCands(res.candidates), r17 = res.candidates.map(posterRow17);
  return {
    ok: true, mode: "preview", title: "Preview FOR POSTER (dry run — zero writes)",
    summary: sum,
    message: "This is a Preview only — nothing was written to `FOR POSTER`! Scope: **" + res.scopeLabel + "**. `SOURCE` is from " + (res.sourceFromMirror ? "the V2 `SOURCE` mirror (ACTI REGISTRATION)" : "LIVE read-only from ACTI REGISTRATION (`1Yzru0` — running Sync SOURCE first is recommended so a fresh mirror is in V2)") + ". `EXAM DATE` comes from `SCHEDULE` (`EXTENDED DATE` if present, otherwise `EXAM DATE`) — manual V2 `SCHEDULE` rows count = " + res.schedV2Count + ". `SIGNATURE` is NEVER included in poster `REMARKS` (it is kept in `STUDENTS` column `SIGNATURE` for ID lists). Schools not in 136 are warnings only (`" + sum.schoolNotIn136 + "`), not blockers.",
    columns: specForTab("FOR POSTER").headers, rows: r17.slice(0, 80),
    links: [{ label: "Open V2 SCHEDULE tab", url: v2TabUrl("SCHEDULE") }]
  };
}

// Merge-safe writer sa V2 `FOR POSTER` (17 cols A–Q): pinapanatili ang ibang batch rows na wala sa scope, `RESULT` (Q) at manual `REMARKS`.
function actionBuildPoster(p) {
  var res = buildPosterCandidates({ group: p.group || "ALL", program: p.program, fromSource: p.fromSource === true });
  var newR = res.candidates.map(posterRow17);
  var oldG = readV2Table("FOR POSTER", 17, []), old = [];
  oldG.rows.forEach(function (r) {
    var row = r.slice(0, 17); while (row.length < 17) row.push("");
    if (row.some(function (x) { return text(x) !== ""; })) old.push(row);
  });
  function rk(r) { return up(r[12]) + "|" + normBatch(r[13]) + "|" + lettersKey(r[4]); }

  var usedNew = {}, newAttachedOld = [];
  newR.forEach(function (nr, idx) {
    nr[11] = cleanPosterRemarks([], nr[11]);
    var foundIdx = -1;
    for (var j = 0; j < old.length; j++) { if (rk(old[j]) === rk(nr)) { foundIdx = j; break; } }
    newAttachedOld.push(foundIdx);
    if (foundIdx >= 0) {
      var ex = old[foundIdx];
      if (text(ex[16])) nr[16] = text(ex[16]); // keep existing `RESULT`!
      nr[11] = cleanPosterRemarks(nr[11].split(/\s*·\s*/).filter(Boolean), ex[11]); // keep manual flags & laging walang SIGNATURE!
      if (!text(nr[9]) && text(ex[9])) nr[9] = text(ex[9]);
    }
  });
  var merged = [], usedIdx = {};
  for (var oi = 0; oi < old.length; oi++) {
    var att = -1;
    for (var ni = 0; ni < newAttachedOld.length; ni++) if (newAttachedOld[ni] === oi && !usedIdx[ni]) { att = ni; break; }
    if (att >= 0) { merged.push(newR[att]); usedIdx[att] = true; } else merged.push(old[oi]);
  }
  for (var ni2 = 0; ni2 < newR.length; ni2++) if (!usedIdx[ni2]) merged.push(newR[ni2]);
  merged.forEach(function (row) { row[11] = cleanPosterRemarks([], row[11]); });

  var u = writeV2Full("FOR POSTER", specForTab("FOR POSTER").headers.slice(), merged, { clearWidth: 17 });
  logRow(p && p.by || "poster", "BUILD FOR POSTER", "Scope: " + res.scopeLabel + " — " + newR.length + " scope rows updated/appended; " + merged.length + " total rows on V2 `FOR POSTER` (17 cols A–Q). No SIGNATURE in remarks.");
  flushLogs();
  return {
    ok: true, mode: "done", title: "Build / Update FOR POSTER — DONE (17 cols A–Q, in V2 only!)",
    summary: { scopeUpdated: newR.length, totalOnForPoster: merged.length, oldRowsPreservedWhenOutOfScope: Math.max(0, merged.length - newR.length) },
    message: "`FOR POSTER` was saved in **your V2 workbook only** (17 columns A–Q — clean names `FIRST M. LAST` in `FULL NAME`, clean `REMARKS` with NO `SIGNATURE`, and existing out-of-scope batch rows and manual `RESULT` kept intact). External `SOURCE` and `PROGRAM` spreadsheets were NEVER written to!",
    links: [{ label: "Open V2 `FOR POSTER` (17 cols A–Q)", url: u }]
  };
}

// Action 8: `buildThisWeek` — 16 columns A–P sa V2 `FOR POSTER (THIS WEEK)` LANG, mula sa totoong `SCHEDULE` rows!
function actionBuildThisWeek(p) {
  var m = settingsMap();
  var days = Number(p.days) > 0 ? Number(p.days) : sNum(m, "POSTER_WINDOW_DAYS", 10);
  var fromD = toDate(p.fromDate || "") || todayManila();
  var toD = new Date(fromD.getTime() + Math.round(days) * 86400000);
  var bc = buildPosterCandidates({ group: "ALL" }); // buong poster pool mula sa `PROGRAM` `GROUPS` + `SOURCE`
  var cands = bc.candidates, sched = getScheduleEntries(m).entries;

  // Isama rin ang manual rows sa V2 `FOR POSTER` na hindi kasama sa `PROGRAM` pool (ngunit walang doble!):
  var seenK = {};
  cands.forEach(function (c) { seenK[c.program + "|" + normBatch(c.batch) + "|" + lettersKey(c.fullName)] = true; });
  var extraRows16 = [];
  readV2Table("FOR POSTER", 17, []).rows.forEach(function (r) {
    if (!text(r[4]) && !text(r[0])) return;
    var pr = up(programCodeOf(r[12]) || r[12]), k = pr + "|" + normBatch(r[13]) + "|" + lettersKey(r[4]);
    if (seenK[k]) return;
    seenK[k] = true;
    extraRows16.push({ code: programCodeOf(pr) || pr, batch: text(r[13]), row16: r.slice(0, 16) });
  });

  var out16 = [], byGroup = {}, near = [], noDate = 0, totalPool = cands.length + extraRows16.length;
  function consider(code, batch, eff, row16) {
    if (!eff) { noDate++; return; }
    if (eff.getTime() >= fromD.getTime() && eff.getTime() <= toD.getTime()) {
      var r = row16.slice(0, 16);
      while (r.length < 16) r.push("");
      r[11] = cleanPosterRemarks([], r[11]); // REMARKS walang SIGNATURE
      r[14] = formatDate(eff); r[15] = weekLabel(eff); // `EXAM DATE` O at `WEEK` P — WALANG `RESULT` col!
      out16.push(r);
      var gk = (code || "?") + " (" + (batch || "no batch") + ")";
      byGroup[gk] = (byGroup[gk] || 0) + 1;
    }
    if (eff.getTime() >= fromD.getTime()) near.push({ label: code + " (" + batch + ")", d: eff });
  }

  cands.forEach(function (c) {
    var sm = findExamFor(c.program, c.batch, sched); // LAGING mula sa totoong `SCHEDULE` rows (`EXTENDED DATE` || `EXAM DATE`):
    consider(c.program, c.batch, sm ? sm.eff : null, posterRow17(c).slice(0, 16));
  });
  extraRows16.forEach(function (ex) {
    var sm = findExamFor(ex.code, ex.batch, sched);
    consider(ex.code, ex.batch, sm ? sm.eff : null, ex.row16.slice(0, 16));
  });
  out16.sort(function (a, b) { return (a[14] || "").localeCompare(b[14] || "") || (a[4] || "").localeCompare(b[4] || ""); });

  var wH = specForTab("FOR POSTER (THIS WEEK)").headers.slice(); // 16 headers exact (A–P)
  var url = writeV2Full("FOR POSTER (THIS WEEK)", wH, out16, { clearWidth: 16, minClearRows: Math.max(20, out16.length + 2) });

  near.sort(function (a, b) { return a.d.getTime() - b.d.getTime(); });
  var uNear = [], sN = {};
  near.forEach(function (n) { var k = n.label + "|" + n.d.getTime(); if (!sN[k] && uNear.length < 10) { sN[k] = true; uNear.push([n.label, formatDate(n.d), Math.round((n.d.getTime() - fromD.getTime()) / 86400000) + " days from window start"]); } });

  logRow(p && p.by || "poster", "BUILD THIS WEEK", "V2 `FOR POSTER (THIS WEEK)` (16 cols A–P): " + out16.length + " rows in window " + formatDate(fromD) + " – " + formatDate(toD) + " (" + days + " days). Previous A2:P rows were cleared.");
  flushLogs();

  var msg = "Window: **" + formatDate(fromD) + "** to **" + formatDate(toD) + "** (`EXTENDED DATE` first from SCHEDULE, otherwise `EXAM DATE`).";
  if (!out16.length) {
    msg += "\n\n**0 students matched this window, and previous data rows on V2 `FOR POSTER (THIS WEEK)` were cleared (only headers A1:P1 remain).** " +
      "SCHEDULE check: " + bc.schedV2Count + " manual rows on V2 `SCHEDULE` and **0 data rows on the external `SCHEDULE` tabs of `18Rk`/`1jEI` right now**. To populate THIS WEEK, enter real exam dates in **V2 `SCHEDULE`** (`PROGRAM CODE` e.g. `CSA`, `BATCH` e.g. `CSA BATCH 18`, `EXAM DATE` or `EXTENDED DATE`) where poster `BATCH` matches `GROUPS` in `PROGRAM` (e.g. `CSA BATCH 18`). V2 never invents fallback Sunday dates.";
  }
  return {
    ok: true, mode: "done", title: "Build FOR POSTER (THIS WEEK) — saved in V2 (16 cols A–P)!",
    summary: { written: out16.length, windowDays: days, totalPool: totalPool, withoutScheduleDate: noDate, v2ManualSchedRows: bc.schedV2Count },
    message: msg,
    groupCounts: byGroup,
    extraColumns: out16.length ? [] : (uNear.length ? ["Upcoming SCHEDULE batch", "Exam date", "Gap"] : []),
    extraRows: uNear,
    columns: wH, rows: out16.slice(0, 80),
    links: [{ label: "Open V2 `FOR POSTER (THIS WEEK)` (16 cols A–P)", url: url }, { label: "Open V2 SCHEDULE tab (fill exam dates here)", url: v2TabUrl("SCHEDULE") }]
  };
}


// ===================== FILE: 06_students_phase2a.js =====================
// ======================================================================
// 06. `STUDENTS` (33 cols A–AG — ang roster state ng V2) at `FOR BLOGGER` (8 CC cols)
//     AT PHASE 2A: `forBloggerList` (Preview → Apply) at `syncPages` (read-only GET sa Blogger)
// ======================================================================

function sFromRow(r, rowNum) {
  var s = {};
  for (var k in ST) s[k] = text(r[ST[k]]);
  s.pageId = cleanIdDigits(r[ST.pageId]);
  s.row = Number(rowNum) || 0;
  return s;
}
function titleNameOfSt(st) {
  var fn = text(st.fullName) || cleanNameFields(st.firstName, st.middleName, st.lastName).fullName;
  return [up(fn), programCodeOf(st.program) || up(st.program)].filter(Boolean).join(", ");
}
function sToRow(s) {
  // Laging 33 strings rectangular, clean full name (`FIRST M. LAST`):
  var c = cleanNameFields(s.firstName || s.fullName, s.middleName, s.lastName);
  var full = c.fullName || up(s.fullName);
  var arr = new Array(33).fill("");
  arr[ST.email] = normEmail(s.email);
  arr[ST.firstName] = c.firstName || text(s.firstName);
  arr[ST.middleName] = (s.middleName !== undefined && s.middleName !== null && text(s.middleName) !== "") ? up(s.middleName) : (c.middleName || "");
  arr[ST.lastName] = s.lastName ? up(s.lastName) : c.lastName;
  arr[ST.fullName] = full || text(s.fullName);
  arr[ST.program] = programCodeOf(s.program) || up(s.program);
  arr[ST.batch] = text(s.batch);
  arr[ST.examDate] = text(s.examDate);
  arr[ST.eligibility] = text(s.eligibility);
  arr[ST.course] = text(s.course);
  arr[ST.school] = text(s.school);
  arr[ST.address] = text(s.address);
  arr[ST.photo] = text(s.photo);
  arr[ST.signature] = text(s.signature); // signature sa STUDENTS col N (ID!) — hindi sa poster!
  arr[ST.consent] = text(s.consent);
  arr[ST.remarks] = cleanPosterRemarks([], s.remarks); // keep clean flags; no signature leak anywhere
  arr[ST.titleName] = text(s.titleName) || [arr[ST.fullName], arr[ST.program]].filter(Boolean).join(", ");
  arr[ST.pageId] = cleanIdDigits(s.pageId);   // col R `@` text
  arr[ST.pageStatus] = text(s.pageStatus);
  arr[ST.liveUrl] = text(s.liveUrl);
  arr[ST.qrLink] = text(s.qrLink);
  arr[ST.qrFileId] = text(s.qrFileId);        // col V `@`
  arr[ST.qrStatus] = text(s.qrStatus);
  arr[ST.qrPageUrl] = text(s.qrPageUrl);
  arr[ST.result] = text(s.result) ? up(s.result) : "";
  arr[ST.grade] = text(s.grade);
  arr[ST.certNo] = text(s.certNo);            // col AA `@`
  arr[ST.resultAt] = text(s.resultAt);
  arr[ST.nameDiff] = text(s.nameDiff);
  arr[ST.emailStatus] = text(s.emailStatus);
  arr[ST.emailAt] = text(s.emailAt);
  arr[ST.posterLink] = text(s.posterLink);
  arr[ST.updatedAt] = text(s.updatedAt) || nowStamp();
  return arr;
}
function studentKey(s) {
  var c = programCodeOf(s.program) || up(s.program);
  var fn = text(s.fullName) || cleanNameFields(s.firstName, s.middleName, s.lastName).fullName;
  return c + "|" + normBatch(s.batch) + "|" + lettersKey(fn);
}
function readStudents() {
  var g = readV2Table("STUDENTS", 33, ST_TEXT_COLS), list = [];
  g.rows.forEach(function (r, i) {
    var has = false;
    for (var c = 0; c < 33; c++) if (text(r[c]) !== "") { has = true; break; }
    if (has) list.push(sFromRow(r, i + 2)); // `row` = exact V2 sheet row number!
  });
  return { sh: g.sh, list: list };
}

// Targeted update ng isang estudyante sa kanyang eksaktong row sa V2 `STUDENTS` (HINDI nagri-reorder ng rows!):
function writeStudentRow(s) {
  var sh = v2Sheet("STUDENTS", true); // V2-only
  if (!s.row || s.row < 2) throw new Error("Invalid student row for STUDENTS write: " + s.row);
  ST_TEXT_COLS.forEach(function (c) { sh.getRange(s.row, c + 1).setNumberFormat("@"); });
  sh.getRange(s.row, 1, 1, 33).setValues([sToRow(s)]);
}
function writeStudentRowsBatch(stObjs) {
  (stObjs || []).forEach(function (s) { writeStudentRow(s); });
  SpreadsheetApp.flush();
}
function appendStudents(stListNew) {
  if (!stListNew || !stListNew.length) return;
  var sh = v2Sheet("STUDENTS", true); // V2-only
  var startR = sh.getLastRow() + 1;
  ST_TEXT_COLS.forEach(function (c) { sh.getRange(startR, c + 1, stListNew.length, 1).setNumberFormat("@"); });
  sh.getRange(startR, 1, stListNew.length, 33).setValues(stListNew.map(sToRow));
  SpreadsheetApp.flush();
}

// Merge helper (protected fields pinapanatili):
function mergeStudentObj(target, inc, fullProfile) {
  var fp = fullProfile !== false;
  function fill(k, v) { if (v !== undefined && v !== null && text(v) !== "") target[k] = v; }
  if (fp) {
    if (text(inc.firstName) || text(inc.lastName) || text(inc.fullName)) {
      var c = cleanNameFields(inc.firstName || inc.fullName, inc.middleName, inc.lastName);
      target.firstName = c.firstName; target.middleName = c.middleName; target.lastName = c.lastName; target.fullName = c.fullName;
    }
    if (text(inc.program)) target.program = programCodeOf(inc.program) || up(inc.program);
    target.batch = text(inc.batch);
    fill("examDate", inc.examDate); fill("eligibility", inc.eligibility);
    fill("course", inc.course); fill("school", inc.school); fill("address", inc.address);
    fill("photo", inc.photo); fill("signature", inc.signature); fill("consent", inc.consent);
    if (inc.remarks !== undefined) {
      var rNew = cleanPosterRemarks([], inc.remarks);
      if (NO_POST_RE.test(text(target.remarks)) && !NO_POST_RE.test(rNew)) rNew = rNew ? rNew + " · DONT POST" : "DONT POST";
      target.remarks = rNew;
    }
  }
  fill("titleName", inc.titleName); fill("pageId", cleanIdDigits(inc.pageId)); fill("pageStatus", inc.pageStatus);
  fill("liveUrl", inc.liveUrl); fill("qrLink", inc.qrLink); fill("qrFileId", inc.qrFileId); fill("qrStatus", inc.qrStatus);
  fill("qrPageUrl", inc.qrPageUrl); fill("result", inc.result); fill("grade", inc.grade); fill("certNo", inc.certNo);
  fill("resultAt", inc.resultAt); fill("nameDiff", inc.nameDiff); fill("emailStatus", inc.emailStatus);
  fill("emailAt", inc.emailAt); fill("posterLink", inc.posterLink);
  if (text(inc.email)) target.email = normEmail(inc.email);
  target.updatedAt = nowStamp();
}

function mergeStudentsInList(list, inc, fullProfile) {
  var target = null, pid = cleanIdDigits(inc.pageId);
  if (pid) for (var i = 0; i < list.length; i++) if (cleanIdDigits(list[i].pageId) === pid) { target = list[i]; break; }
  var k = studentKey(inc);
  if (!target) for (var j = 0; j < list.length; j++) if (studentKey(list[j]) === k) { target = list[j]; break; }
  if (!target) {
    target = sFromRow(new Array(33).fill(""), 0);
    target.email = ""; target.pageId = ""; target.row = 0;
    mergeStudentObj(target, inc, fullProfile);
    list.push(target);
    return target;
  }
  mergeStudentObj(target, inc, fullProfile);
  return target;
}

function writeWholeStudentsList(list) {
  // Para LANG sa full list builds (`forBloggerList` / import missing sa start — hindi sa gitnang Apply loop!):
  var rows = list.map(sToRow);
  writeV2Full("STUDENTS", specForTab("STUDENTS").headers.slice(), rows, { clearWidth: 33, textCols: ST_TEXT_COLS.slice() });
}

function titleCleanNameForPage(s) { return cleanNameFields(s.firstName || s.fullName, s.middleName, s.lastName).fullName; }

function fbRowFromSt(st) {
  return [
    text(st.titleName) || titleNameOfSt(st), text(st.fullName) || titleCleanNameForPage(st), text(st.pageStatus),
    cleanIdDigits(st.pageId), text(st.liveUrl), normEmail(st.email), up(programCodeOf(st.program) || st.program),
    text(st.result) ? up(st.result) : ""
  ]; // exact 8 columns A–H ng `FOR BLOGGER`!
}
function mergeForBloggerFromStudents(touchedList) {
  if (!touchedList || !touchedList.length) return 0;
  var g = readV2Table("FOR BLOGGER", 8, [3]), old = [];
  g.rows.forEach(function (r) { var a = r.slice(0, 8); if (a.some(function (x) { return text(x) !== ""; })) old.push(a); });
  var out = old.map(function (r) { return r.slice(); });
  touchedList.forEach(function (st) {
    var nr = fbRowFromSt(st), idx = -1;
    if (nr[3]) for (var i = 0; i < out.length; i++) if (cleanIdDigits(out[i][3]) === cleanIdDigits(nr[3])) { idx = i; break; }
    if (idx < 0) {
      var nk = lettersKey(nr[1]) + "|" + up(nr[6]);
      for (var j = 0; j < out.length; j++) if (lettersKey(out[j][1]) + "|" + up(out[j][6]) === nk) { idx = j; break; }
    }
    if (idx >= 0) {
      var oldR = out[idx];
      if (!nr[2] && text(oldR[2])) nr[2] = text(oldR[2]);
      if (!nr[3] && text(oldR[3])) nr[3] = text(oldR[3]);
      if (!nr[4] && text(oldR[4])) nr[4] = text(oldR[4]);
      if (!nr[7] && text(oldR[7])) nr[7] = text(oldR[7]);
      out[idx] = nr;
    } else out.push(nr);
  });
  writeV2Full("FOR BLOGGER", specForTab("FOR BLOGGER").headers.slice(), out, { clearWidth: 8, textCols: [3] });
  return touchedList.length;
}

// `STUDENTS` candidate builder mula sa poster candidates (`05`) para Phase 2A (`STUDENTS` 33 cols + `FOR BLOGGER`):
function candToStudentFields(c) {
  return {
    email: c.srcEmail || c.email || "", firstName: c.firstName, middleName: c.middleName, lastName: c.lastName, fullName: c.fullName,
    program: c.program, batch: c.batch, examDate: c.examDate, eligibility: c.eligibility, course: c.course, school: c.school,
    address: c.address, photo: c.photo, signature: c.signature, consent: c.consent, remarks: c.remarks,
    titleName: [c.fullName, c.program].filter(Boolean).join(", "), certNo: c.certNumber || ""
  };
}

// Menu item 9 (`forBloggerList` — user item: `Build / Refresh FOR BLOGGER List (Preview → Apply)`):
function actionForBloggerList(p) {
  var gVal = text(p.group || sVal(settingsMap(), "ACTIVE_BATCH", "CSA BATCH 18"));
  var cRes = buildPosterCandidates({ group: p.group === "" ? gVal : gVal, fromSource: p.fromSource === true, program: p.program });
  var existingSt = readStudents().list, stByKey = {};
  existingSt.forEach(function (st) { stByKey[studentKey(st)] = st; });
  var withPage = 0;
  cRes.candidates.forEach(function (c) {
    var inc = candToStudentFields(c), k = inc.program + "|" + normBatch(inc.batch) + "|" + lettersKey(inc.fullName);
    if (stByKey[k] && stByKey[k].pageId) withPage++;
  });

  if (p.dryRun !== false) {
    var rowsP = cRes.candidates.slice(0, 80).map(function (c) {
      var k = c.program + "|" + normBatch(c.batch) + "|" + lettersKey(c.fullName);
      var ex = stByKey[k];
      return [c.fullName, titleNameOfSt(c), c.program, c.batch, c.srcEmail || c.email, ex && ex.pageId ? ex.pageId : "(none yet — run Sync Pages!)"];
    });
    spSet("BV2_FB_LOCK", { group: gVal, program: p.program || "", fromSource: p.fromSource === true, ts: nowFull() });
    return {
      ok: true, mode: "preview", previewKey: "forBlogger", scope: { group: gVal, program: p.program, fromSource: p.fromSource === true },
      title: "Build / Refresh FOR BLOGGER List — Preview (dry run)",
      summary: { candidates: cRes.candidates.length, alreadyHavePageIdOnStudents: withPage, missingSourceDetails: cRes.candidates.filter(function (c) { return !c.matchedSource; }).length },
      message: "Dry run only — zero writes! When you click **Apply — Write to V2 STUDENTS & FOR BLOGGER**, rows are merged into **V2 `STUDENTS` (33 cols)** and **V2 `FOR BLOGGER` (8 cols)** using clean name + program + batch (matched by `PAGE ID` first, not email alone). Existing `PAGE ID`, `RESULT`, and QR details already saved in `STUDENTS` are never wiped!",
      columns: ["FULL NAME", "TITLE NAME", "PROGRAM", "BATCH (GROUPS)", "EMAIL", "Current `PAGE ID` in V2 `STUDENTS`"], rows: rowsP,
      links: [{ label: "Open V2 STUDENTS tab", url: v2TabUrl("STUDENTS") }, { label: "Open V2 FOR BLOGGER tab", url: v2TabUrl("FOR BLOGGER") }]
    };
  }
  // Apply (`dryRun === false`) — Preview lock required para pareho ang pattern ng Preview → Apply:
  var fbLock = spGet("BV2_FB_LOCK");
  if (!fbLock && p.forceApply !== true) {
    return { ok: false, needsPreview: true, error: "Run Preview FOR BLOGGER List first before Apply — this lets you see how many rows will be written to `STUDENTS`!" };
  }

  // Apply (`dryRun === false`):
  var list = readStudents().list, touched = [], seenT = {};
  cRes.candidates.forEach(function (c) {
    var st = mergeStudentsInList(list, candToStudentFields(c), true);
    var kk = studentKey(st);
    if (!seenT[kk]) { seenT[kk] = true; touched.push(st); }
  });
  writeWholeStudentsList(list);
  mergeForBloggerFromStudents(touched);
  logRow(p.by || "phase2a", "FOR BLOGGER LIST (Build)", "Merged " + touched.length + " students into V2 `STUDENTS` (" + list.length + ") and `FOR BLOGGER`. Scope: " + cRes.scopeLabel + ".");
  flushLogs();
  return {
    ok: true, mode: "done", title: "Build / Refresh FOR BLOGGER List — SAVED in V2 ✓",
    summary: { studentsUpdatedInScope: touched.length, totalOnStudents: list.length },
    message: "Saved only to **V2 `STUDENTS`** and **V2 `FOR BLOGGER`** (nothing outside V2 was written!). Next recommended step: click **`Sync Pages from Blogger`** below (read-only `GET` on Blogger!) so existing pages are linked and matched without creating duplicates.",
    links: [{ label: "Open V2 STUDENTS (33 cols)", url: v2TabUrl("STUDENTS") }, { label: "Open V2 FOR BLOGGER (8 cols)", url: v2TabUrl("FOR BLOGGER") }],
    suggestNextAction: "syncPages"
  };
}

function cleanPageTitleName(rawTitle) {
  var t = text(rawTitle).replace(/\s*,\s*(?:QB\s*&\s*XA|QB&XA|NCB|CJB|CTP|CBLP|CAS|CSA|CIAS|CPS|CFRS|CFMA|CFAS)\s*$/i, "");
  return stripStaffNotes(t).toUpperCase();
}
function titleOrSlugHasProg(pg, code) {
  var want = up(code);
  if (!want) return true;
  var t = up(text(pg.title)), u = text(pg.url).toLowerCase();
  if (want === "QB&XA") return t.indexOf("QB") >= 0 || u.indexOf("quickbook") >= 0;
  if (u.indexOf("-" + want.toLowerCase() + ".html") >= 0) return true;
  var lc = t.lastIndexOf(",");
  if (lc >= 0 && t.slice(lc + 1).trim().split(/\s+/)[0] === want) return true;
  return false;
}

// Pag-load ng read-only `FOR BLOGGER` Page ID hints (galing sa `INTAKE_MASTER_ID` (`18Rk` — read-only!) + V2 `FOR BLOGGER`):
function getForBloggerHints(m) {
  var hints = [], seenP = {};
  function add(r, origin) {
    var pid = cleanIdDigits(r[3]);
    if (!pid || seenP[pid]) return;
    seenP[pid] = true;
    var title = text(r[0]), full = text(r[1]) || title, prog = programCodeOf(r[6]) || up(r[6]);
    hints.push({ pid: pid, title: title, full: full, clean: cleanPageTitleName(title || full), cleanFull: cleanPageTitleName(full || title), program: prog, email: normEmail(r[5]), url: text(r[4]), origin: origin });
  }
  var mId = sVal(m || settingsMap(), "INTAKE_MASTER_ID", CFG.MASTER_SOURCE_DEFAULT);
  try { var ex = readExtValues(mId, "FOR BLOGGER", 8, []); ex.rows.forEach(function (r) { if (cleanIdDigits(r[3])) add(r, "External `FOR BLOGGER` (read-only)"); }); } catch (e) {}
  var own = readV2Table("FOR BLOGGER", 8, [3]);
  own.rows.forEach(function (r) { if (cleanIdDigits(r[3])) add(r, "V2 `FOR BLOGGER`"); });
  return hints;
}

// Action 10: `syncPages` — `Sync Pages from Blogger` (`LAHAT` GET sa Blogger — read-only on Blogger!).
// Writes lang sa V2 `STUDENTS` at V2 `FOR BLOGGER` ang `PAGE ID`, `PAGE STATUS`, `LIVE URL`.
// Cursor = JSON object (opaque sa Control Center — pinapasa lang pabalik hangga't `done: true`).
function actionSyncPages(p) {
  var m = settingsMap(), t0 = Date.now(), budgetMs = CFG.WORK_BUDGET_MS;
  var cursor = p.cursor && typeof p.cursor === "object" ? JSON.parse(JSON.stringify(p.cursor)) : {};
  if (!cursor.stage) cursor = { stage: "match", lastRow: 0, pageToken: "", totals: { linked: 0, checked: 0, stillNoPage: 0, ambig: 0 }, notes: [] };

  var stList = readStudents().list;
  var wantG = text(p.group || "");
  var isAll = !wantG || up(wantG) === "ALL";
  function inScope(st) {
    if (!isAll && normBatch(st.batch) !== normBatch(wantG) && !sameBatch(st.batch, wantG)) return false;
    if (p.program && programCodeOf(st.program) !== programCodeOf(p.program) && normBatch(p.program) !== "ALL") return false;
    return true;
  }

  // Pre-load `FOR BLOGGER` hints once per chunk (`getPage` pa rin ang final verifier):
  var hints = cursor.stage === "match" ? getForBloggerHints(m) : [];
  var claimed = {};
  stList.forEach(function (st) { if (st.pageId) claimed[st.pageId] = studentKey(st); });

  var changedRows = [], scanAllTargets = stList.filter(inScope).sort(function (a, b) { return a.row - b.row; });

  function applyPageToSt(st, pg, isKeep) {
    var stNow = up(pg.status || "LIVE");
    st.pageId = String(pg.id);
    st.pageStatus = stNow === "LIVE" ? "Published" : (stNow === "DRAFT" ? "Draft" : text(pg.status));
    st.liveUrl = text(pg.url) || st.liveUrl;
    st.titleName = st.titleName || titleNameOfSt(st);
    st.updatedAt = nowStamp();
    var innerN = readCellVal(String(pg.content || ""), "NAME");
    var cleanName = titleCleanNameForPage(st);
    if (innerN && cleanName && !namesMatchCleanly(innerN, cleanName)) {
      st.nameDiff = appendNoteOnce(st.nameDiff, "Page inner NAME: reads '" + innerN + "' (expected '" + cleanName + "')");
      if (cursor.notes.length < 12) cursor.notes.push("⚠️ INNER NAME MISMATCH — " + cleanName + " (Page ID " + st.pageId + "): the inner page body has `" + innerN + "`! (Blogger Updates can fix this when `Clean inner NAME` is ticked.)");
    }
    writeStudentRow(st); // V2 `STUDENTS` lang (`@` sa PAGE ID)!
    claimed[st.pageId] = studentKey(st);
    if (changedRows.indexOf(st) < 0) changedRows.push(st);
    cursor.totals.linked++;
    if (isKeep) cursor.totals.kept = (cursor.totals.kept || 0) + 1;
    else cursor.totals.adopted = (cursor.totals.adopted || 0) + 1;
  }

  if (cursor.stage === "match") {
    // Process `STUDENTS` rows in scope one by one by `st.row` order — stateless cursor `lastRow`:
    for (var i = 0; i < scanAllTargets.length; i++) {
      var st = scanAllTargets[i];
      if (st.row <= Number(cursor.lastRow || 0)) continue;
      if (Date.now() - t0 > budgetMs - 3000) {
        mergeForBloggerFromStudents(changedRows); flushLogs();
        return syncChunkReturn(cursor, false, m, "Step 1: Matching `STUDENTS` PAGE IDs and `FOR BLOGGER` hints (verifying before sweeping the blog)...");
      }
      cursor.totals.checked++;
      var foundDone = false;

      // A) May `pageId` na sa `STUDENTS` — i-verify via `getPage`:
      if (cleanIdDigits(st.pageId)) {
        var r0 = bGetPage(st.pageId, m);
        if (r0.ok && r0.data && (up(r0.data.status || "LIVE") === "LIVE" || up(r0.data.status) === "DRAFT")) {
          applyPageToSt(st, r0.data, true); foundDone = true;
        } else if (r0.status === 404) {
          st.pageId = ""; st.pageStatus = "Page not found (404 on Blogger)"; st.updatedAt = nowStamp();
          writeStudentRow(st);
        }
      }

      // B) Kung walang makuha dito, hanapin sa read-only `FOR BLOGGER` hints (lalo `18Rk` `FOR BLOGGER` — 56 CSA Page IDs doon!):
      if (!foundDone) {
        var codeS = programCodeOf(st.program) || up(st.program), cnFull = titleCleanNameForPage(st) || st.fullName;
        var candH = hints.filter(function (h) {
          if (claimed[h.pid] && claimed[h.pid] !== studentKey(st)) return false;
          if (codeS && h.program && h.program !== codeS) return false;
          if (st.email && h.email && !isSharedEmail(st.email) && st.email === h.email) return true;
          var hn = h.cleanFull || h.clean || h.title;
          if (hn && namesMatchCleanly(hn, cnFull)) return true;
          var sa = splitFullSimple(hn), sl = text(st.lastName), sf = text(st.firstName);
          return !!(sa.last && sl && lettersKey(sa.last) === lettersKey(sl) && firstWordClean(sa.first) === firstWordClean(sf));
        });
        var verP = {}, verList = [];
        for (var hi = 0; hi < candH.length; hi++) {
          if (Date.now() - t0 > budgetMs - 3000) break;
          var hh = candH[hi];
          if (verP[hh.pid]) continue;
          var gr = bGetPage(hh.pid, m);
          if (gr.ok && gr.data) {
            var pst = up(gr.data.status || "LIVE");
            if (pst === "LIVE" || pst === "DRAFT") { verP[hh.pid] = true; verList.push({ pid: hh.pid, pg: gr.data }); }
          }
        }
        if (verList.length === 1) { applyPageToSt(st, verList[0].pg, false); foundDone = true; }
        else if (verList.length > 1) {
          cursor.totals.ambig++;
          if (cursor.notes.length < 12) cursor.notes.push("Ambiguous (not linked, to avoid linking the wrong page): " + st.fullName + " → candidates: " + verList.map(function (v) { return v.pid + " (" + v.pg.title + ")"; }).join(" | "));
          cursor.lastRow = st.row;
          continue;
        }
      }

      cursor.lastRow = st.row;
      if (!foundDone && p.includeBlogList === false) {
        cursor.totals.stillNoPage++;
        if (cursor.notes.length < 12) cursor.notes.push("No page yet: " + (titleCleanNameForPage(st) || st.fullName));
      }
    }
    // Matapos ang stage `match`: kung `includeBlogList` (default ON!) mag-sweep pa sa Blogger admin `pages.list` (`LIVE`+`DRAFT`) para sa mga natitirang wala pang page:
    cursor.stage = (p.includeBlogList === false) ? "finish" : "sweep";
    cursor.pageToken = "";
  }

  if (cursor.stage === "sweep") {
    var needFind = stList.filter(function (st) { return inScope(st) && !cleanIdDigits(st.pageId); });
    if (!needFind.length || p.includeBlogList === false) {
      cursor.stage = "finish";
    } else {
      // Bawat `doPost` call sa stage na ito ay kumukuha ng ~3 pages ng `pages.list` (hanggang 1,500 lightweight rows, ~4–6s):
      var pagesScanned = 0;
      while (pagesScanned < 3 && Date.now() - t0 < budgetMs - 5000) {
        var lp = bListPagesOnePage(cursor.pageToken || "", m); // `GET` `view=ADMIN&status=LIVE&status=DRAFT` `fetchBodies=false`
        pagesScanned++;
        if (!lp.ok) {
          if (cursor.notes.length < 15) cursor.notes.push("Blogger `pages.list` sweep note (HTTP " + lp.status + "): " + lp.message + " — used the already verified links from `STUDENTS` and `FOR BLOGGER` hints.");
          cursor.stage = "finish"; break;
        }
        // Hanapin sa `lp.items` para sa estudyanteng wala pa ring `pageId` sa `stList`:
        needFind = stList.filter(function (st) { return inScope(st) && !cleanIdDigits(st.pageId); });
        if (!needFind.length) { cursor.stage = "finish"; break; }
        var bestBySt = {};
        for (var pi = 0; pi < lp.items.length; pi++) {
          var bp = lp.items[pi];
          if (claimed[bp.id]) continue;
          var ct = cleanPageTitleName(bp.title), ctL = lettersKey(ct);
          if (!ctL) continue;
          for (var si = 0; si < needFind.length; si++) {
            var st2 = needFind[si], lk = lettersKey(st2.lastName), fw = firstWordClean(st2.firstName);
            if (lk && ctL.indexOf(lk) >= 0 && (!fw || ctL.indexOf(fw) >= 0) && titleOrSlugHasProg(bp, programCodeOf(st2.program))) {
              if (!bestBySt[st2.row]) bestBySt[st2.row] = [];
              if (bestBySt[st2.row].indexOf(bp) < 0) bestBySt[st2.row].push(bp);
            }
          }
        }
        Object.keys(bestBySt).forEach(function (rowK) {
          var stT = null;
          for (var x = 0; x < stList.length; x++) if (String(stList[x].row) === String(rowK)) stT = stList[x];
          if (!stT || cleanIdDigits(stT.pageId)) return;
          var cList = bestBySt[rowK];
          // Verify inner `CERTIFICATION PROGRAM` via `getPage` kapag konti lang (`<= 5` bawat slice — mabilis!):
          var okCands = [];
          for (var c = 0; c < cList.length && c < 5; c++) {
            var gp = bGetPage(cList[c].id, m);
            if (!gp.ok || !gp.data) continue;
            var ic = readCellVal(String(gp.data.content || ""), "CERTIFICATION PROGRAM"), codeW = programCodeOf(stT.program);
            var progOk = !codeW || !ic || programCodeOf(ic) === codeW || titleOrSlugHasProg(gp.data, codeW);
            if (progOk) okCands.push(gp.data);
          }
          if (okCands.length === 1) applyPageToSt(stT, okCands[0], false);
        });
        cursor.pageToken = lp.nextPageToken || "";
        if (!cursor.pageToken) { cursor.stage = "finish"; break; }
      }
      // Finish hint count para sa summary:
      if (cursor.stage === "finish") {
        var missingNow = stList.filter(function (st) { return inScope(st) && !cleanIdDigits(st.pageId); });
        cursor.totals.stillNoPage = missingNow.length;
        for (var mi = 0; mi < Math.min(missingNow.length, 15); mi++) {
          var nmM = titleCleanNameForPage(missingNow[mi]) || missingNow[mi].fullName;
          if (cursor.notes.length < 20) cursor.notes.push("No matching page found on Blogger for " + nmM + " (" + nmM.length + " chars) — eligible for `Create Pages`!");
        }
      }
    }
  }

  mergeForBloggerFromStudents(changedRows);
  flushLogs();
  var allDone = cursor.stage === "finish";
  if (allDone) {
    var stFinal = readStudents().list, scopeFinal = stFinal.filter(inScope);
    var finalMiss = scopeFinal.filter(function (st) { return !cleanIdDigits(st.pageId); });
    return {
      ok: true, mode: "done", done: true, title: "Sync Pages from Blogger — DONE (Blogger `GET` read-only only!)",
      summary: { checked: scopeFinal.length, withPageLinkedOnStudents: scopeFinal.length - finalMiss.length, stillWithoutPage: finalMiss.length, totalsFromRun: cursor.totals },
      message: "We only read Blogger using `GET` (`pages.list` `view=ADMIN` covering `LIVE` and `DRAFT` plus `getPage` verification) — **no page was created, edited, or deleted on Blogger!** `PAGE ID` (`@` text format), `PAGE STATUS` (`Published`/`Draft`), and `LIVE URL` were saved in **V2 `STUDENTS`**, and `PAGE ID` in **V2 `FOR BLOGGER`**. Nothing in `18Rk`/`1jEI` was written.",
      notes: cursor.notes,
      links: [{ label: "Open V2 STUDENTS (with PAGE ID)", url: v2TabUrl("STUDENTS") }, { label: "Open V2 FOR BLOGGER", url: v2TabUrl("FOR BLOGGER") }],
      suggestNextAction: finalMiss.length ? "previewCreatePages" : "previewQr"
    };
  }
  return syncChunkReturn(cursor, false, m, "Sync Pages running (Blogger GET read-only)...");
}

function syncChunkReturn(cursor, isDone, m, msg) {
  logRow("sync", "SYNC PAGES (batch)", "progress — totals so far: " + JSON.stringify(cursor.totals));
  flushLogs();
  return {
    ok: true, mode: "progress", done: isDone, cursor: isDone ? null : cursor, nextCursor: isDone ? null : cursor,
    processed: cursor.totals.checked || (cursor.totals.linked || 0),
    summary: { runningTotals: cursor.totals },
    message: msg + " Counts so far: linked = " + (cursor.totals.linked || 0) + ", checked = " + (cursor.totals.checked || 0) + "."
  };
}


// ===================== FILE: 07_create_qr.js =====================
// ======================================================================
// 07. PHASE 2A — `Create Pages` (`previewCreatePages`, `createPages`) AT
//     PHASE 3 — QR (`previewQr`, `createQr` — LAHAT ng may page, hindi lang passers,
//     at **ISAVE SA FOLDER (`QR UPLOADING` / `QR_FOLDER_ID`) LAHAT NG GAGAWAN!**)
// ======================================================================

// ---------- Shared Blogger blog-index pre-step para sa `Create Pages` (laging chineck ang actual blog LIVE+DRAFT bago mag-POST) ----------

function driveListFiles(folderId, foldersToo) {
  var all = [], tok = "", guard = 0, tokH = "Bearer " + ScriptApp.getOAuthToken();
  do {
    var q = "'" + folderId + "' in parents and trashed = false";
    var u = CFG.DRIVE_API + "/files?q=" + encodeURIComponent(q) + "&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true" +
      "&fields=" + encodeURIComponent("nextPageToken,files(id,name,mimeType,description,webViewLink)") +
      (tok ? "&pageToken=" + encodeURIComponent(tok) : "");
    var resp = UrlFetchApp.fetch(u, { method: "get", headers: { "Authorization": tokH }, muteHttpExceptions: true });
    var code = resp.getResponseCode(), d = null;
    try { d = JSON.parse(resp.getContentText() || "{}"); } catch (e) {}
    if (code < 200 || code >= 300) throw new Error("Drive folder list failed (HTTP " + code + ") for folder " + folderId + ": " + ((d && d.error && d.error.message) || resp.getContentText().slice(0, 150)));
    (d.files || []).forEach(function (f) {
      var isF = f.mimeType === "application/vnd.google-apps.folder";
      if (isF && !foldersToo) return;
      all.push({ id: String(f.id), name: text(f.name), isFolder: isF, mime: text(f.mimeType), description: text(f.description), url: text(f.webViewLink) || ("https://drive.google.com/file/d/" + f.id + "/view") });
    });
    tok = d.nextPageToken || "";
    guard++;
  } while (tok && guard < 30);
  return all;
}

function driveMakeSubFolder(parentId, name) {
  var resp = UrlFetchApp.fetch(CFG.DRIVE_API + "/files?supportsAllDrives=true&fields=id,name,webViewLink", {
    method: "post",
    headers: { "Authorization": "Bearer " + ScriptApp.getOAuthToken() },
    contentType: "application/json",
    payload: JSON.stringify({ name: name, mimeType: "application/vnd.google-apps.folder", parents: [parentId] }),
    muteHttpExceptions: true
  });
  var d = JSON.parse(resp.getContentText() || "{}");
  if (resp.getResponseCode() >= 300 || !d.id) throw new Error("Could not create Drive folder `" + name + "`: " + resp.getContentText().slice(0, 200));
  return { id: String(d.id), name: d.name || name, url: text(d.webViewLink) || ("https://drive.google.com/drive/folders/" + d.id) };
}

// SCOPE helper para sa Phase 2A: filter ng `STUDENTS` rows mula sa `group` (`GROUPS` label tulad ng `CSA BATCH 18` o `ALL`) at `program`:
function scopeFilterFn(p, m) {
  var g = cleanOneLine(p.group || (m || settingsMap()).ACTIVE_BATCH || "CSA BATCH 18"), allG = up(g) === "ALL" || !g;
  var wantProg = programCodeOf(p.program || "") || up(p.program || "");
  return function (st) {
    var okG = allG || normBatch(st.batch) === normBatch(g) || sameBatch(st.batch, g);
    var okP = !wantProg || (programCodeOf(st.program) || up(st.program)) === wantProg;
    return okG && okP;
  };
}

function inScopeLabelsText(p, m) {
  var g = cleanOneLine(p.group || (m || settingsMap()).ACTIVE_BATCH || "CSA BATCH 18");
  return up(g) === "ALL" ? ("ALL STUDENTS on V2 `STUDENTS`" + (p.program ? (" (program " + p.program + ")") : "")) : ("GROUPS/BATCH `" + g + "`");
}

// Bikin ang cache ng buong Blog `pages.list` (`LIVE` + `DRAFT`, lightweight `id,title,url,status` lang!) gamit ang cursor paging
// kaya hindi lalagpas ng ~25s bawat HTTP `doPost` call (at walang bago ginagawang duplicate page!).
// Ginagamit natin ang `CacheService.getScriptCache()` (naka-chunk sa ≤65,000 chars kada piece — lampas sa 100KB limit per cache entry ay safe!)
// para sa blog index imbes na `Script Properties` na may 500KB TOTAL quota lang para sa buong script. Ang `spSet` ay para sa maliit na metadata lang.
function blogIdxSaveCache(propKey, items, pageToken, doneFlag) {
  var s = JSON.stringify(items || []), cache = CacheService.getScriptCache(), n = Math.ceil(s.length / 65000) || 1;
  for (var i = 0; i < n; i++) {
    try { cache.put(propKey + "_C" + i, s.slice(i * 65000, (i + 1) * 65000), 21600); } catch (eC) {}
  }
  spSet(propKey, { done: !!doneFlag, pageToken: String(pageToken || ""), chunks: n });
}
function blogIdxReadCache(propKey) {
  var meta = spGet(propKey);
  if (!meta) return null;
  if (!meta.chunks) return meta.items ? meta : null; // legacy fallback kung maliit pa
  var cache = CacheService.getScriptCache(), s = "";
  for (var i = 0; i < Number(meta.chunks); i++) {
    var part = cache.get(propKey + "_C" + i);
    if (part === null || part === undefined) return null; // expired ang cache piece — rebuild from Blogger read-only index
    s += part;
  }
  try { return { items: JSON.parse(s) || [], pageToken: meta.pageToken || "", done: !!meta.done }; } catch (eP) { return null; }
}

function stageBuildBlogIndex(cursor, m, t0, budgetMs, propKey) {
  var cached = blogIdxReadCache(propKey);
  if (cached && cached.done && (cached.items || []).length !== 0) return { ok: true, doneIndex: true, items: cached.items };
  var st = cached ? { items: cached.items || [], pageToken: cached.pageToken || "" } : { items: [], pageToken: "" };
  while (Date.now() - t0 < budgetMs - 6000) {
    var lp = bListPagesOnePage(st.pageToken, m); // GET only (read-only sa Blogger!)
    if (!lp.ok) return { ok: false, message: "Could not fetch Blogger admin `pages.list` (`LIVE` + `DRAFT`): HTTP " + lp.status + " — " + lp.message };
    for (var i = 0; i < lp.items.length; i++) st.items.push(lp.items[i]);
    st.pageToken = lp.nextPageToken || "";
    if (!st.pageToken) {
      blogIdxSaveCache(propKey, st.items, "", true);
      return { ok: true, doneIndex: true, items: st.items };
    }
  }
  blogIdxSaveCache(propKey, st.items, st.pageToken, false);
  return { ok: true, doneIndex: false, nextCursor: { stage: "index" } };
}

// ---------- Menu items 11 & 12: `previewCreatePages` / `createPages` ----------

function getTemplateHtmlForNew(m) {
  var tid = text(sVal(m, "TEMPLATE_PAGE_ID", ""));
  if (tid) {
    var g = bGetPage(tid, m);
    if (g.ok && g.data && text(g.data.content)) return { html: String(g.data.content), from: "Blogger template page " + tid };
  }
  return { html: PAGE_TEMPLATE, from: "built-in ACTI PAGE_TEMPLATE" };
}

function newPageDatesFor(code, batchLabel, bDates, m) {
  var dRow = dateRowFor(code, batchLabel, bDates || []);
  if (dRow && text(dRow.since)) {
    var since = formatDate(dRow.since), until = text(dRow.validUntil) ? formatDate(dRow.validUntil) : formatDate(addYears(dRow.since, 2));
    if (since) return { since: since, until: until, from: "BLOG DATES (" + dRow.program + " " + dRow.batch + ")" };
  }
  var sRaw = sVal(m, "MEMBERSHIP_START", ""), uRaw = sVal(m, "MEMBERSHIP_END", "");
  var sT = formatDate(sRaw) || text(sRaw), uT = formatDate(uRaw) || formatDate(addYears(sRaw, 2)) || text(uRaw);
  return { since: sT, until: uT, from: "V2 SETTINGS (`MEMBERSHIP_START` / `MEMBERSHIP_END`)" };
}

function getBlogDatesList(m) {
  var sh = v2Sheet("BLOG DATES", true), lastR = Math.max(1, sh.getLastRow());
  var vals = sh.getRange(1, 1, lastR, 8).getDisplayValues(), heads = vals[0].map(normHead);
  var cProg = heads.indexOf("PROGRAM"), cBatch = heads.indexOf("BATCH"), cSince = -1, cUntil = heads.indexOf("VALID UNTIL"), cNote = heads.indexOf("NOTE");
  for (var i = 0; i < heads.length; i++) if (heads[i].indexOf("SINCE") === 0) { cSince = i; break; } // `SINCE` o `SINCE (DATE OF MEMBERSHIP)` — startsWith rule!
  if (cSince < 0) cSince = 2;
  if (cProg < 0) cProg = 0; if (cBatch < 0) cBatch = 1;
  var out = [];
  for (var r = 1; r < vals.length; r++) {
    if (!text(vals[r][cProg]) && !text(vals[r][cBatch])) continue;
    out.push({ row: r + 1, program: text(vals[r][cProg]), batch: text(vals[r][cBatch]), since: vals[r][cSince], validUntil: cUntil >= 0 ? vals[r][cUntil] : "", note: cNote >= 0 ? text(vals[r][cNote]) : "" });
  }
  return out;
}

function emailProgramNamesMap() {
  var m = {}, sh = v2Sheet("EMAIL PROGRAMS", true), lastR = Math.max(1, sh.getLastRow());
  var vals = sh.getRange(1, 1, lastR, 9).getDisplayValues();
  for (var i = 1; i < vals.length; i++) { var c = programCodeOf(vals[i][0]) || up(vals[i][0]); if (c && !m[c]) m[c] = text(vals[i][1]) || PROGRAM_NAMES[c] || c; }
  return m;
}

function planCreateFromList(stRows, blogPagesList, m, optsIn) {
  var o = optsIn || {}, emailProgMap = emailProgramNamesMap(), bDates = getBlogDatesList(m);
  var photoW = sNum(m, "PHOTO_WIDTH", 1200);
  var allowConsentOverride = o.allowConsentOverride === true;

  // Index ng blog pages (`LIVE` + `DRAFT`):
  var byId = {}, cleanByCk = {};
  (blogPagesList || []).forEach(function (bp) {
    byId[bp.id] = bp;
    var ck = lettersKey(cleanPageTitleName(bp.title));
    if (ck) { if (!cleanByCk[ck]) cleanByCk[ck] = []; cleanByCk[ck].push(bp); }
  });

  var toCreate = [], alreadyHas = [], held = [], ambiguous = [];
  stRows.forEach(function (st) {
    var code = programCodeOf(st.program) || up(st.program);
    var fullClean = titleCleanNameForPage(st) || cleanPageTitleName(st.fullName), titleClean = [fullClean, code].filter(Boolean).join(", ");
    var dInfo = newPageDatesFor(code, st.batch, bDates, m);

    // Isang student na nasa `STUDENTS` na may `pageId`:
    if (st.pageId && !isTrashedStatus(st.pageStatus) && (!blogPagesList || byId[st.pageId])) {
      alreadyHas.push({ name: fullClean, pid: st.pageId, status: up(st.pageStatus) || "linked on STUDENTS", url: st.liveUrl, via: "already has a `PAGE ID` in V2 `STUDENTS`" });
      return;
    }
    // Hanapin din sa blog list via clean page title + program (kahit na-dirty ang URL slug):
    var ckM = lettersKey(cleanPageTitleName(titleClean)), candPages = (ckM && cleanByCk[ckM] ? cleanByCk[ckM] : []).filter(function (bp) {
      return bp.status !== "SOFT_TRASHED" && namesMatchCleanly(cleanPageTitleName(bp.title), fullClean) && titleOrSlugHasProg(bp, code);
    });
    var byTitle = [];
    if (!candPages.length) {
      var cnck = lettersKey(fullClean);
      if (cnck) (cleanByCk[cnck] || []).forEach(function (bp) { if (bp.status !== "SOFT_TRASHED" && titleOrSlugHasProg(bp, code) && namesMatchCleanly(cleanPageTitleName(bp.title), fullClean)) byTitle.push(bp); });
      candPages = byTitle;
    }
    if (candPages.length > 1) {
      ambiguous.push({ name: fullClean, reason: candPages.length + " existing pages on Blogger match this clean name — run Sync Pages first and check the PAGE ID (will not create a duplicate!)" });
      return;
    }
    if (candPages.length === 1) {
      alreadyHas.push({ name: fullClean, pid: candPages[0].id, status: candPages[0].status, url: candPages[0].url, via: "found on Blogger `pages.list` (LIVE/DRAFT) — will link on `STUDENTS` and will not create a new page!", foundTitle: candPages[0].title });
      return;
    }

    // Consent / privacy holds (base sa CC `phase3PrivacyHold`):
    var consentT = text(st.consent), fbNo = NO_FB_RE.test(consentT), dontPostH = NO_POST_RE.test(consentT) || NO_POST_RE.test(text(st.remarks));
    var reason = "";
    if (dontPostH) reason = "Consent/remarks says `DONT POST` — will never create a page for this student!";
    else if (!consentT && !allowConsentOverride) reason = "No `CONSENT` value found in ACTI REGISTRATION (e.g. rows from the `PROGRAM` list like staff emails without a registration form). If you personally verified consent, tick the `allowConsentOverride` checkbox on Phase 2 in Control Center — note `DONT POST` is still never created.";
    if (reason) { held.push({ name: fullClean, reason: reason }); return; }

    var rawPhoto = o.photoSource === "posterFirst" && text(st.posterLink) ? text(st.posterLink) : text(st.photo);
    var ph = normalizePhoto(rawPhoto, photoW), certT = text(st.certNo), gradeT = text(st.grade) ? formatGrade(st.grade) : "";
    var hasForUpd = /FOR\s*UPDATE/i.test([st.pageStatus, st.certNo, st.remarks, st.grade].join(" "));
    toCreate.push({
      stRow: st.row, fullName: fullClean, innerName: fullClean, title: titleClean, program: code, programName: emailProgMap[code] || PROGRAM_NAMES[code] || code,
      batch: st.batch, email: st.email, rawPhoto: rawPhoto, photoUrlForImg: ph.kind === "drive" ? ph.url : BLANK_PIXEL, photoFileId: ph.kind === "drive" ? ph.fileId : "",
      photoNote: ph.kind === "drive" ? ("photo from Drive ID " + ph.fileId) : (rawPhoto ? "non-Drive link (using blank placeholder pixel)" : "no photo link (using blank pixel)"),
      cert: certT || "pending", hasCert: !!certT, grade: gradeT, hasGrade: !!gradeT,
      passwordInit: sanitizePassword(certT ? generatePassword(st.lastName, certT) : sVal(m, "MEMBERSHIP_PASSWORD", "123123")),
      since: dInfo.since, until: dInfo.until, datesFrom: dInfo.from, forUpdate: hasForUpd
    });
  });
  return { toCreate: toCreate, alreadyHas: alreadyHas, held: held, ambiguous: ambiguous };
}
function isTrashedStatus(stStatus) { return /^(TRASH|DELETED)/i.test(text(stStatus)); }

// Cursor-driven create pages so laging nagla-live sa actual blog (`pages.list` index muna bago pumunta sa creation loop).
function actionPreviewCreatePages(p) {
  var m = settingsMap(), t0 = Date.now(), cursor = p.cursor && typeof p.cursor === "object" ? p.cursor : { stage: "index" };
  var propKey = "BV2_BLOG_IDX_PREVIEW";
  if (cursor.stage === "index") {
    var stIdx = blogIdxReadCache(propKey);
    if (!stIdx || !stIdx.done) {
      if (!stIdx) blogIdxSaveCache(propKey, [], "", false);
      var rIdx = stageBuildBlogIndex(cursor, m, t0, CFG.WORK_BUDGET_MS, propKey);
      if (!rIdx.ok) { spDel(propKey); return { ok: false, error: rIdx.message }; }
      if (!rIdx.doneIndex) {
        return { ok: true, done: false, nextCursor: { stage: "index" }, title: "Checking all LIVE + DRAFT pages on Blogger...", summary: { status: "Building blog page index (anti-duplicate check)..." }, message: "Reading the blog's page list (`pages.list` LIVE + DRAFT, about 500 pages per call) to make sure no duplicate page is created even for students not linked in `STUDENTS` yet..." };
      }
    }
    cursor.stage = "plan";
  }
  var blogIdx = blogIdxReadCache(propKey) || { items: [] };
  spDel(propKey); // clean up right after so malinis ang ScriptProperties!

  var stAll = readStudents().list, inSc = stAll.filter(scopeFilterFn(p, m));
  if (!inSc.length) {
    return { ok: true, mode: "preview", done: true, title: "Preview New Pages to Create — 0 `STUDENTS` in scope", summary: { studentsInScope: 0 }, message: "There are no `STUDENTS` rows in V2 for this scope yet! Run **Phase 2A → `Preview FOR BLOGGER List` / `Apply — Write to V2 STUDENTS & FOR BLOGGER`** first to save students into `STUDENTS`, then run `Sync Pages from Blogger`." };
  }
  var plan = planCreateFromList(inSc, blogIdx.items || [], m, { allowConsentOverride: p.allowConsentOverride === true, photoSource: p.photoSource || "2x2" });
  var rowsP = plan.toCreate.slice(0, 80).map(function (it) { return [it.fullName, it.title, it.program + " · " + it.batch, it.photoNote, it.since + " → " + it.until, it.datesFrom.split(" (")[0]]; });
  return {
    ok: true, mode: "preview", done: true, title: "Preview New Pages to Create (verified against existing LIVE & DRAFT pages on blog!)",
    summary: { willCreate: plan.toCreate.length, alreadyHavePageSkip: plan.alreadyHas.length, heldConsentOrReview: plan.held.length, ambiguousBlogPages: plan.ambiguous.length },
    message: "Verified against the real Blogger admin `pages.list` (`LIVE` + `DRAFT`) — students in `Already have page` (" + plan.alreadyHas.length + ") **will NOT get a new page**! Scope: **" + inScopeLabelsText(p, m) + "**.\n\n• **DRAFT** = `isDraft=true` (saved as Draft on Blogger; not public until you publish it).\n• **LIVE** = `isDraft=false` (published on the public blog right away!). Rows tagged `FOR UPDATE` are excluded in `LIVE` mode.\n• Dates placed on NEW pages are shown in column `SINCE → UNTIL` (from `BLOG DATES` if a matching row exists, otherwise from `SETTINGS` `MEMBERSHIP_START`/`END` — you can change them in `SETTINGS` or via the **Blog Dates** tab).",
    columns: ["Student", "Blogger page `title`", "Program · Batch", "Initial photo", "SINCE → VALID UNTIL", "Dates source"], rows: rowsP,
    extraColumns: plan.held.length ? ["HELD student", "Why held back from page creation"] : [],
    extraRows: plan.held.slice(0, 20).map(function (h) { return [h.name, h.reason]; }),
    previewPayload: { group: p.group || "", program: p.program || "", allowConsentOverride: !!p.allowConsentOverride, photoSource: p.photoSource || "2x2" },
    links: [{ label: "Open V2 STUDENTS tab", url: v2TabUrl("STUDENTS") }, { label: "Open V2 BLOG DATES tab", url: v2TabUrl("BLOG DATES") }]
  };
}

// Action 12 `createPages` — `DRAFT` o `LIVE` na pinili mo sa UI, auto-continue kapag marami (cursor paging bawat ~25s):
function actionCreatePages(p) {
  var m = settingsMap(), t0 = Date.now(), budgetMs = CFG.WORK_BUDGET_MS, modeType = p.mode === "LIVE" ? "LIVE" : "DRAFT";
  if (isPaused()) return { ok: true, done: false, paused: true, nextCursor: p.cursor || { stage: "index", workRow: 0, createdRows: [] }, summary: { paused: true }, message: "`PAUSED = YES` in V2 `SETTINGS` — Create Pages queue paused! Click Resume Queue to continue." };

  var cursor = p.cursor && typeof p.cursor === "object" ? JSON.parse(JSON.stringify(p.cursor)) : { stage: "index", workRow: 0, alreadyLinkedRows: [] };
  // `createdRows` hindi kailanganin na puno — itatanim lang sa V2 `STUDENTS` via targeted row writes; cum stats sa maliit na `tot` object:
  if (!cursor.tot) cursor.tot = { created: 0, linkedExisting: 0, skipped: 0, failed: 0 };

  // Stage 1: build small Blog Index (`LIVE` + `DRAFT` lightweight) para makita kung meron nang page bago mag-create!
  if (cursor.stage === "index") {
    var rIdx = stageBuildBlogIndex(cursor, m, t0, budgetMs, "BV2_BLOG_IDX_CREATE");
    if (!rIdx.ok) { spDel("BV2_BLOG_IDX_CREATE"); return { ok: true, done: true, fatal: true, title: "Create Pages — STOPPED (safety fail-closed)", summary: {}, message: rIdx.message + "\n\nWe stopped without creating anything because we could not verify existing pages on the blog (creating blind could make duplicates!). Check Blogger API enablement in Run Health Check." }; }
    if (!rIdx.doneIndex) {
      return { ok: true, mode: "progress", done: false, nextCursor: { stage: "index", workRow: 0, tot: cursor.tot, extraPlan: cursor.extraPlan || null }, summary: cursor.tot, message: "Checking existing LIVE & DRAFT pages across the blog first (to prevent duplicate pages)..." };
    }
    cursor.stage = "work";
    // Compute ang full `plan` ng `toCreate` (na na-check laban sa blog list!) + `alreadyHas` para i-link muna sa `STUDENTS` yung mga existing pages:
    var stAll0 = readStudents().list, scF = scopeFilterFn(p, m), inSc0 = stAll0.filter(scF);
    var blogItems = rIdx.items || [];
    var plan0 = planCreateFromList(inSc0, blogItems, m, { allowConsentOverride: p.allowConsentOverride === true, photoSource: p.photoSource || "2x2" });
    // Importanteng safety fix: ANG `cursor.rowsList` ay EKSAKTONG `plan0.toCreate` (`STUDENTS` row numbers) lamang — kaya ang mga `held` (kulang sa consent/review) at `ambiguous` ay HINDI kailanman kasama sa gagawang pages!
    cursor.rowsList = plan0.toCreate.map(function (it) { return Number(it.stRow); }).filter(function (n) { return n > 1; }).sort(function (a, b) { return a - b; });
    // I-link sa V2 `STUDENTS` ang `alreadyHas` na walang `pageId` doon dati (nagagamit ng `stRow` o clean match!):
    var linkedExtra = [];
    (plan0.alreadyHas || []).forEach(function (a) {
      if (a.via && a.via.indexOf("found on Blogger") === 0) {
        for (var i = 0; i < stAll0.length; i++) {
          if (titleCleanNameForPage(stAll0[i]) === a.name && !stAll0[i].pageId) { stAll0[i].pageId = String(a.pid); stAll0[i].liveUrl = text(a.url) || stAll0[i].liveUrl; stAll0[i].pageStatus = up(a.status) === "LIVE" ? "Published" : "Draft"; writeStudentRow(stAll0[i]); linkedExtra.push(stAll0[i]); }
        }
      }
    });
    if (linkedExtra.length) mergeForBloggerFromStudents(linkedExtra);
    cursor.tot.alreadyLinked = linkedExtra.length;
    spDel("BV2_BLOG_IDX_CREATE"); // malinis na agad (hindi pumupuno sa ScriptProperties)!
  }

  // Stage 2: process actual creation items sa order ng `plan.toCreate` — `workRow` = last `stRow` na na-process na:
  // Para deterministic ang order, i-save ang maliit na list ng student row numbers na gagawan sa `cursor.rowsList` (mga numerong sheet row lang — maliit!):
  var stList = readStudents().list, inScAll = stList.filter(scopeFilterFn(p, m));
  if (!cursor.rowsList) cursor.rowsList = [];
  var workList = cursor.rowsList || [], pos = Number(cursor.workRow || 0); // `workRow` dito = INDEX sa `workList` (na naka-sort na):
  // (Note: i-adjust nating gamit ay index cursor sa `workList` — clean!)
  var nextIdx = Number(cursor.idx || 0);
  var tplInfo = null, bDates = getBlogDatesList(m), emailProgMap = emailProgramNamesMap(), photoW = sNum(m, "PHOTO_WIDTH", 1200), logoNew = sVal(m, "NEW_PAGE_LOGO_URL", "https://i.imgur.com/5L3LOXc.png");
  var touched = [];

  while (nextIdx < workList.length) {
    if (isPaused()) {
      mergeForBloggerFromStudents(touched);
      return { ok: true, done: false, paused: true, nextCursor: { stage: "work", idx: nextIdx, rowsList: workList, tot: cursor.tot }, summary: cursor.tot, message: "Paused (`PAUSED = YES` in `SETTINGS`) — progress saved. Click Resume Queue or set `PAUSED` to NO to continue." };
    }
    if (Date.now() - t0 > budgetMs - 4000) {
      mergeForBloggerFromStudents(touched);
      logRow(p.by || "create", "CREATE PAGES (" + modeType + ") batch", "created=" + cursor.tot.created + ", failed=" + cursor.tot.failed + ", pos=" + nextIdx + "/" + workList.length);
      flushLogs();
      return { ok: true, mode: "progress", done: false, nextCursor: { stage: "work", idx: nextIdx, rowsList: workList, tot: cursor.tot }, summary: cursor.tot, message: "Create Pages progress (" + modeType + ") — auto-continuing chunks..." };
    }

    var rowNum = workList[nextIdx];
    // Read fresh from V2 `STUDENTS` sheet by actual row number (`sh.getRange(rowNum, ...)` — V2-only!):
    var shSt = v2Sheet("STUDENTS", true);
    var rowArr = shSt.getRange(rowNum, 1, 1, 33).getDisplayValues()[0];
    var st = sFromRow(rowArr, rowNum);

    // Skip kung meron nang `pageId` sa `STUDENTS` ngayon (`last-run` check — hindi magdodoble!):
    if (cleanIdDigits(st.pageId)) { cursor.tot.linkedExisting++; nextIdx++; continue; }

    var fullClean = titleCleanNameForPage(st), code = programCodeOf(st.program) || up(st.program), titleClean = [fullClean, code].filter(Boolean).join(", ");
    // Live forbidden while any `FOR UPDATE` on planned row:
    if (modeType === "LIVE" && /FOR\s*UPDATE/i.test([st.pageStatus, st.certNo, st.remarks, st.grade].join(" "))) {
      cursor.tot.skipped++; cursor.lastNote = "Skipped LIVE (`FOR UPDATE` field): " + fullClean; nextIdx++; continue;
    }

    // Re-check kontra `FOR BLOGGER` hints bago `POST` (mabilis na hint check para hindi mag-doble kahit na may na-link nang iba):
    var rawPhoto = p.photoSource === "posterFirst" && text(st.posterLink) ? text(st.posterLink) : text(st.photo), ph = normalizePhoto(rawPhoto, photoW);
    if (p.makePhotoPublic !== false && ph.kind === "drive") {
      try { driveMakePublicSafe(ph.fileId); } catch (eP) {}
    }

    if (!tplInfo) tplInfo = getTemplateHtmlForNew(m);
    var dInfo = newPageDatesFor(code, st.batch, bDates, m), certT = text(st.certNo);
    var built = newPageContentHtml({
      templateHtml: tplInfo.html,
      photoUrl: ph.kind === "drive" ? ph.url : BLANK_PIXEL,
      name: fullClean, programName: emailProgMap[code] || PROGRAM_NAMES[code] || code,
      membershipNo: certT || "pending", finalGrade: text(st.grade) ? formatGrade(st.grade) : "",
      password: sanitizePassword(certT ? generatePassword(st.lastName, certT) : sVal(m, "MEMBERSHIP_PASSWORD", "123123")),
      since: dInfo.since, until: dInfo.until, logoUrl: logoNew
    });

    // Durable intent sa V2 `STUDENTS` bago `POST`:
    st.pageStatus = "CREATING (" + modeType + ")"; st.titleName = titleClean; writeStudentRow(st); SpreadsheetApp.flush();

    var ins = bInsertPage(titleClean, built.content, modeType === "DRAFT", m); // `POST ?isDraft=true` (DRAFT) o `?isDraft=false` (LIVE)
    if (!ins.ok || !ins.data || !ins.data.id) {
      st.pageStatus = "Create error (" + ins.status + ") — review"; writeStudentRow(st);
      cursor.tot.failed++;
      logRow("create", "CREATE PAGE ERROR", fullClean + " — HTTP " + ins.status + ": " + ins.message);
      nextIdx++;
      continue;
    }
    var newPid = String(ins.data.id), gp = bGetPage(newPid, m), pgObj = (gp.ok && gp.data) ? gp.data : ins.data;
    var stNow = up(pgObj.status || (modeType === "LIVE" ? "LIVE" : "DRAFT"));
    st.pageId = newPid; // agad i-save sa V2 `STUDENTS` (`@` format sa `writeStudentRow`!)
    st.pageStatus = stNow === "LIVE" ? "Published" : (stNow === "DRAFT" ? "Draft" : stNow);
    st.liveUrl = text(pgObj.url) || text(ins.data.url);
    st.updatedAt = nowStamp();
    writeStudentRow(st); SpreadsheetApp.flush();
    touched.push(st);
    cursor.tot.created++;
    nextIdx++;
  }

  mergeForBloggerFromStudents(touched);
  logRow(p.by || "create", "CREATE PAGES COMPLETED (" + modeType + ")", "Created " + cursor.tot.created + " new pages (" + modeType + "); failed " + cursor.tot.failed + ".");
  flushLogs();
  return {
    ok: true, done: true, mode: "done", title: "Create Pages — DONE (" + modeType + " mode!)",
    summary: { newlyCreatedPages: cursor.tot.created, skippedAlreadyHadPage: cursor.tot.linkedExisting, skippedForUpdateOrOther: cursor.tot.skipped, failed: cursor.tot.failed },
    message: "Queue finished! Created **" + cursor.tot.created + "** new pages as **" + modeType + "** (for `DRAFT`, they stay as private Drafts on Blogger and are not public yet). `PAGE ID` and `LIVE URL` are saved in V2 `STUDENTS` and `FOR BLOGGER`. Dates on existing pages were NOT touched." + (cursor.tot.skipped ? "\n\nSkipped " + cursor.tot.skipped + " (`FOR UPDATE` guard in LIVE mode)." : ""),
    links: [{ label: "Open V2 STUDENTS tab", url: v2TabUrl("STUDENTS") }, { label: "Open V2 FOR BLOGGER tab", url: v2TabUrl("FOR BLOGGER") }]
  };
}

// ---------- Drive helpers para sa QR PNGs at `.xlsx` files ----------

function driveMakePublicSafe(fileId) {
  var resp = UrlFetchApp.fetch(CFG.DRIVE_API + "/files/" + encodeURIComponent(fileId) + "/permissions?supportsAllDrives=true&sendNotificationEmail=false", {
    method: "post", headers: { "Authorization": "Bearer " + ScriptApp.getOAuthToken() },
    contentType: "application/json", payload: JSON.stringify({ type: "anyone", role: "reader" }), muteHttpExceptions: true
  });
  return resp.getResponseCode() < 300 || /already exists/i.test(resp.getContentText() || "");
}

// Private share sa `management@actinst.com` lang (para ma-download ng CC backend nang hindi ginagawang public ang certificates):
function driveShareReaderWithCC(fileId) {
  try {
    UrlFetchApp.fetch(CFG.DRIVE_API + "/files/" + encodeURIComponent(fileId) + "/permissions?supportsAllDrives=true&sendNotificationEmail=false", {
      method: "post", headers: { "Authorization": "Bearer " + ScriptApp.getOAuthToken() },
      contentType: "application/json", payload: JSON.stringify({ type: "user", role: "reader", emailAddress: CFG.CC_ACCOUNT }), muteHttpExceptions: true
    });
  } catch (e) {}
}

// Multipart upload ng PNG o `.xlsx` (`POST` bagong file sa `folderId` o `PATCH` content ng mismong `fileId`):
function driveUploadBytes(fileId, folderId, fileName, mimeType, bytesArr, description) {
  var bStr = "bv2b" + String(Utilities.getUuid()).replace(/-/g, "");
  var meta = fileId ? { name: fileName, description: String(description || "") } : { name: fileName, mimeType: mimeType, parents: [folderId], description: String(description || "") };
  var headS = "--" + bStr + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + JSON.stringify(meta) +
    "\r\n--" + bStr + "\r\nContent-Type: " + mimeType + "\r\n\r\n";
  var tailS = "\r\n--" + bStr + "--";
  var b1 = Utilities.newBlob(headS, "text/plain").getBytes(), bImg = bytesArr, b2 = Utilities.newBlob(tailS, "text/plain").getBytes();
  var payload = [];
  function pushB(arr) { for (var i = 0; i < arr.length; i++) { var bv = Number(arr[i]) & 255; payload.push(bv > 127 ? bv - 256 : bv); } } // Signed Byte[] (-128..127) para sa GAS UrlFetchApp multipart!
  pushB(b1); pushB(bImg); pushB(b2);

  var url = (fileId ? (CFG.DRIVE_UPLOAD + "/files/" + encodeURIComponent(fileId)) : (CFG.DRIVE_UPLOAD + "/files")) +
    "?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink,description";
  var resp = UrlFetchApp.fetch(url, {
    method: fileId ? "patch" : "post",
    headers: { "Authorization": "Bearer " + ScriptApp.getOAuthToken() },
    contentType: "multipart/related; boundary=" + bStr,
    payload: payload,
    muteHttpExceptions: true
  });
  var code = resp.getResponseCode(), d = null;
  try { d = JSON.parse(resp.getContentText() || "{}"); } catch (e) {}
  if (code < 200 || code >= 300 || !d || !d.id) {
    throw new Error("Drive upload failed (HTTP " + code + ") for `" + fileName + "`: " + (d && d.error && d.error.message ? d.error.message : resp.getContentText().slice(0, 200)));
  }
  return { id: String(d.id), name: text(d.name) || fileName, url: text(d.webViewLink) || ("https://drive.google.com/file/d/" + d.id + "/view"), description: text(d.description) };
}

// ---------- PURE JS QR PNG RENDERER (CC round-dot style — embedded `js/qrcode.js` + Space Grotesk outlines) ----------

var QR_FONT_DATA = BV2_QRFONT;
var QRC_CWIDTH = 420 / 600, QRC_CTOP = 56 / 600, QRC_DOT = 0.38;
var QRC_FO = 0.9, QRC_FH = 0.7, QRC_FI = 0.45, QRC_ALR = 1.0, QRC_ALC = 0.25;
var QRC_CAP_S = 26.5 / 600, QRC_CAP_B = 553 / 600, QRC_CAP_M = 20 / 600, QRC_SS = 4;
var QRC_GLYPHS = {};

function qGlyph(ch) {
  if (QRC_GLYPHS[ch]) return QRC_GLYPHS[ch];
  var found = QR_FONT_DATA.glyphs[ch] ? ch : (QR_FONT_DATA.glyphs[ch.toUpperCase()] ? ch.toUpperCase() : "?");
  var ent = QR_FONT_DATA.glyphs[found] || [500, ""], adv = ent[0], data = String(ent[1] || "");
  var cs = [], cur = null, x = 0, y = 0, toks = data.match(/[MLQCZ]|-?\d+(?:\.\d+)?/g) || [];
  for (var i = 0; i < toks.length;) {
    var t = toks[i++];
    if (t === "M" || t === "L") {
      x = Number(toks[i++]); y = Number(toks[i++]);
      if (t === "M") { if (cur && cur.length > 2) cs.push(cur); cur = [[x, y]]; } else if (cur) cur.push([x, y]);
    } else if (t === "Q" || t === "C") {
      var stp = t === "Q" ? 6 : 8, pts = [];
      for (var k = 0; k < (t === "Q" ? 2 : 3); k++) pts.push([Number(toks[i++]), Number(toks[i++])]);
      if (!cur) cur = [[x, y]];
      for (var s = 1; s <= stp; s++) {
        var u = 1 - (s / stp), tt = s / stp;
        if (t === "Q") cur.push([u * u * x + 2 * u * tt * pts[0][0] + tt * tt * pts[1][0], u * u * y + 2 * u * tt * pts[0][1] + tt * tt * pts[1][1]]);
        else cur.push([
          u * u * u * x + 3 * u * u * tt * pts[0][0] + 3 * u * tt * tt * pts[1][0] + tt * tt * tt * pts[2][0],
          u * u * u * y + 3 * u * u * tt * pts[0][1] + 3 * u * tt * tt * pts[1][1] + tt * tt * tt * pts[2][1]
        ]);
      }
      x = pts[pts.length - 1][0]; y = pts[pts.length - 1][1];
    } else if (t === "Z") { if (cur && cur.length > 2) cs.push(cur); cur = null; }
  }
  if (cur && cur.length > 2) cs.push(cur);
  var g = { char: found, advance: adv, contours: cs };
  QRC_GLYPHS[ch] = g;
  return g;
}
function qLayoutText(str, size) {
  var scale = size / QR_FONT_DATA.unitsPerEm, gs = [], x = 0, prev = "", s = String(str || "");
  for (var i = 0; i < s.length; i++) {
    var g = qGlyph(s.charAt(i));
    if (prev) x += (QR_FONT_DATA.kerning[prev + g.char] || 0) * scale;
    gs.push({ g: g, x: x }); x += g.advance * scale; prev = g.char;
  }
  return { glyphs: gs, width: x };
}
function qDisc(ink, w, h, cx, cy, r) {
  var x0 = Math.max(0, Math.floor(cx - r - 1)), x1 = Math.min(w - 1, Math.ceil(cx + r + 1));
  var y0 = Math.max(0, Math.floor(cy - r - 1)), y1 = Math.min(h - 1, Math.ceil(cy + r + 1));
  for (var y = y0; y <= y1; y++) for (var x = x0; x <= x1; x++) {
    var dx = x + 0.5 - cx, dy = y + 0.5 - cy, a = Math.min(1, r - Math.sqrt(dx * dx + dy * dy) + 0.5);
    if (a > 0) { var i = y * w + x; ink[i] = ink[i] + a * (1 - ink[i]); }
  }
}
function qRect(ink, w, h, l, t, rw, rh, r, dark) {
  var cx = l + rw / 2, cy = t + rh / 2, hx = rw / 2, hy = rh / 2, rr = Math.max(0, Math.min(r, hx, hy));
  var x0 = Math.max(0, Math.floor(l - 1)), x1 = Math.min(w - 1, Math.ceil(l + rw + 1)), y0 = Math.max(0, Math.floor(t - 1)), y1 = Math.min(h - 1, Math.ceil(t + rh + 1));
  for (var y = y0; y <= y1; y++) for (var x = x0; x <= x1; x++) {
    var qx = Math.abs(x + 0.5 - cx) - (hx - rr), qy = Math.abs(y + 0.5 - cy) - (hy - rr);
    var ax = Math.max(qx, 0), ay = Math.max(qy, 0);
    var d = Math.sqrt(ax * ax + ay * ay) + Math.min(Math.max(qx, qy), 0) - rr, a = Math.min(1, Math.max(0, 0.5 - d));
    if (a <= 0) continue;
    var i = y * w + x; ink[i] = dark ? ink[i] + a * (1 - ink[i]) : ink[i] * (1 - a);
  }
}
function qContours(ink, w, h, contours) {
  var edges = [], top = Infinity, bot = -Infinity;
  for (var c = 0; c < contours.length; c++) {
    var ct = contours[c];
    for (var i = 0; i < ct.length; i++) {
      var a = ct[i], b = ct[(i + 1) % ct.length]; if (a[1] === b[1]) continue;
      edges.push([a[0], a[1], b[0], b[1]]); if (a[1] < top) top = a[1]; if (a[1] > bot) bot = a[1];
    }
  }
  if (!edges.length) return;
  var y0 = Math.max(0, Math.floor(top)), y1 = Math.min(h - 1, Math.ceil(bot)), cr = [];
  for (var py = y0; py <= y1; py++) {
    var row = new Float32Array(w), touched = false;
    for (var s = 0; s < QRC_SS; s++) {
      var sy = py + (s + 0.5) / QRC_SS; cr.length = 0;
      for (var e = 0; e < edges.length; e++) {
        var ed = edges[e];
        if ((sy >= ed[1] && sy < ed[3]) || (sy >= ed[3] && sy < ed[1])) cr.push([ed[0] + (sy - ed[1]) / (ed[3] - ed[1]) * (ed[2] - ed[0]), ed[3] > ed[1] ? 1 : -1]);
      }
      if (cr.length < 2) continue;
      cr.sort(function (p, q) { return p[0] - q[0]; });
      var win = 0;
      for (var j = 0; j < cr.length - 1; j++) {
        win += cr[j][1]; if (win === 0) continue;
        var first = Math.max(0, Math.floor(cr[j][0])), last = Math.min(w - 1, Math.ceil(cr[j + 1][0]) - 1);
        for (var px = first; px <= last; px++) { var lf = Math.max(cr[j][0], px), rt = Math.min(cr[j + 1][0], px + 1); if (rt > lf) { row[px] += (rt - lf) / QRC_SS; touched = true; } }
      }
    }
    if (!touched) continue;
    for (var x = 0; x < w; x++) if (row[x] > 0) { var ix = py * w + x, al = Math.min(1, row[x]); ink[ix] = ink[ix] + al * (1 - ink[ix]); }
  }
}
function qCaption(ink, w, h, textStr, size, baseline) {
  var fs = size, lay = qLayoutText(textStr, fs), room = w - 2 * Math.round(QRC_CAP_M * w);
  if (lay.width > room) { fs = Math.max(6, fs * room / lay.width); lay = qLayoutText(textStr, fs); }
  var scale = fs / QR_FONT_DATA.unitsPerEm, start = (w - lay.width) / 2;
  for (var i = 0; i < lay.glyphs.length; i++) {
    var it = lay.glyphs[i];
    if (!it.g.contours.length) continue;
    var cs = it.g.contours.map(function (c) { return c.map(function (pt) { return [start + it.x + pt[0] * scale, baseline - pt[1] * scale]; }); });
    qContours(ink, w, h, cs);
  }
}
function qAlignCentres(mc) {
  var v = (mc - 17) / 4; if (v < 2) return [];
  var count = Math.floor(v / 7) + 2, step = v === 32 ? 26 : Math.ceil((mc - 13) / (count - 1) / 2) * 2, ps = [6];
  for (var i = 0; i < count - 1; i++) ps.push(mc - 7 - i * step);
  ps.reverse(); var last = mc - 7, out = [];
  for (var a = 0; a < ps.length; a++) for (var b = 0; b < ps.length; b++) {
    var r = ps[a], c = ps[b];
    if ((r === 6 && c === 6) || (r === 6 && c === last) || (r === last && c === 6)) continue;
    out.push([r, c]);
  }
  return out;
}
function u32Arr(v) { v = Number(v) >>> 0; return [Math.floor(v / 16777216) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]; }
var CRC_T = (function () {
  var t = new Uint32Array(256);
  for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; }
  return t;
})();
function crc32Of(arr) { var c = 0xFFFFFFFF >>> 0; for (var i = 0; i < arr.length; i++) c = (CRC_T[(c ^ arr[i]) & 255] ^ (c >>> 8)) >>> 0; return (c ^ 0xFFFFFFFF) >>> 0; }
function concatBytes(lists) {
  var tot = 0, i, j;
  for (i = 0; i < lists.length; i++) tot += lists[i].length;
  var out = new Uint8Array(tot), pos = 0;
  for (i = 0; i < lists.length; i++) for (j = 0; j < lists[i].length; j++) out[pos++] = lists[i][j];
  return out;
}
function pngChunkOf(typeS, dataArr) {
  var t = [typeS.charCodeAt(0), typeS.charCodeAt(1), typeS.charCodeAt(2), typeS.charCodeAt(3)];
  var body = concatBytes([t, dataArr]);
  return concatBytes([new Uint8Array(u32Arr(dataArr.length)), body, new Uint8Array(u32Arr(crc32Of(body)))]);
}
// Pure-JS stored-block ZLIB (header `[0x78, 0x01]` + ≤65535-byte blocks + Adler-32 BE) — walang Node `zlib` kailangan!
function zlibStoreArr(raw) {
  var n = raw.length, nb = Math.max(1, Math.ceil(n / 65535)), out = new Uint8Array(2 + n + nb * 5 + 4), op = 2, pos = 0;
  out[0] = 0x78; out[1] = 0x01;
  for (var b = 0; b < nb; b++) {
    var bl = Math.min(65535, n - pos), last = (pos + bl >= n) ? 1 : 0, nl = 65535 - bl;
    out[op++] = last; out[op++] = bl & 255; out[op++] = (bl >>> 8) & 255; out[op++] = nl & 255; out[op++] = (nl >>> 8) & 255;
    for (var j = 0; j < bl; j++) out[op++] = raw[pos + j];
    pos += bl;
  }
  var s1 = 1, s2 = 0;
  for (var k = 0; k < n; k++) { s1 += raw[k]; s2 += s1; if (k % 5552 === 5551) { s1 %= 65521; s2 %= 65521; } }
  s1 %= 65521; s2 %= 65521;
  var ab = u32Arr(s2 * 65536 + s1);
  out[op++] = ab[0]; out[op++] = ab[1]; out[op++] = ab[2]; out[op++] = ab[3];
  return out.subarray(0, op);
}
function renderQrBlob(targetUrl, size, captionStr, fileName) {
  var url = String(targetUrl || "").trim();
  if (!url) throw new Error("No target URL for QR.");
  var mat = BV2_QRLIB.encode(url, { ecLevel: "M" }), mc = mat.moduleCount, mods = mat.modules;
  var cap = String(captionStr || "").replace(/\s+/g, " ").trim();
  var w = Math.min(2000, Math.max(200, Math.round(Number(size) || 600))), codePx = Math.round(w * QRC_CWIDTH), left = Math.round((w - codePx) / 2);
  var top = cap ? Math.round(w * QRC_CTOP) : Math.round((w - codePx) / 2), sc = codePx / mc, ink = new Float32Array(w * w), acs = qAlignCentres(mc);
  function inF(r, c) { return (r < 7 && c < 7) || (r < 7 && c >= mc - 7) || (r >= mc - 7 && c < 7); }
  function inA(r, c) { for (var i = 0; i < acs.length; i++) if (Math.abs(r - acs[i][0]) <= 2 && Math.abs(c - acs[i][1]) <= 2) return true; return false; }
  for (var r = 0; r < mc; r++) for (var c = 0; c < mc; c++) if (mods[r][c] && !inF(r, c) && !inA(r, c)) qDisc(ink, w, w, left + (c + 0.5) * sc, top + (r + 0.5) * sc, QRC_DOT * sc);
  var crn = [[0, 0], [0, mc - 7], [mc - 7, 0]];
  for (var k = 0; k < 3; k++) {
    var x = left + crn[k][1] * sc, y = top + crn[k][0] * sc;
    qRect(ink, w, w, x, y, 7 * sc, 7 * sc, QRC_FO * sc, true);
    qRect(ink, w, w, x + sc, y + sc, 5 * sc, 5 * sc, QRC_FH * sc, false);
    qRect(ink, w, w, x + 2 * sc, y + 2 * sc, 3 * sc, 3 * sc, QRC_FI * sc, true);
  }
  for (var a = 0; a < acs.length; a++) {
    var ax = left + (acs[a][1] - 2) * sc, ay = top + (acs[a][0] - 2) * sc;
    qRect(ink, w, w, ax, ay, 5 * sc, 5 * sc, QRC_ALR * sc, true);
    qRect(ink, w, w, ax + sc, ay + sc, 3 * sc, 3 * sc, QRC_ALR * sc, false);
    qRect(ink, w, w, ax + 2 * sc, ay + 2 * sc, sc, sc, QRC_ALC * sc, true);
  }
  if (cap) qCaption(ink, w, w, cap, w * QRC_CAP_S, Math.round(w * QRC_CAP_B));

  // Greyscale PNG bytes (`IHDR` colorType 0, 8-bit):
  var stride = w + 1, raw = new Uint8Array(stride * w); raw.fill(255);
  for (var yy = 0; yy < w; yy++) { raw[yy * stride] = 0; for (var xx = 0; xx < w; xx++) raw[yy * stride + 1 + xx] = Math.round(255 * (1 - Math.min(1, ink[yy * w + xx]))); }
  var hdr = new Uint8Array(13), wb = u32Arr(w), hb = u32Arr(w);
  hdr.set(wb, 0); hdr.set(hb, 4); hdr[8] = 8; hdr[9] = 0;
  var png = concatBytes([
    [137, 80, 78, 71, 13, 10, 26, 10], pngChunkOf("IHDR", hdr),
    pngChunkOf("IDAT", zlibStoreArr(raw)), pngChunkOf("IEND", new Uint8Array(0))
  ]);
  var plain = []; for (var b = 0; b < png.length; b++) plain.push(png[b]);
  return { blobBytes: plain, mimeType: "image/png", caption: cap, width: w };
}

// ---------- PHASE 3 ACTIONS (LAHAT ng may verified page — at ISAVE SA FOLDER LAHAT!) ----------

function qrCfg(m) {
  var sz = Math.min(2000, Math.max(200, Math.round(sNum(m || settingsMap(), "QR_SIZE", 600))));
  var rootId = text(sVal(m || settingsMap(), "QR_FOLDER_ID", CFG.QR_FOLDER_DEFAULT)) || CFG.QR_FOLDER_DEFAULT;
  return {
    rootId: rootId, rootUrl: "https://drive.google.com/drive/folders/" + rootId, size: sz,
    subByBatch: up(sVal(m || settingsMap(), "QR_SUBFOLDER_BY_BATCH", "YES")) !== "NO",
    keepSaved: !sOn(m || settingsMap(), "QR_REPLACE_EXISTING", false)
  };
}
function qrSurnamePart(st) {
  var raw = text(st.lastName) || text(st.fullName).split(/\s+/).pop() || "STUDENT";
  return raw.toUpperCase().replace(/[^\p{L}\p{N}]/gu, "") || "STUDENT";
}
function qrInitialPart(st) {
  var s = (text(st.firstName) || text(st.fullName)).toUpperCase().replace(/[^\p{L}]/gu, "");
  return s ? s.charAt(0) : "";
}
function findOrCreateBatchSubfolder(q, st, subCache, makeNew) {
  if (!q.subByBatch) return { id: q.rootId, name: "QR UPLOADING (root — no subfolder because `QR_SUBFOLDER_BY_BATCH = NO`)", url: q.rootUrl };
  var wantName = qrFolderName(st.program, st.batch);
  if (subCache[wantName]) return subCache[wantName];
  var rootItems = subCache.__rootItems;
  if (!rootItems) { rootItems = driveListFiles(q.rootId, true); subCache.__rootItems = rootItems; }
  for (var i = 0; i < rootItems.length; i++) {
    var it = rootItems[i];
    if (it.isFolder && up(it.name) === up(wantName)) {
      subCache[wantName] = { id: it.id, name: it.name, url: "https://drive.google.com/drive/folders/" + it.id };
      return subCache[wantName];
    }
  }
  if (!makeNew) {
    return { id: "", virtual: true, name: wantName + " (NEW — will be created in QR UPLOADING when you Apply)", url: q.rootUrl };
  }
  var fObj = driveMakeSubFolder(q.rootId, wantName);
  rootItems.push({ id: fObj.id, name: fObj.name, isFolder: true });
  subCache[wantName] = fObj;
  return fObj;
}

// Menu item 13 `previewQr` — READ-ONLY sa V2 `STUDENTS` (walang pagbabago sa Drive o Blogger sa Preview!):
function actionPreviewQr(p) {
  var m = settingsMap(), q = qrCfg(m), stAll = readStudents().list, isAll = !p.group || up(p.group) === "ALL";
  var pool = stAll.filter(function (st) { return cleanIdDigits(st.pageId) && !isTrashedStatus(st.pageStatus) && (isAll || normBatch(st.batch) === normBatch(p.group) || sameBatch(st.batch, p.group)); });
  var noPageCount = stAll.filter(function (st) { return !cleanIdDigits(st.pageId); }).length;
  var hasSaved = 0, toMake = 0, rowsP = [];
  var byFolder = {};
  pool.forEach(function (st, idx) {
    var fName = q.subByBatch ? qrFolderName(st.program, st.batch) : "(root of QR UPLOADING)";
    if (!byFolder[fName]) byFolder[fName] = { total: 0, likelyMake: 0, likelyKeep: 0 };
    byFolder[fName].total++;
    var likelyKeep = !!(text(st.qrFileId) && text(st.qrStatus) === "SAVED" && text(st.qrLink));
    if (likelyKeep) { hasSaved++; byFolder[fName].likelyKeep++; }
    else { toMake++; byFolder[fName].likelyMake++; }
    if (idx < 80) rowsP.push([st.fullName, st.program, st.batch, st.pageStatus || "", likelyKeep ? "Likely KEEP (URL verified via getPage during Apply)" : "MAKE / verify in folder", st.qrLink || "(none)", st.liveUrl || "(page.url from getPage during Apply)"]);
  });
  var folderRows = Object.keys(byFolder).sort().map(function (fk) { return [fk, byFolder[fk].total, byFolder[fk].likelyMake, byFolder[fk].likelyKeep]; });
  return {
    ok: true, mode: "preview", title: "Preview QR to Create — ALL students with a page (not just passers!)",
    summary: { studentsWithPageIdInPool: pool.length, likelyToMakeOrVerify: toMake, alreadyHaveSavedQRRow: hasSaved, withoutPageIdSkipped: noPageCount, targetSizePx: q.size, savedToFolderId: q.rootId },
    message: "Rule followed: **every student with a verified Blogger page** gets a QR — **not only passers** (`RESULT` is not required here!). And **every generated QR PNG is saved to your Google Drive folder `QR UPLOADING` (`QR_FOLDER_ID`)** — link is below!\n\n• During Apply, **each page is fetched from Blogger via `getPage`** so the QR encodes Blogger's own `page.url`!\n• If a student already has a saved QR (`QR STATUS` = `SAVED`) and **`QR PAGE URL` matches** the page's current URL → **KEEP** (left untouched). If the page URL changed, their QR file is updated.\n• File names: **`SURNAME.png`** or **`SURNAME_F.png`** (surname + first-name initial, e.g. `ABOBO_M.png`) or `SURNAME_2.png` — **one student's QR NEVER overwrites another student's QR file!**\n• `QR_SUBFOLDER_BY_BATCH` in SETTINGS is currently **`" + (q.subByBatch ? "YES" : "NO") + "`** (" + (q.subByBatch ? "organized in per-batch subfolders inside `QR UPLOADING` — like your other batch folders there" : "all saved directly in the root of `QR_FOLDER_ID`") + ").",
    columns: ["Student", "Program", "Batch", "Page status", "Initial plan (verified getPage on Apply)", "Current QR link", "Current live URL"], rows: rowsP,
    extraColumns: ["QR destination folder (inside QR UPLOADING)", "Students", "Likely make", "Likely keep"], extraRows: folderRows,
    links: [{ label: "Open Drive folder where ALL QRs are saved (`QR UPLOADING`)", url: q.rootUrl }, { label: "Open V2 STUDENTS tab (QR links column)", url: v2TabUrl("STUDENTS") }]
  };
}

// Action 14 `createQr` — sa batch subfolder o diretso sa root ng `QR_FOLDER_ID` (`QR UPLOADING`), auto-continue `cursor`!
function actionCreateQr(p) {
  var m = settingsMap(), q = qrCfg(m);
  if (isPaused()) return { ok: true, done: false, paused: true, nextCursor: p.cursor || { lastRow: 0, made: 0, kept: 0, fail: 0, errs: [] }, summary: {}, message: "`PAUSED = YES` — QR queue paused. Click Resume Queue when ready!" };
  var cursor = p.cursor && typeof p.cursor === "object" ? JSON.parse(JSON.stringify(p.cursor)) : { lastRow: 0, made: 0, kept: 0, fail: 0, errs: [] };
  var t0 = Date.now(), budgetMs = CFG.WORK_BUDGET_MS;
  var stAll = readStudents().list, isAll = !p.group || up(p.group) === "ALL";
  var pool = stAll.filter(function (st) { return cleanIdDigits(st.pageId) && !isTrashedStatus(st.pageStatus) && (isAll || normBatch(st.batch) === normBatch(p.group) || sameBatch(st.batch, p.group)); }).sort(function (a, b) { return a.row - b.row; });

  // Track kung sinong files ang hawak ng ibang estudyante sa `STUDENTS` (`claimed`) para hindi magamit ang file ng iba:
  var claimed = {};
  stAll.forEach(function (s) { if (text(s.qrFileId)) claimed[text(s.qrFileId)] = studentKey(s); });

  var subCache = {}, folderFilesCache = {}, changedList = [], itemsDoneThis = 0, myKey = "";

  function filesInFolder(fid) {
    if (!folderFilesCache[fid]) folderFilesCache[fid] = driveListFiles(fid, false);
    return folderFilesCache[fid];
  }

  for (var i = 0; i < pool.length; i++) {
    var st = pool[i];
    if (st.row <= Number(cursor.lastRow || 0)) continue;
    if (itemsDoneThis >= 10 || (itemsDoneThis > 0 && Date.now() - t0 > budgetMs)) break;
    itemsDoneThis++;

    myKey = studentKey(st);
    var pid = cleanIdDigits(st.pageId), g = bGetPage(pid, m); // `getPage` sa Blogger bago mag-save (`getPage` verified!)!
    if (!g.ok || !g.data || !text(g.data.url)) {
      cursor.fail++;
      if (cursor.errs.length < 8) cursor.errs.push(st.fullName + ": could not verify `getPage` (HTTP " + g.status + ")");
      cursor.lastRow = st.row; continue;
    }
    var pg = g.data, url = text(pg.url), pStatus = up(pg.status || "LIVE");
    st.liveUrl = url; st.pageStatus = pStatus === "LIVE" ? "Published" : "Draft";

    // Keep saved QR kung pareho pa rin ang `QR PAGE URL` (`QR_REPLACE_EXISTING` OFF default):
    if (q.keepSaved && text(st.qrFileId) && text(st.qrStatus) === "SAVED" && text(st.qrPageUrl) === url) {
      st.updatedAt = nowStamp(); writeStudentRow(st); cursor.kept++;
      cursor.lastRow = st.row; continue;
    }

    try {
      var destF = findOrCreateBatchSubfolder(q, st, subCache, true), fList = filesInFolder(destF.id);
      // Kapag ang `st.qrFileId` ay nasa folder na ito, i-update sa mismong file ID niya (keep QR link!):
      var updateFileId = (text(st.qrFileId) && fList.some(function (f) { return f.id === text(st.qrFileId); })) ? text(st.qrFileId) : "";

      // Kumuha ng pangalan na hindi mag-o-overwrite ng file ng IBA-IBANG tao:
      var sur = qrSurnamePart(st), ini = qrInitialPart(st), chosenName = "";
      var candNames = [sur + ".png"];
      if (ini) candNames.push(sur + "_" + ini + ".png");
      for (var n = 2; n < 100; n++) candNames.push(sur + "_" + n + ".png");

      if (updateFileId) {
        for (var u2 = 0; u2 < fList.length; u2++) if (fList[u2].id === updateFileId) { chosenName = fList[u2].name || (sur + ".png"); break; }
      } else {
        for (var c = 0; c < candNames.length; c++) {
          var nmTry = candNames[c], existingF = null;
          for (var x = 0; x < fList.length; x++) if (up(fList[x].name) === up(nmTry)) { existingF = fList[x]; break; }
          if (!existingF) { chosenName = nmTry; break; } // BAGONG PANGALAN NA WALA PA SA FOLDER!
          // O kung ang existing file na iyon ay may `description` na mismong URL ng page na ito (kanya iyon!):
          if (text(existingF.description) === url && (!claimed[existingF.id] || claimed[existingF.id] === myKey)) {
            chosenName = nmTry; updateFileId = existingF.id; break;
          }
          // Kapag occupied ng ibang may-ari ang `SURNAME.png` → hahanap ng `SURNAME_I.png` sa loop — hindi overwrite!
        }
        if (!chosenName) chosenName = sur + "_" + String(new Date().getTime()).slice(-6) + ".png";
      }

      var capTxt = titleNameOfSt(st) || (text(st.fullName) + ", " + programCodeOf(st.program));
      var qrOut = renderQrBlob(url, q.size, capTxt, chosenName); // pure GS QR PNG (round dots, rounded finders, name caption!)
      var uRes = driveUploadBytes(updateFileId || "", updateFileId ? "" : destF.id, chosenName, "image/png", qrOut.blobBytes, url); // `description` = URL ng page!
      try { driveMakePublicSafe(uRes.id); } catch (eSh) {} // para magamit sa ID layout bilang image kung kinakailangan

      st.qrLink = uRes.url; st.qrFileId = String(uRes.id); st.qrStatus = "SAVED"; st.qrPageUrl = url; st.liveUrl = url; st.updatedAt = nowStamp();
      writeStudentRow(st); // V2 `STUDENTS` lang!
      claimed[st.qrFileId] = myKey;
      // Idagdag sa local list ng folder para malaman ng susunod na estudyante na gamit na ang pangalan na ito:
      fList.push({ id: uRes.id, name: chosenName, description: url, isFolder: false });
      if (changedList.indexOf(st) < 0) changedList.push(st);
      cursor.made++;
    } catch (eOne) {
      cursor.fail++;
      if (cursor.errs.length < 8) cursor.errs.push(st.fullName + ": QR save error — " + String(eOne.message || eOne).slice(0, 180));
    }
    cursor.lastRow = st.row;
  }

  if (changedList.length) { /* naka-save na per row sa `writeStudentRow` — SpreadsheetApp.flush lang */ }
  SpreadsheetApp.flush(); flushLogs();

  var remainingCount = pool.filter(function (st) { return st.row > Number(cursor.lastRow || 0); }).length;
  if (remainingCount > 0) {
    return {
      ok: true, mode: "progress", done: false, nextCursor: cursor,
      summary: { madeSoFar: cursor.made, keptSoFar: cursor.kept, errorsSoFar: cursor.fail, remaining: remainingCount, totalPool: pool.length },
      message: "QR creation running — saving in Drive folder (`" + q.rootUrl + "`)..."
    };
  }
  // Tapos na ang lahat — ulitin basahin ang exact totals mula sa `STUDENTS`:
  var stF = readStudents().list, poolF = stF.filter(function (st) { return cleanIdDigits(st.pageId) && !isTrashedStatus(st.pageStatus) && (isAll || normBatch(st.batch) === normBatch(p.group) || sameBatch(st.batch, p.group)); });
  var savedTotal = poolF.filter(function (s) { return s.qrStatus === "SAVED" && s.qrLink; }).length;
  logRow(p.by || "qr", "CREATE QR FOR ALL WITH PAGE", "Pool (all with page — not just passers): " + poolF.length + ". New/rebuilt this chain: " + cursor.made + " (saved in Drive folder `QR UPLOADING`). Kept: " + cursor.kept + ". Failed: " + cursor.fail + ".");
  flushLogs();
  return {
    ok: true, done: true, mode: "done", title: "Create QR for All Students with Page — DONE (saved in QR UPLOADING folder!)",
    summary: { studentsWithPageInPool: poolF.length, withSavedQRAfterRun: savedTotal, createdOrRebuiltThisRun: cursor.made, keptExistingUnchanged: cursor.kept, errors: cursor.fail, qrFolderUsed: q.rootId },
    message: "All generated QRs were **saved in your Google Drive folder** (`QR_FOLDER_ID` link below — you can see the `SURNAME.png` and `SURNAME_F.png` files!). They are also recorded on V2 `STUDENTS` in `QR LINK` (col U), `QR FILE ID` (col V `@`), `QR STATUS` (`SAVED` in col W), and `QR PAGE URL` (col X — target URL inside the QR code). This works for **everyone with a page (passers and non-passers alike)**!" + (cursor.errs.length ? "\n\nSample notes/errors:\n• " + cursor.errs.join("\n• ") : ""),
    columns: ["Student (with page)", "QR link", "QR file ID", "QR status", "QR page URL encoded"], rows: poolF.filter(function (s) { return text(s.qrLink); }).slice(0, 60).map(function (s) { return [s.fullName, s.qrLink, s.qrFileId, s.qrStatus, s.qrPageUrl]; }),
    links: [
      { label: "📂 Open the Drive Folder of ALL QRs (`QR UPLOADING`)", url: q.rootUrl },
      { label: "Open V2 STUDENTS tab (with QR links)", url: v2TabUrl("STUDENTS") }
    ]
  };
}


// ===================== FILE: 08_results.js =====================
// ======================================================================
// 08. PHASE 4 — RESULTS IMPORT (`Import Results (Paste Link)` & `Import Results from RESULTS Tab`)
//     - Google Sheet link → `SpreadsheetApp.openById` READ-ONLY (`getDisplayValues()`).
//       Binabasa ang `PASSED` at `FAILED` tabs (at `RESULT`/`RESULTS` kung walang pair) —
//       **HINDI KAILANMAN ang `RANK`/`RANKING` tabs o ang first tab na `QUIZ`!**
//       Hinuhugot ng bawat tab ang columns **SA PAMAMAGITAN NG HEADER NAME**, saka pinagsasama —
//       kaya `GRADE` at `CERT. NO.` at `REMARKS` ay hindi nalilipat ng posisyon!
//     - `.xlsx` sa Drive → `DriveApp.getFileById` (read-only) + `Utilities.unzip` + `XmlService` (localName).
//     - `.csv` sa Drive → UTF-8 string + CSV parser na kayang `,`, `;` at tab delimiters at quoted newlines.
//     - Tinatanggap ang `CERT NO.` at `CERT. NO.`, `GRADE` o `SCORE`, at scales tulad ng `Grade/25.00` (`24/25` = `96%`).
//     - `RESULT` (`PASSED`/`FAILED`) muna; kapag blangko o unreadable (`FOR CONSIDERATION`), `GRADE` vs `PASSING_GRADE` (75).
//     - Default mode = `passers`: ang wala sa file ay **HINDI ginagawang `FAILED`** (`Faye Corpuz` protected!).
//     - Registration name stays truth — hindi pinapalitan ang name ng estudyante; kung magkaiba ang file name,
//       itatala sa `STUDENTS` `NAME DIFFERENCE` (col AC).
// ======================================================================

var R_FIELDS = [
  { key: "sourceEmail", match: ["EMAIL", "EMAILADDRESS", "SOURCEEMAIL", "STUDENTEMAIL"] },
  { key: "firstName", match: ["FIRSTNAME", "FIRST", "GIVENNAME"] },
  { key: "middleName", match: ["MIDDLENAME", "MIDDLE", "MIDDLEINITIAL"] },
  { key: "lastName", match: ["LASTNAME", "LAST", "SURNAME", "FAMILYNAME"] },
  { key: "fullName", match: ["FULLNAME", "NAME", "COMPLETENAME", "STUDENTNAME"] },
  { key: "grade", match: ["GRADE", "FINALGRADE", "SCORE", "PERCENTAGE", "RATING", "OVERALLGRADE", "AVERAGE", "TOTALSCORE", "RAWSCORE"] },
  { key: "result", match: ["RESULT", "STATUS", "PASSED", "PASSFAIL", "OUTCOME", "REMARKS", "REMARK", "VERDICT", "ASSESSMENT"] },
  { key: "examDate", match: ["EXAMDATE", "DATEOFEXAM", "EXAMINATIONDATE", "DATE"] },
  { key: "program", match: ["PROGRAM", "PROGRAMS", "CERTIFICATIONPROGRAM", "CERTIFICATIONPROGRAMS"] },
  { key: "batch", match: ["BATCH", "BATCHNO", "BATCHNUMBER"] },
  { key: "certNumber", match: ["CERTNO", "CERTNUMBER", "MEMBERSHIPNO", "MEMBERSHIPNUMBER", "MEMBERNO"] }, // `hkey` ng `CERT NO.` at `CERT. NO.` = `CERTNO` pareho!
  { key: "posterUrl", match: ["POSTERLINK", "POSTER", "POSTERURL", "PUBMAT", "POSTERPICTURE"] }
];
var R_MAP = (function () { var m = {}; R_FIELDS.forEach(function (f) { f.match.forEach(function (a) { m[hkey(a)] = f.key; }); }); return m; })();
var SUMMARY_RE = /^(OVERALL|TOTAL|AVERAGE|MEAN|SUMMARY|GRANDTOTAL|GRANDAVERAGE|OVERALLAVERAGE|CLASSAVERAGE)/;
var R_PAIR = { PASSED: 1, FAILED: 1, PASSERS: 1, PASSER: 1, PASSEDLIST: 1, FAIL: 1, FAILURES: 1, FAILEDLIST: 1 };
var R_NAMES_ORDER = ["PASSED", "PASSERS", "RESULT", "RESULTS", "FINALRESULT", "EXAMRESULT", "MASTERLIST", "FAILED", "FAILURES"];
var R_NOT = { RANK: 1, RANKING: 1, RANKS: 1, ORDER: 1, ORDERING: 1, CLASSRANK: 1 };

function parseCsvRows(input) {
  var src = String(input || "").replace(/^\uFEFF/, ""), line = src.split(/\r?\n/)[0] || "";
  function cnt(ch) { var n = 0, q = false; for (var i = 0; i < line.length; i++) { if (line[i] === '"') q = !q; else if (!q && line[i] === ch) n++; } return n; }
  var delim = (cnt(";") > cnt(",") && cnt(";") >= cnt("\t")) ? ";" : (cnt("\t") > cnt(",") ? "\t" : ",");
  var rows = [], row = [], cell = "", q = false;
  for (var i = 0; i < src.length; i++) {
    var ch = src[i];
    if (q) { if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"') { q = true; continue; }
    if (ch === delim) { row.push(cell); cell = ""; continue; }
    if (ch === "\r" || ch === "\n") { if (ch === "\r" && src[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; continue; }
    cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

function resultsHeaderIndex(rows) {
  for (var i = 0; i < Math.min(12, (rows || []).length); i++) {
    var r = rows[i] || [], hits = 0, hasEm = false;
    for (var c = 0; c < r.length; c++) {
      var bare = text(r[c]).replace(/\s*[\/]\s*\d+(?:\.\d+)?\s*$/, "");
      var key = R_MAP[hkey(bare)] || R_MAP[hkey(r[c])];
      if (key) hits++;
      if (key === "sourceEmail") hasEm = true;
    }
    if (hasEm || hits >= 2) return i;
  }
  return -1;
}

// Binabasa ang ISANG tab sa pamamagitan ng kanyang sariling headers, tapos pinaghahalo ang mga results objects:
// (Hindi gaya ng positional copy na naglalagay ng `FAILED` sa halip na grade — laging field-by-header name!)
function parseOneResultTab(rows, tabName) {
  var table = (rows || []).slice(0, 8000), hAt = resultsHeaderIndex(table);
  if (hAt < 0) return [];
  var headers = table[hAt].map(text), idxMap = {}, scale = 0;
  headers.forEach(function (h, ci) {
    var bare = String(h).replace(/\s*[\/]\s*\d+(?:\.\d+)?\s*$/, ""), key = R_MAP[hkey(bare)] || R_MAP[hkey(h)];
    if (key) {
      if (!idxMap[key]) idxMap[key] = [];
      idxMap[key].push(ci);
      if (key === "grade" && !scale) { var sm = /[\/]\s*(\d+(?:\.\d+)?)\s*$/.exec(String(h)); if (sm && Number(sm[1]) > 0) scale = Number(sm[1]); }
    }
  });
  function pick(row, key) {
    var ids = idxMap[key] || [];
    for (var j = 0; j < ids.length; j++) { var v = row[ids[j]]; if (v !== undefined && v !== null && String(v).trim() !== "") return v; }
    return "";
  }
  var out = [];
  for (var r = hAt + 1; r < table.length; r++) {
    var row = table[r] || [];
    var st = {
      line: r + 1, sourceTab: tabName || "",
      sourceEmail: normEmail(pick(row, "sourceEmail")), firstName: text(pick(row, "firstName")),
      middleName: text(pick(row, "middleName")), lastName: text(pick(row, "lastName")),
      fullName: text(pick(row, "fullName")), grade: text(pick(row, "grade")), result: text(pick(row, "result")),
      examDate: text(pick(row, "examDate")), program: text(pick(row, "program")), batch: text(pick(row, "batch")),
      certNumber: text(pick(row, "certNumber")), posterUrl: text(pick(row, "posterUrl")), gradeScale: scale || 0
    };
    if (!st.fullName) st.fullName = [st.firstName, noMiddle(st.middleName) ? "" : st.middleName, st.lastName].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    if ((!st.sourceEmail && !lettersKey(st.fullName)) || SUMMARY_RE.test(lettersKey(st.fullName))) continue;
    out.push(st);
  }
  return out;
}

function parseTabsForResults(tabs) {
  // `tabs` = [{sheetName, rows (kasama header rows)}] — pinipili ang `PASSED`+`FAILED` pair kung meron!
  var pair = (tabs || []).filter(function (t) { return R_PAIR[lettersKey(t.sheetName)]; });
  pair.sort(function (a, b) { return (lettersKey(a.sheetName) === "PASSED" ? 0 : 1) - (lettersKey(b.sheetName) === "PASSED" ? 0 : 1); });
  var picked = [];
  if (pair.length) picked = pair;
  else {
    var nonRank = (tabs || []).filter(function (t) { return !R_NOT[lettersKey(t.sheetName)] && !/^\s*(QUIZ|RANK|RANKING)/i.test(text(t.sheetName)); }), chosen = null;
    for (var i = 0; i < R_NAMES_ORDER.length && !chosen; i++) {
      for (var j = 0; j < nonRank.length; j++) if (lettersKey(nonRank[j].sheetName) === R_NAMES_ORDER[i]) { chosen = nonRank[j]; break; }
    }
    if (!chosen) for (var k = 0; k < nonRank.length; k++) if (resultsHeaderIndex(nonRank[k].rows) >= 0) { chosen = nonRank[k]; break; }
    if (!chosen) chosen = nonRank[0] || tabs[0];
    if (chosen) picked = [chosen];
  }
  var outRows = [], perTab = {};
  picked.forEach(function (t) { var r = parseOneResultTab(t.rows, t.sheetName); perTab[t.sheetName] = r.length; outRows = outRows.concat(r); });
  return { rows: outRows, pickedNames: picked.map(function (t) { return t.sheetName; }), allNames: (tabs || []).map(function (t) { return t.sheetName; }), perTabCounts: perTab };
}

// `.xlsx` reading via `Utilities.unzip` + `XmlService` localName helpers (column letters sa `r` attribute kaya hindi nagkakamali ng column!):
function xlLocal(el) { return el && typeof el.getName === "function" ? String(el.getName()).replace(/^.*:/, "") : ""; }
function xlCollect(el, want, out) {
  out = out || [];
  if (!el || typeof el.getChildren !== "function") return out;
  if (xlLocal(el) === want) out.push(el);
  var ch = el.getChildren();
  for (var i = 0; i < ch.length; i++) xlCollect(ch[i], want, out);
  return out;
}
function xlAttr(el, name) {
  var a = el.getAttributes();
  for (var i = 0; i < a.length; i++) if (String(a[i].getName()).replace(/^.*:/, "") === name) return String(a[i].getValue());
  return "";
}
function xlChildText(el, childName) {
  var ch = el.getChildren();
  for (var i = 0; i < ch.length; i++) if (xlLocal(ch[i]) === childName) return ch[i].getText();
  return "";
}
function xlAllT(el) {
  var ts = xlCollect(el, "t", []), p = [];
  for (var i = 0; i < ts.length; i++) p.push(ts[i].getText());
  return p.join("");
}

function readXlsxTabsGs(zipBlob) {
  var parts = Utilities.unzip(zipBlob), txt = {};
  for (var i = 0; i < parts.length; i++) txt[String(parts[i].getName() || "").replace(/^\/+/, "")] = parts[i].getDataAsString("UTF-8");
  function getPart(want) {
    if (txt[want] !== undefined) return txt[want];
    var ks = Object.keys(txt);
    for (var k = 0; k < ks.length; k++) if (ks[k] === want || ks[k].slice(-(want.length + 1)) === "/" + want) return txt[ks[k]];
    return "";
  }
  var shared = [], ssXml = getPart("xl/sharedStrings.xml");
  if (ssXml) { var ssRoot = XmlService.parse(ssXml).getRootElement(); xlCollect(ssRoot, "si", []).forEach(function (si) { shared.push(xlAllT(si)); }); }

  var wbRoot = XmlService.parse(getPart("xl/workbook.xml")).getRootElement(), sheets = xlCollect(wbRoot, "sheet", []);
  var relMap = {}, relXml = getPart("xl/_rels/workbook.xml.rels");
  if (relXml) xlCollect(XmlService.parse(relXml).getRootElement(), "Relationship", []).forEach(function (r) {
    var id = xlAttr(r, "Id"), t = xlAttr(r, "Target").replace(/^\/+/, "");
    if (t.indexOf("xl/") !== 0) t = "xl/" + t;
    if (id) relMap[id] = t;
  });

  var tabs = [];
  for (var s = 0; s < sheets.length; s++) {
    var nm = xlAttr(sheets[s], "name") || ("Sheet" + (s + 1)), rId = xlAttr(sheets[s], "id");
    var path = (rId && relMap[rId]) ? relMap[rId] : ("xl/worksheets/sheet" + (s + 1) + ".xml"), wsXml = getPart(path);
    if (!wsXml) { tabs.push({ sheetName: nm, rows: [] }); continue; }
    var wsRoot = XmlService.parse(wsXml).getRootElement(), rowsE = xlCollect(wsRoot, "row", []), table = [];
    for (var ri = 0; ri < rowsE.length; ri++) {
      var rEl = rowsE[ri], kids = rEl.getChildren(), vals = [], maxI = -1;
      for (var ci = 0; ci < kids.length; ci++) {
        if (xlLocal(kids[ci]) !== "c") continue;
        var cEl = kids[ci], ref = xlAttr(cEl, "r"), colI = ref ? colIndexFromRef(ref) : (maxI + 1), tA = xlAttr(cEl, "t"), v = "";
        if (tA === "s") { var sv = Number(xlChildText(cEl, "v")); v = isFinite(sv) && shared[sv] !== undefined ? String(shared[sv]) : ""; }
        else if (tA === "inlineStr") v = xlAllT(cEl);
        else if (tA === "b") v = xlChildText(cEl, "v") === "1" ? "TRUE" : "FALSE";
        else v = xlChildText(cEl, "v"); // number/plain string — e.g. `"92.6"` or `"26SA..."` (stays string!)
        while (vals.length <= colI) vals.push("");
        vals[colI] = String(v); if (colI > maxI) maxI = colI;
      }
      var rNum = Number(xlAttr(rEl, "r") || (ri + 1));
      while (table.length < rNum) table.push([]);
      table[rNum - 1] = vals;
    }
    var mw = 0; table.forEach(function (rr) { if (rr.length > mw) mw = rr.length; });
    tabs.push({ sheetName: nm, rows: table.map(function (rr) { var c = rr.slice(); while (c.length < mw) c.push(""); return c; }) });
  }
  return tabs;
}

// Unified link reader (`Paste Link`): tinatanggap ang Google Sheet URL, Drive `/file/d/<id>`, `drive.google.com/open?id=<id>`, o bare ID.
function readResultsLinkRows(linkStr) {
  var raw = text(linkStr);
  if (!raw) throw new Error("No link entered yet. Paste a Google Sheets link or a Google Drive `.xlsx` / `.csv` link.");
  var sm = /docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]{10,})/i.exec(raw), fm = /\/file\/d\/([A-Za-z0-9_-]{10,})/.exec(raw) || /[?&]id=([A-Za-z0-9_-]{10,})/.exec(raw);
  var id = sm ? sm[1] : (fm ? fm[1] : (/^[A-Za-z0-9_-]{20,}$/.test(raw) ? raw : ""));
  if (!id) throw new Error("Could not recognize your entry as a Google Sheet or Google Drive link: " + raw);

  function readNative(ssId) {
    var ss = SpreadsheetApp.openById(ssId); // STRICTLY READ-ONLY `openById` — hindi kailanman isusulatan!
    var tabs = [];
    ss.getSheets().forEach(function (sh) {
      try {
        var lr = sh.getLastRow(), lc = sh.getLastColumn();
        if (lr < 1 || lc < 1) return;
        tabs.push({ sheetName: sh.getName(), rows: sh.getRange(1, 1, Math.min(lr, 6000), Math.min(Math.max(lc, 12), 80)).getDisplayValues() }); // getDisplayValues ignores basic filter hidden rows!
      } catch (e) {}
    });
    var p = parseTabsForResults(tabs);
    return { kind: "gsheet", label: ss.getName() + " (`" + p.pickedNames.join("` + `") + "` tabs, by header name!)", allNames: p.allNames, perTab: p.perTabCounts, rows: p.rows, linkUrl: "https://docs.google.com/spreadsheets/d/" + ssId + "/edit" };
  }

  if (sm) {
    try { return readNative(id); } catch (eS) {
      // Baka `.xlsx` office file ang naka-link — try natin sa Drive file read sa baba!
    }
  } else {
    try {
      var mime = DriveApp.getFileById(id).getMimeType();
      if (mime === "application/vnd.google-apps.spreadsheet") return readNative(id);
      if (mime && mime.indexOf("application/vnd.google-apps.") === 0) throw new Error("Your link points to a Google Doc or non-sheet Google file (" + mime + ") — please use a Google Sheets link or an `.xlsx` / `.csv` file.");
    } catch (eM) { if (eM.message && eM.message.indexOf("non-sheet Google file") >= 0) throw eM; }
  }

  var f = DriveApp.getFileById(id), fname = f.getName(), fb = f.getBlob(), bts = fb.getBytes();
  var isZip = bts.length > 4 && (bts[0] & 255) === 0x50 && (bts[1] & 255) === 0x4B; // `PK` ZIP signature = `.xlsx`!
  if (isZip || /\.xlsx$/i.test(fname)) {
    if (!isZip) throw new Error('The file `' + fname + '` is not a valid `.xlsx` zip archive (it may be an older `.xls` file — save it as `.xlsx` or `.csv` first).');
    var tx = parseTabsForResults(readXlsxTabsGs(fb));
    return { kind: "xlsx", label: fname + " (`.xlsx` — `" + tx.pickedNames.join("` + `") + "`)", allNames: tx.allNames, perTab: tx.perTabCounts, rows: tx.rows, linkUrl: "https://drive.google.com/file/d/" + id + "/view" };
  }
  if (/\.xls$/i.test(fname)) throw new Error("Older `.xls` file — please save as `.xlsx` or `.csv` first.");
  var tc = parseTabsForResults([{ sheetName: fname, rows: parseCsvRows(fb.getDataAsString("UTF-8")) }]);
  return { kind: "csv", label: fname + " (`.csv`)", allNames: [fname], perTab: tc.perTabCounts, rows: tc.rows, linkUrl: "https://drive.google.com/file/d/" + id + "/view" };
}

function normalizeResultVal(v) {
  var s = hkey(v);
  if (!s) return "";
  if (/^(PASSED|PASS|PASSER|PASADO|QUALIFIED|OK)$/.test(s)) return "PASSED";
  if (/^(FAILED|FAIL|FAILURE|NOTPASSED|NONPASSER|DIDNOTPASS|NOTQUALIFIED|RETAKE|RETAKER)$/.test(s)) return "FAILED";
  return "";
}
function resultFromGradeVal(value, passing, scale) {
  var raw = text(value).replace(/[%,\s]/g, "");
  if (!raw) return "";
  var n = Number(raw);
  if (!isFinite(n)) return "";
  var limit = Number(passing) > 0 ? Number(passing) : 75, outOf = Number(scale) > 0 ? Number(scale) : 100;
  var pct = (n > 0 && n <= 1 && outOf === 100) ? n * 100 : (n / outOf) * 100;
  return pct >= limit ? "PASSED" : "FAILED";
}
function resultKeysFor(r) {
  var c = cleanNameFields(r.firstName || r.fullName, r.middleName, r.lastName);
  var ks = [lettersKey(r.fullName), lettersKey(c.fullName), lettersKey(c.firstName + c.lastName), lettersKey(c.lastName + c.firstName)], seen = {};
  return ks.filter(function (k) { if (!k || seen[k]) return false; seen[k] = true; return true; });
}

// Shared plan on V2 `STUDENTS` (`passers` default — people absent from file are NOT marked FAILED!):
function computeResPlan(uploadRows, optsIn) {
  var m = settingsMap(), o = optsIn || {};
  var wantP = text(o.program) && up(o.program) !== "ALL" ? (programCodeOf(o.program) || up(o.program)) : "";
  var wantB = text(o.batch) && up(o.batch) !== "ALL" ? up(o.batch) : "";
  var passing = Number(o.passing) > 0 ? Number(o.passing) : (sNum(m, "PASSING_GRADE", 75) || 75);
  var mode = o.mode === "all" ? "all" : "passers";

  var stLoad = readStudents(), stList = stLoad.list;
  var inScope = stList.filter(function (st) {
    var pc = programCodeOf(st.program) || up(st.program);
    if (wantP && pc !== wantP) return false;
    if (wantB && normBatch(st.batch) !== wantB && !sameBatch(st.batch, wantB)) return false;
    return true;
  });

  var wrongScope = [], cand = [];
  uploadRows.forEach(function (r) {
    var rp = r.program ? (programCodeOf(r.program) || up(r.program)) : "";
    if (wantP && rp && rp !== wantP) { wrongScope.push(r); return; }
    if (wantB && text(r.batch) && !sameBatch(r.batch, wantB) && normBatch(r.batch) !== wantB) { wrongScope.push(r); return; }
    cand.push(r);
  });

  var judged = cand.map(function (r) {
    var c = {}; for (var k in r) c[k] = r[k];
    var w = normalizeResultVal(c.result);
    if (w) c.effRes = w;
    else {
      var bg = resultFromGradeVal(c.grade, passing, c.gradeScale);
      c.effRes = bg || ""; c.byGrade = !!bg;
    }
    return c;
  });
  var byGradeCount = judged.filter(function (r) { return r.byGrade; }).length;
  var withR = judged.filter(function (r) { return r.effRes; }), noR = judged.filter(function (r) { return !r.effRes; });

  var byE = {}, byN = {};
  inScope.forEach(function (st) {
    if (st.email && !isSharedEmail(st.email)) { if (!byE[st.email]) byE[st.email] = []; byE[st.email].push(st); }
    resultKeysFor(st).forEach(function (k) { if (!byN[k]) byN[k] = []; byN[k].push(st); });
  });
  var agreeP = function (a, b) { return !text(a) || !text(b) || (programCodeOf(a) || up(a)) === (programCodeOf(b) || up(b)); };
  var agreeB = function (a, b) { return !text(a) || !text(b) || normBatch(a) === normBatch(b) || sameBatch(a, b); };

  function matchList(arr) {
    var matched = [], unmatched = [], ambiguous = [], used = {};
    arr.forEach(function (r) {
      var em = normEmail(r.sourceEmail), cs = (em && byE[em]) ? byE[em].slice() : [], via = "email";
      if (!cs.length) {
        var ks = resultKeysFor(r);
        for (var k = 0; k < ks.length; k++) if (byN[ks[k]]) { cs = byN[ks[k]].slice(); via = "name"; break; }
      }
      cs = cs.filter(function (c) { return agreeP(r.program, c.program) && agreeB(r.batch, c.batch); });
      var uniq = [], sR = {};
      cs.forEach(function (c) { if (!sR[c.row]) { sR[c.row] = true; uniq.push(c); } });
      cs = uniq;
      var base = {
        line: r.line, email: em, fullName: text(r.fullName), result: r.effRes || "", gradeFmt: formatGrade(r.grade, r.gradeScale),
        examDate: text(r.examDate), certNumber: text(r.certNumber), posterUrl: text(r.posterUrl),
        firstName: text(r.firstName), middleName: text(r.middleName), lastName: text(r.lastName), reason: "", targetRow: 0, regFull: ""
      };
      if (!cs.length) { base.reason = em ? "No matching student on `STUDENTS` in chosen scope" : "No email and name does not match"; unmatched.push(base); return; }
      if (cs.length > 1) { base.reason = "Matches more than 1 student on STUDENTS"; ambiguous.push(base); return; }
      var st = cs[0];
      if (used[st.row]) { base.reason = "Duplicate line in file pointing to same student (already matched another row)"; ambiguous.push(base); return; }
      used[st.row] = true;
      base.targetRow = st.row; base.regFull = st.fullName;
      base.differs = nameDiscrepancyList({ firstName: st.firstName, middleName: st.middleName, lastName: st.lastName, fullName: st.fullName }, { firstName: r.firstName, middleName: r.middleName, lastName: r.lastName, fullName: r.fullName });
      matched.push(base);
    });
    return { matched: matched, unmatched: unmatched, ambiguous: ambiguous };
  }

  var fR = matchList(withR), fNo = matchList(noR), inFile = {};
  fR.matched.forEach(function (m) { inFile[m.targetRow] = true; });
  fNo.matched.forEach(function (m) { inFile[m.targetRow] = true; });
  var byAbsence = inScope.filter(function (s) { return !inFile[s.row]; });
  var toSave = fR.matched.slice(), absenceMark = mode === "all" ? byAbsence : [];

  // `addMissing` (option ng user para sa mga wala pa sa `STUDENTS` gaya ni Mary Joy — bagong row lang sa `STUDENTS` niya, hindi pinapalitan ang pangalan ng ibang row!):
  var addList = [];
  if (o.addMissing === true) {
    var sNew = {};
    fR.unmatched.forEach(function (u) {
      if (!u.result) return;
      var nk = (isEmail(u.email) && !isSharedEmail(u.email) ? u.email : lettersKey(u.fullName)) + "|" + wantP;
      if (!nk || sNew[nk]) return;
      sNew[nk] = true;
      var cm = (u.firstName || u.lastName) ? cleanNameFields(u.firstName, u.middleName, u.lastName) : cleanFieldsFromFull(u.fullName);
      addList.push({
        email: isEmail(u.email) ? u.email : "", firstName: cm.firstName, middleName: cm.middleName, lastName: cm.lastName,
        fullName: cm.fullName, program: wantP || programCodeOf(u.program || "") || "", batch: wantB || u.batch || "",
        examDate: formatDate(u.examDate || "") || u.examDate || "", result: u.result, grade: u.gradeFmt || "", certNo: u.certNumber || ""
      });
    });
  }

  return {
    inScopeCount: inScope.length, wantProg: wantP, wantBatch: wantB, mode: mode, passing: passing,
    fileTotal: uploadRows.length, toSave: toSave, passersCount: toSave.filter(function (m) { return m.result === "PASSED"; }).length,
    failsCount: toSave.filter(function (m) { return m.result === "FAILED"; }).length,
    byAbsenceCount: byAbsence.length, absenceToMark: absenceMark, addList: addList, byGradeCount: byGradeCount,
    noResultCount: noR.length, wrongScopeCount: wrongScope.length, wrongScopeSample: wrongScope.slice(0, 8).map(function (r) { return (r.fullName || r.sourceEmail) + " (" + (r.program || "?") + " / " + (r.batch || "?") + ")"; }),
    unmatched: fR.unmatched, ambiguous: fR.ambiguous, diffCount: toSave.filter(function (m) { return m.differs && m.differs.length; }).length,
    byAbsenceSample: byAbsence.slice(0, 20).map(function (s) { return [s.fullName, s.email]; })
  };
}

function applySaveResultsPlan(plan, linkMeta) {
  var g = readV2Table("STUDENTS", 33, ST_TEXT_COLS), list = [];
  g.rows.forEach(function (r, i) {
    var has = false; for (var c = 0; c < 33; c++) if (text(r[c]) !== "") has = true;
    if (has) list.push(sFromRow(r, i + 2));
  });
  // Use targeted writes per row so row numbers on `STUDENTS` never move habang magsusulat:
  var byRow = {};
  list.forEach(function (s) { byRow[s.row] = s; });
  var at = nowStamp(), savedN = 0, certsN = 0, touchedNew = [];

  plan.toSave.forEach(function (m) {
    var s = byRow[m.targetRow];
    if (!s) return;
    s.result = m.result;
    if (text(m.gradeFmt)) s.grade = m.gradeFmt; // `formatGrade` (`92.60%`, hindi `9260%`!)
    s.resultAt = at;
    if (text(m.certNumber)) { s.certNo = String(m.certNumber); certsN++; }
    if (text(m.examDate) && !text(s.examDate)) s.examDate = formatDate(m.examDate) || text(m.examDate);
    if (text(m.posterUrl)) s.posterLink = text(m.posterUrl);
    if (m.differs && m.differs.length) s.nameDiff = appendNoteOnce(s.nameDiff, m.differs.join("; "));
    s.updatedAt = at;
    writeStudentRow(s); // updates ONLY that student's row on V2 `STUDENTS` (`@` cols R/V/AA set!)
    savedN++;
  });
  if (plan.mode === "all") {
    plan.absenceToMark.forEach(function (stO) {
      var s = byRow[stO.row]; if (!s) return;
      s.result = "FAILED"; s.grade = ""; s.resultAt = at; s.updatedAt = at; writeStudentRow(s); savedN++;
    });
  }
  if (plan.addList && plan.addList.length) {
    var appendObjs = [];
    plan.addList.forEach(function (inc) {
      var ns = mergeStudentsInList([], inc, true); // fresh object (`merge` returns new row in list with row 0)
      ns.row = 0;
      ns.result = inc.result; ns.grade = inc.grade; ns.certNo = inc.certNo; ns.resultAt = at; ns.examDate = inc.examDate;
      appendObjs.push(ns);
    });
    appendStudents(appendObjs); // bagong rows sa ilalim lang ng V2 `STUDENTS` — hindi nawawala ang mga lumang rows!
    savedN += appendObjs.length;
  }

  // Update `RESULT` (col Q = col 17) sa V2 `FOR POSTER` in ONE batch write (preserve other columns!):
  try {
    var fg = readV2Table("FOR POSTER", 17, []), pRows = fg.rows.filter(function (r) { return r.some(function (x) { return text(x) !== ""; }); }).map(function (r) { var a = r.slice(0, 17); while (a.length < 17) a.push(""); return a; });
    var allSt = readStudents().list;
    pRows.forEach(function (pr) {
      var prP = programCodeOf(pr[12]) || up(pr[12]);
      for (var k = 0; k < allSt.length; k++) {
        var s = allSt[k]; if (!text(s.result)) continue;
        if ((programCodeOf(s.program) || up(s.program)) !== prP) continue;
        if ((text(pr[0]) && !isSharedEmail(pr[0]) && normEmail(pr[0]) === normEmail(s.email)) || (lettersKey(pr[4]) && lettersKey(pr[4]) === lettersKey(s.fullName))) { pr[16] = s.result; break; }
      }
      pr[11] = cleanPosterRemarks([], pr[11]); // poster L clean
    });
    if (pRows.length) {
      var shP = v2Sheet("FOR POSTER", true);
      shP.getRange(2, 17, pRows.length, 1).setValues(pRows.map(function (r) { return [r[16]]; })); // col Q = column 17 (`RESULT` lang!)
    }
  } catch (eP) {}

  if (linkMeta && linkMeta.recordLink && linkMeta.linkUrl) {
    var shRL = v2Sheet("RESULT LINKS", true), lr = Math.max(2, shRL.getLastRow()), vals = shRL.getRange(1, 1, lr, 8).getDisplayValues(), rows = [];
    vals.slice(1).forEach(function (r) { if (text(r[0]) || text(r[2])) rows.push(r.slice(0, 8)); });
    var nr = [plan.wantProg || text(linkMeta.program || ""), plan.wantBatch || text(linkMeta.batch || ""), linkMeta.linkUrl, nowStamp(), text(linkMeta.by || currentEmail()), savedN, plan.passersCount, plan.failsCount];
    var foundIdx = -1;
    for (var i = 0; i < rows.length; i++) if ((programCodeOf(rows[i][0]) || up(rows[i][0])) === (plan.wantProg || up(linkMeta.program)) && (normBatch(rows[i][1]) === plan.wantBatch)) { foundIdx = i; break; }
    if (foundIdx >= 0) rows[foundIdx] = nr; else rows.push(nr);
    writeV2Full("RESULT LINKS", specForTab("RESULT LINKS").headers, rows, { clearWidth: 8 });
  }

  SpreadsheetApp.flush();
  return { savedTotal: savedN, certsWritten: certsN };
}

function renderResPlanResult(plan, parsedInfo, didSave, savedStats, p) {
  var modeTxt = plan.mode === "all" ? "`all` mode" : "`passers` (default safe) mode";
  var sampleRows = plan.toSave.slice(0, 60).map(function (m) {
    return [m.regFull || m.fullName || m.email, m.email, m.result, m.gradeFmt || "—", m.certNumber || "—", m.differs && m.differs.length ? m.differs.join("; ") : "—"];
  });
  var hCols = ["Student (STUDENTS name — registration truth!)", "Email", "RESULT", "GRADE to save", "CERT. NO.", "NAME DIFFERENCE details"];
  if (parsedInfo) {
    // Add file label summary inside message
  }
  var msg = (didSave ? "Saved to V2 `STUDENTS` (`RESULT`, `GRADE` in `%` format like `92.60%` — `92.6` is never multiplied by 100 again! —, `RESULT AT`, and `CERT NO.` in col AA as `@` plain text)! Registration `First/Middle/Last` names are NOT replaced by names from the file." : "Preview only (zero writes to `STUDENTS`!).");
  msg += "\n\n• **Mode:** `" + plan.mode + "` — " + (plan.mode === "all" ? ("Also marks **" + plan.absenceToMark.length + "** students in scope who are not in the file as `FAILED` (because you chose `all` mode — and clears `GRADE` so the two do not conflict).") : ("**Students missing from the file are NOT marked `FAILED`** (`" + plan.byAbsenceCount + "` student/s in `STUDENTS` who are not in the file are left unchanged — e.g. Faye Corpuz is protected!).")) +
    "\n• **Explicit rows in the file:** " + plan.passersCount + " PASSED and " + plan.failsCount + " FAILED (" + plan.toSave.length + " total rows from the file to write). Students marked `FAILED` in the file itself will get `FAILED` — that comes from the file, not from absence!" +
    (plan.byGradeCount ? ("\n• **" + plan.byGradeCount + "** row(s) were graded using the `GRADE` column (`PASSING_GRADE` = " + plan.passing + ") because their `RESULT` cell was blank or unreadable (e.g. `FOR CONSIDERATION`).") : "") +
    (plan.diffCount ? ("\n• **" + plan.diffCount + "** student(s) have a difference between registration name and result-file name → details will be placed in `NAME DIFFERENCE` (col AC) for your review; names are not changed automatically.") : "") +
    (plan.wrongScopeCount ? ("\n• Skipped **" + plan.wrongScopeCount + "** row(s) whose `PROGRAM` or `BATCH` written in the file belongs to a different scope (e.g. a different batch) so they never touch another student's record!") : "") +
    (parsedInfo && parsedInfo.label ? ("\n\nSource: **" + parsedInfo.label + "** (read tabs: `" + (parsedInfo.perTab ? Object.keys(parsedInfo.perTab).join(", ") : "") + "` — never `RANK` or `QUIZ` tabs!)") : "");

  return {
    ok: true, mode: didSave ? "done" : "preview", title: didSave ? "Results Saved to V2 `STUDENTS` ✓" : "Import Results — Preview (Dry Run)",
    summary: {
      studentsSaved: didSave ? savedStats.savedTotal : plan.toSave.length, passersFromFile: plan.passersCount, failuresFromFile: plan.failsCount,
      missingFromFileUnchangedOrMarked: plan.mode === "all" ? plan.absenceToMark.length : plan.byAbsenceCount, certsWrittenOrFound: didSave ? savedStats.certsWritten : plan.toSave.filter(function (m) { return m.certNumber; }).length,
      withNameDifference: plan.diffCount, unmatchedRows: plan.unmatched.length, ambiguousRows: plan.ambiguous.length, addedFromMissing: didSave ? plan.addList.length : plan.addList.length
    },
    message: msg,
    columns: hCols, rows: sampleRows,
    extraColumns: (plan.unmatched.length ? ["Unmatched rows in file (not matched to STUDENTS in scope)"] : []).concat(plan.unmatched.length ? ["Email", "Result/Grade in file", "Why unmatched"] : []),
    extraRows: plan.unmatched.slice(0, 20).map(function (u) { return [u.fullName || "?", u.email || "—", (u.result || "?") + " / " + (u.gradeFmt || "no grade"), u.reason]; }),
    links: [
      { label: "Open V2 STUDENTS tab", url: v2TabUrl("STUDENTS") },
      { label: "Open V2 FOR POSTER (RESULT col Q updated)", url: v2TabUrl("FOR POSTER") }
    ]
  };
}

// Para sa CC website file picker: direktang `.xlsx` o `.csv` file mula sa computer ng user (via `fileBase64` + `fileName`)!
// Binabasahi lamang ng engine sa memory gamit ang `Utilities.newBlob` — HINDI gumagawa ng bagong file sa Google Drive, HINDI binubuksan ang Google Sheet sa iyo, at HINDI nagsusulat sa external sheet!
function readResultsFromBase64(fileName, b64) {
  var cleanB64 = String(b64 || "").replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
  if (!cleanB64) throw new Error("No file content was received from the selected file.");
  if (cleanB64.length > 5500000) throw new Error("File is too large for a single run (base64 limit ~5.5M characters / ~4 MB file; direct uploader in Control Center is capped at 2.5 MB) — paste the results into a Google Sheet link or into the V2 `RESULTS` tab instead.");
  var bytes = Utilities.base64Decode(cleanB64);
  var nm = text(fileName || "upload.xlsx") || "upload.xlsx";
  var mime = "application/octet-stream";
  var blob = Utilities.newBlob(bytes, mime, nm);
  var isZip = bytes.length > 4 && (bytes[0] & 255) === 0x50 && (bytes[1] & 255) === 0x4B; // `PK` zip header = `.xlsx`
  if (isZip || /\.xlsx$/i.test(nm)) {
    if (!isZip) throw new Error('The file `' + nm + '` is not a valid `.xlsx` zip archive (it may be an older `.xls` — save it as `.xlsx` or `.csv` first!).');
    var tx = parseTabsForResults(readXlsxTabsGs(blob));
    return { kind: "xlsx", label: nm + " (`.xlsx` uploaded from your computer — `" + tx.pickedNames.join("` + `") + "` tabs, matched by header name!)", allNames: tx.allNames, perTab: tx.perTabCounts, rows: tx.rows, linkUrl: "", uploadedFile: nm };
  }
  if (/\.xls$/i.test(nm)) throw new Error("Older `.xls` files are not supported — please save as `.xlsx` or `.csv` first before uploading.");
  var tc = parseTabsForResults([{ sheetName: nm, rows: parseCsvRows(blob.getDataAsString("UTF-8")) }]);
  return { kind: "csv", label: nm + " (`.csv` uploaded from your computer)", allNames: [nm], perTab: tc.perTabCounts, rows: tc.rows, linkUrl: "", uploadedFile: nm };
}

// Action 15 `importResultsLink` (`dryRun: true` = Preview, `dryRun: false` = Save):
function actionImportResultsLink(p) {
  var parsed = text(p.fileBase64 || "") ? readResultsFromBase64(p.fileName || "upload.xlsx", p.fileBase64) : readResultsLinkRows(p.link || "");
  var opts = { program: p.program, batch: p.batch, mode: p.mode === "all" ? "all" : "passers", passing: Number(p.passing) || 75, addMissing: p.addMissing === true };
  if (opts.mode === "all" && p.dryRun === false && text(p.confirmAllText || "").trim() !== "ALL") {
    return { ok: false, needConfirmText: true, error: 'For `all` mode (which marks students missing from the file as `FAILED`), type `ALL` in the confirmation box in Control Center.' };
  }
  var plan = computeResPlan(parsed.rows, opts);
  var saved = { savedTotal: 0, certsWritten: 0 };
  if (p.dryRun === false) {
    saved = applySaveResultsPlan(plan, { recordLink: true, linkUrl: p.link || parsed.linkUrl || "", by: p.by || "results", program: opts.program, batch: opts.batch });
    logRow(p.by || "results", "IMPORT RESULTS (link)", "Saved " + saved.savedTotal + " results from link (`" + opts.mode + "` mode) into V2 `STUDENTS` (passers " + plan.passersCount + ", failures " + plan.failsCount + ").");
    flushLogs();
  }
  return renderResPlanResult(plan, parsed, p.dryRun === false, saved, opts);
}

// Action 16 `importResultsTab` — mula sa sariling V2 `RESULTS` tab (12 cols, accepts `CERT NO.` at `SCORE`):
function actionImportResultsTab(p) {
  var sh = v2Sheet("RESULTS", true), lastR = sh.getLastRow();
  if (lastR < 2) return { ok: false, error: "The V2 `RESULTS` tab is still blank. Paste (Ctrl+V) your results into the V2 `RESULTS` tab first (it has 12 headers — you can also include `CERT NO.` or `SCORE`) before clicking this!" };
  var vals = sh.getRange(1, 1, lastR, Math.min(Math.max(sh.getLastColumn(), 12), 60)).getDisplayValues();
  var parsedRows = parseOneResultTab(vals, "RESULTS");
  if (!parsedRows.length) return { ok: false, error: "No result rows found in the V2 `RESULTS` tab — make sure row 1 has headers like `EMAIL` (or `FIRST NAME`/`LAST NAME`) and `RESULT` or `GRADE` or `CERT. NO.`" };
  var opts = { program: p.program, batch: p.batch, mode: p.mode === "all" ? "all" : "passers", passing: Number(p.passing) || 75, addMissing: p.addMissing === true };
  if (opts.mode === "all" && p.dryRun === false && text(p.confirmAllText || "").trim() !== "ALL") {
    return { ok: false, needConfirmText: true, error: 'Type `ALL` in the confirmation box before saving in `all` mode.' };
  }
  var plan = computeResPlan(parsedRows, opts), saved = { savedTotal: 0, certsWritten: 0 };
  if (p.dryRun === false) {
    saved = applySaveResultsPlan(plan, { recordLink: false });
    logRow(p.by || "results", "IMPORT RESULTS (RESULTS tab)", "Saved " + saved.savedTotal + " results from V2 `RESULTS` tab (`" + opts.mode + "` mode).");
    flushLogs();
  }
  return renderResPlanResult(plan, { label: "V2 `RESULTS` tab (Ctrl+V paste)", perTab: { RESULTS: parsedRows.length }, linkUrl: "" }, p.dryRun === false, saved, opts);
}


// ===================== FILE: 09_email.js =====================
// ======================================================================
// 09. PHASE 4 — RESULT EMAILS (`Preview Result Emails` & `Send Result Emails`)
//     Base sa CC `api/_email.js` (eksaktong placeholders, `FB Group` block dropped
//     kapag blangko). Gumagamit ng `MailApp` (`script.send_mail` scope lamang —
//     pareho sa `MailApp.getRemainingDailyQuota()`, walang kailangang Gmail inbox read!).
// ======================================================================

var EP_KEYS = ["program", "programName", "examName", "designation", "institute", "formsLink", "membershipEmail", "applicationSubject", "fbGroupLink"];
var EP_HEADS = ["PROGRAM", "PROGRAM NAME", "EXAM NAME", "DESIGNATION", "INSTITUTE", "FORMS LINK", "MEMBERSHIP EMAIL", "APPLICATION SUBJECT", "FB GROUP LINK"];
var EI_KEYS = ["institute", "instituteName", "bankName", "accountName", "accountNumber"];
var EI_HEADS = ["INSTITUTE", "INSTITUTE NAME", "BANK NAME", "ACCOUNT NAME", "ACCOUNT NUMBER"];

function readEmailTables() {
  var sSh = v2Sheet("EMAIL TEMPLATE", true), tVals = sSh.getRange(1, 1, Math.max(1, sSh.getLastRow()), 3).getDisplayValues(), tpl = {};
  for (var i = 1; i < tVals.length; i++) {
    var rK = up(tVals[i][0]);
    if (rK === "PASSED" || rK === "FAILED") tpl[rK] = { subject: text(tVals[i][1]), body: String(tVals[i][2] || "").replace(/\r\n/g, "\n").trim() };
  }

  var pSh = v2Sheet("EMAIL PROGRAMS", true), pVals = pSh.getRange(1, 1, Math.max(1, pSh.getLastRow()), 9).getDisplayValues(), pHeads = pVals[0].map(hkey), progs = {};
  for (var r = 1; r < pVals.length; r++) {
    var o = {};
    for (var k = 0; k < EP_KEYS.length; k++) { var ci = pHeads.indexOf(hkey(EP_HEADS[k])); o[EP_KEYS[k]] = ci >= 0 ? text(pVals[r][ci]) : ""; }
    if (!o.program) continue;
    var code = programCodeOf(o.program) || up(o.program);
    if (!progs[code]) progs[code] = o;
  }

  var iSh = v2Sheet("EMAIL INSTITUTES", true);
  iSh.getRange(2, 5, Math.max(1, Math.min(1000, iSh.getMaxRows() - 1)), 1).setNumberFormat("@"); // bank acct numbers text sa V2 lang
  var iVals = iSh.getRange(1, 1, Math.max(1, iSh.getLastRow()), 5).getDisplayValues(), iHeads = iVals[0].map(hkey), insts = {};
  for (var r2 = 1; r2 < iVals.length; r2++) {
    var o2 = {};
    for (var k2 = 0; k2 < EI_KEYS.length; k2++) { var ci2 = iHeads.indexOf(hkey(EI_HEADS[k2])); o2[EI_KEYS[k2]] = ci2 >= 0 ? text(iVals[r2][ci2]) : text(iVals[r2][k2]); }
    if (o2.institute) insts[up(o2.institute)] = o2;
  }
  return { templates: tpl, programs: progs, institutes: insts };
}

function lineTokensOf(ln) {
  var m = String(ln || "").match(/\[([A-Za-z][A-Za-z ]*)\]/g);
  if (!m) return [];
  return m.map(function (x) { return x.slice(1, -1).toUpperCase().replace(/\s+/g, " ").trim(); });
}

// CC `email.render` equivalent (deterministic string replace — walang shared regex `lastIndex` bug):
function renderEmailCc(template, map) {
  var missing = [], mSeen = {}, opt = { "FB GROUP": true }, blockHead = { "BANK NAME": true };
  function blank(k) { return !text(map[k]); }
  function fill(s) {
    return String(s === null || s === undefined ? "" : s).replace(/\[([A-Za-z][A-Za-z ]*)\]/g, function (whole, inner) {
      var key = inner.toUpperCase().replace(/\s+/g, " ").trim();
      if (!Object.prototype.hasOwnProperty.call(map, key)) return whole;
      var v = map[key] === undefined || map[key] === null ? "" : String(map[key]);
      if (!v.trim() && !opt[key] && !mSeen[key]) { mSeen[key] = true; missing.push(inner); }
      return v;
    });
  }
  var lines = String(template.body || "").split("\n"), gone = [];
  for (var z = 0; z < lines.length; z++) gone.push(false);
  lines.forEach(function (line, at) {
    var toks = lineTokensOf(line), isBlock = false;
    for (var t = 0; t < toks.length; t++) if ((opt[toks[t]] || blockHead[toks[t]]) && blank(toks[t])) { isBlock = true; break; }
    if (!isBlock) return;
    var st = at, en = at, above = lines[at - 1];
    if (above && /[A-Za-z][A-Za-z ]*:\s*$/.test(above)) st = at - 1;
    while (en + 1 < lines.length && lines[en + 1].trim() !== "") en++;
    for (var g = st; g <= en; g++) gone[g] = true;
  });
  // Ang `BLOCK_HEADS` (e.g. `BANK NAME` block na binlock kapag walang bank account) — inaalis sa preview para hindi naka-torn page,
  // PERO naiiwan sa `missing` kaya `BLOCKED` pa rin ang pag-send! (Ganap katugma sa CC `api/_email.js`.)
  lines.forEach(function (line, at) {
    if (!gone[at]) return;
    lineTokensOf(line).forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(map, key) && blank(key) && !opt[key] && !mSeen[key]) {
        mSeen[key] = true;
        missing.push(key.charAt(0) + key.slice(1).toLowerCase());
      }
    });
  });
  var kept = [];
  for (var i = 0; i < lines.length; i++) if (!gone[i]) kept.push(fill(lines[i]));
  return { subject: fill(template.subject), body: kept.join("\n").replace(/\n{3,}/g, "\n\n").trim(), missing: missing };
}

function buildMailMap(st, tbl, resultVal) {
  var code = programCodeOf(st.program) || up(st.program), prog = tbl.programs[code] || {}, inst = tbl.institutes[up(prog.institute)] || {};
  var fName = text(st.firstName).replace(/\s+[A-ZÑ]\.?$/, "").trim() || firstWordClean(st.fullName);
  return {
    "NAME": text(st.fullName) || [st.firstName, st.lastName].filter(Boolean).join(" "), "FIRST NAME": fName,
    "GRADE": formatGrade(st.grade) || text(st.grade), "EXAM DATE": text(st.examDate), "RESULT": resultVal,
    "PROGRAM": code, "PROGRAM NAME": prog.programName || "", "EXAM NAME": prog.examName || "", "DESIGNATION": prog.designation || "",
    "FORMS LINK": prog.formsLink || "", "MEMBERSHIP EMAIL": prog.membershipEmail || "", "APPLICATION SUBJECT": prog.applicationSubject || "",
    "FB GROUP": prog.fbGroupLink || "", "INSTITUTE": prog.institute || inst.institute || "", "INSTITUTE NAME": inst.instituteName || "",
    "BANK NAME": inst.bankName || "", "ACCOUNT NAME": inst.accountName || "", "ACCOUNT NUMBER": inst.accountNumber || ""
  };
}

function readMailLogKeys() {
  var sh = v2Sheet("EMAIL LOG", true), vals = sh.getRange(1, 1, Math.max(1, sh.getLastRow()), 7).getDisplayValues();
  var sent = {}, unc = {};
  for (var i = 1; i < vals.length; i++) {
    var em = normEmail(vals[i][1]), pr = programCodeOf(vals[i][2]) || up(vals[i][2]), res = up(vals[i][3]), st = up(vals[i][5]);
    if (!em) continue;
    var k = em + "|" + pr + "|" + res;
    if (st === "SENT") sent[k] = true;
    if (/^(ERROR|SENDING)/.test(st)) unc[k] = true;
  }
  return { sent: sent, unc: unc };
}

function mailPlanRun(m, tbl, program, batch, chosenFailedRows) {
  var allSt = readStudents().list, logK = readMailLogKeys();
  var wantP = text(program) && up(program) !== "ALL" ? (programCodeOf(program) || up(program)) : "";
  var wantB = text(batch) && up(batch) !== "ALL" ? up(batch) : "";
  var chSet = chosenFailedRows || {};
  var emailNameSets = {};
  allSt.forEach(function (s) { if (s.email) { if (!emailNameSets[s.email]) emailNameSets[s.email] = {}; emailNameSets[s.email][lettersKey(s.fullName)] = true; } });

  var appendPw = sOn(m, "EMAIL_APPEND_PASSWORD", false), items = [];
  allSt.forEach(function (st) {
    var rVal = up(st.result);
    if (rVal !== "PASSED" && rVal !== "FAILED") return;
    var pCode = programCodeOf(st.program) || up(st.program);
    if (wantP && pCode !== wantP) return;
    if (wantB && normBatch(st.batch) !== wantB && !sameBatch(st.batch, wantB)) return;

    var reasons = [], em = normEmail(st.email), lk = em + "|" + pCode + "|" + rVal;
    if (!isEmail(em)) reasons.push("Invalid or missing email address");
    else if (isSharedEmail(em)) reasons.push("Staff/shared inbox email (`" + em + "`, e.g. `operations@actinst.com`) — always held so student results never get mixed!");
    else if (emailNameSets[em] && Object.keys(emailNameSets[em]).length > 1) reasons.push("This email is linked to different student names in `STUDENTS` (safety hold!)");

    var prog = tbl.programs[pCode];
    if (!prog) reasons.push("Program `" + pCode + "` is not set up in the `EMAIL PROGRAMS` tab");
    var tpl = tbl.templates[rVal];
    if (!tpl || !text(tpl.subject) || !text(tpl.body)) reasons.push("Missing `" + rVal + "` template row in `EMAIL TEMPLATE`");

    var mail = { subject: "", body: "" };
    if (!reasons.length) {
      var ren = renderEmailCc(tpl, buildMailMap(st, tbl, rVal));
      mail = ren;
      if (ren.missing.length) reasons.push("Missing `EMAIL PROGRAMS` / `EMAIL INSTITUTES` details: " + ren.missing.map(function (x) { return "[" + x + "]"; }).join(", ") + " (these are held so no broken email goes out — for example `CFAS` or `QB&XA` while their fields are blank!)");
    }
    if (appendPw && mail.body) {
      var pw = sanitizePassword(generatePassword(st.lastName, st.certNo) || sVal(m, "MEMBERSHIP_PASSWORD", ""));
      if (pw) mail.body = mail.body + "\n\nPassword: " + pw;
    }

    var state = reasons.length ? "blocked" : "ready", why = reasons.join("; ");
    if (state === "ready") {
      var sS = up(st.emailStatus);
      if (sS === "SENT" || logK.sent[lk]) { state = "sent"; why = "Already sent for this result (`EMAIL LOG` / `EMAIL STATUS`)."; }
      else if (/^(SENDING|ERROR)/.test(sS) || logK.unc[lk]) { state = "uncertain"; why = "Previous `SENDING`/`ERROR` attempt — delivery is uncertain so it is NOT retried automatically (prevents duplicate emails)."; }
    }
    if (state === "ready" && rVal === "FAILED" && !chSet[st.row]) { state = "held"; why = "FAILED result — held by policy (`FAILED` is per-student only! In the Result Emails tab in Control Center, tick ONLY the specific students you want to email)."; }

    items.push({ row: st.row, name: st.fullName, email: em, program: pCode, batch: st.batch, result: rVal, grade: formatGrade(st.grade) || st.grade, state: state, reason: why, subject: mail.subject, body: mail.body });
  });
  var c = { total: items.length, ready: 0, held: 0, blocked: 0, sent: 0, uncertain: 0, passed: 0, failed: 0 };
  items.forEach(function (it) { if (c[it.state] !== undefined) c[it.state]++; if (it.result === "PASSED") c.passed++; else if (it.result === "FAILED") c.failed++; });
  return { items: items, counts: c };
}

function actionPreviewEmails(p) {
  var m = settingsMap(), tbl = readEmailTables(), plan = mailPlanRun(m, tbl, p.program, p.batch, null);
  var baseReadyRows = plan.items.filter(function (x) { return x.state === "ready"; }).map(function (x) { return x.row; });
  var heldRows = plan.items.filter(function (x) { return x.state === "held"; }).map(function (x) { return x.row; });

  var lockObj = { p: p.program || "", b: p.batch || "", baseReadyRows: baseReadyRows, heldRows: heldRows, ts: nowFull() };
  spSet("BV2_MAIL_LOCK", lockObj);

  var c = plan.counts;
  var heldList = plan.items.filter(function (x) { return x.state === "held"; }).map(function (x) { return { row: x.row, name: x.name, email: x.email, grade: x.grade, reason: x.reason }; });
  var blockedList = plan.items.filter(function (x) { return x.state === "blocked"; }).slice(0, 30).map(function (x) { return [x.name, x.result, x.reason]; });
  var readySample = plan.items.filter(function (x) { return x.state === "ready"; }).slice(0, 30).map(function (x) { return [x.name, x.email, x.result, x.grade, x.subject]; });
  var samplesBody = [];
  plan.items.filter(function (x) { return x.state === "ready"; }).slice(0, 2).forEach(function (x) { samplesBody.push({ label: x.name + " (" + x.result + " — subject: " + x.subject + ")", body: x.body }); });

  return {
    ok: true, mode: "preview", title: "Preview Result Emails — Dry Run (no email was sent!)",
    summary: { readyToSendNow: c.ready, failedHeldPerStudentOnly: c.held, blockedKulangSaDetails: c.blocked, alreadySent: c.sent, uncertainPriorSendingError: c.uncertain, totalWithResultsInScope: c.total },
    message: "Preview only — nothing was sent! The `BLOCKED` students (" + c.blocked + ") are **never included even when you click Send** because their program email details are missing (e.g. `CFAS` or `QB&XA` in `EMAIL PROGRAMS` — fill them in first!). The `FAILED` students (" + c.held + ") are **`HELD`** by default — sending prioritizes `PASSED`, and `FAILED` is **per-student only** (tick individual checkboxes in the box below this card!) with a `SEND <count>` typed lock.",
    columns: ["Ready student", "Email", "Result", "Grade", "Subject"], rows: readySample,
    extraColumns: blockedList.length ? ["BLOCKED student", "Result", "Why BLOCKED (missing details / reason)"] : [], extraRows: blockedList,
    mailHeldForUi: { p: p.program || "", b: p.batch || "", counts: c, held: heldList.slice(0, 300), baseReadyCount: baseReadyRows.length },
    mailSamples: samplesBody,
    links: [
      { label: "Open V2 `EMAIL PROGRAMS` (fill in `CFAS` / `QB&XA` details here!)", url: v2TabUrl("EMAIL PROGRAMS") },
      { label: "Open EMAIL TEMPLATE", url: v2TabUrl("EMAIL TEMPLATE") }, { label: "Open EMAIL LOG", url: v2TabUrl("EMAIL LOG") }
    ]
  };
}

function actionSendEmails(p) {
  var m = settingsMap();
  if (isPaused()) return { ok: true, done: false, paused: true, nextCursor: p.cursor || 0, summary: {}, message: "`PAUSED = YES` — result email sending is paused." };

  var lock = spGet("BV2_MAIL_LOCK");
  if (!lock) return { ok: false, needsPreview: true, error: "There is no active Preview Result Emails lock! Click Preview Result Emails first (one click — sends nothing) before clicking Send." };

  var tbl = readEmailTables(), t0 = Date.now(), queueRows = [];
  var startIdx = 0, doneTot = 0, failTot = 0, forceResendSingle = false, resendTarget = 0;

  if (!p.cursor) {
    // Fixed queue ng `STUDENTS` row numbers mula sa Preview lock (hindi babaguhin kapag naging `SENT` na ang ibang rows sa unang batch!).
    var chSet = {}, seenQ = {}, queueTmp = [];
    (p.selectedFailedRows || []).forEach(function (rNum) {
      var n = Number(rNum);
      if (isFinite(n) && (lock.heldRows || []).indexOf(n) >= 0) chSet[n] = true;
    });
    (lock.baseReadyRows || []).concat(Object.keys(chSet).map(Number)).forEach(function (rn) {
      rn = Number(rn);
      if (rn > 1 && !seenQ[rn]) { seenQ[rn] = true; queueTmp.push(rn); }
    });
    if (p.resendRow && Number(p.resendRow) > 1 && !seenQ[Number(p.resendRow)]) {
      queueTmp.push(Number(p.resendRow));
      forceResendSingle = p.confirmedInSentFolder === true;
      resendTarget = Number(p.resendRow);
    }
    queueTmp.sort(function (a, b) { return a - b; });
    // Count how many in `queueTmp` are `ready` now (plus chosen held rows that are actually sendable — `mailPlanRun` handles state check, at `SEND` guard):
    var plan0 = mailPlanRun(m, tbl, lock.p, lock.b, chSet), byR0 = {};
    plan0.items.forEach(function (it) { byR0[it.row] = it; });
    var willSendCount = 0;
    queueTmp.forEach(function (rn) {
      var it = byR0[rn];
      if (!it) return;
      if (it.state === "ready") willSendCount++;
      else if (rn === resendTarget && forceResendSingle && it.state === "uncertain") willSendCount++;
    });
    var expectTxt = "SEND " + willSendCount;
    if (text(p.typedConfirm || "") !== expectTxt) {
      return {
        ok: false, needConfirmText: true, expectTextForUi: expectTxt,
        error: "For safety, type exactly `" + expectTxt + "` in the confirmation box to send (" + willSendCount + " email(s): " + plan0.counts.ready + " ready PASSED" + (Object.keys(chSet).length ? " + your individually ticked ready FAILED students" : "") + (resendTarget ? " + single resend request" : "") + "). Students with incomplete details remain BLOCKED and are never included."
      };
    }
    lock.queueRows = queueTmp;
    lock.queueAllowUncertainRow = forceResendSingle ? resendTarget : 0;
    spSet("BV2_MAIL_LOCK", lock); // `queueRows` lang ang idinagdag — mga numerong row lang, maliit (< 5KB)!
    queueRows = queueTmp;
  } else {
    queueRows = (lock.queueRows || []).map(Number);
    resendTarget = Number(lock.queueAllowUncertainRow || 0);
    forceResendSingle = resendTarget > 0;
    if (typeof p.cursor === "object" && p.cursor !== null) {
      startIdx = Number(p.cursor.idx || 0); doneTot = Number(p.cursor.done || 0); failTot = Number(p.cursor.fail || 0);
    } else { startIdx = Number(p.cursor || 0); }
  }

  // Build `byRow` ng current email content para makuha ang tama at bagong-render na subject/body ng bawat student sa fixed `queueRows`:
  var chSetRun = {};
  queueRows.forEach(function (rn) { if ((lock.heldRows || []).indexOf(rn) >= 0) chSetRun[rn] = true; });
  var planCur = mailPlanRun(m, tbl, lock.p, lock.b, chSetRun), byRow = {};
  planCur.items.forEach(function (it) { byRow[it.row] = it; });

  var fromName = sVal(m, "EMAIL_SENDER_NAME", "ACTI Board of Examination"), replyTo = sVal(m, "EMAIL_REPLY_TO", "examresults@acti.ph"), logRows = [], idx = startIdx;
  var shSt = v2Sheet("STUDENTS", true);
  for (; idx < queueRows.length; idx++) {
    if (Date.now() - t0 > 20000) break;
    var rowNum = queueRows[idx], it = byRow[rowNum];
    if (!it) continue;
    var rArr = shSt.getRange(rowNum, 1, 1, 33).getDisplayValues()[0], stNow = sFromRow(rArr, rowNum);
    var isSingleForce = (rowNum === resendTarget && forceResendSingle);
    // Skip ang mga na-send na ng prior chunk (`emailStatus === "SENT"` — hindi binibilang ulit sa `doneTot` para hindi mag-double count!):
    if (!isSingleForce && up(stNow.emailStatus) === "SENT") continue;
    // Skip ang `blocked` o hindi handang `held` na hindi nai-tick (safety double-check bago `MailApp`!):
    if (it.state !== "ready" && !(it.state === "uncertain" && isSingleForce)) continue;

    // SAVING ANG `SENDING` SA `STUDENTS` BAGO `MailApp.sendEmail` (crash-safe dedupe!):
    stNow.emailStatus = "SENDING"; stNow.emailAt = nowStamp(); writeStudentRow(stNow); SpreadsheetApp.flush();
    try {
      var opts = { name: fromName };
      if (isEmail(replyTo)) opts.replyTo = replyTo;
      MailApp.sendEmail(it.email, it.subject, it.body, opts);
      stNow.emailStatus = "SENT"; stNow.emailAt = nowStamp(); writeStudentRow(stNow);
      logRows.push([nowStamp(), it.email, it.program, it.result, it.subject, "SENT", "Sent via MailApp (from Control Center → Apps Script engine)"]);
      doneTot++;
    } catch (eM) {
      stNow.emailStatus = "ERROR"; stNow.emailAt = nowStamp(); writeStudentRow(stNow);
      logRows.push([nowStamp(), it.email, it.program, it.result, it.subject, "ERROR", String(eM.message || eM).slice(0, 350)]);
      failTot++;
    }
    SpreadsheetApp.flush();
  }
  if (logRows.length) {
    var shLog = v2Sheet("EMAIL LOG", true), sRow = shLog.getLastRow() + 1;
    shLog.getRange(sRow, 1, logRows.length, 7).setValues(logRows);
  }
  SpreadsheetApp.flush();

  var remaining = queueRows.length - idx;
  if (remaining > 0) {
    return {
      ok: true, mode: "progress", done: false, nextCursor: { idx: idx, done: doneTot, fail: failTot },
      summary: { sentSoFarInThisRun: doneTot, errorsSoFar: failTot, remainingToProcess: remaining, totalQueueRows: queueRows.length },
      message: "Sending result emails via `MailApp`... (" + (queueRows.length - remaining) + "/" + queueRows.length + " queue items processed — auto-continuing until finished!)"
    };
  }

  spDel("BV2_MAIL_LOCK"); // isang beses lang magagamit ang bawat Preview lock — bago ulit mag-send ay gumawa ng bagong Preview!
  logRow(p.by || "email", "SEND RESULT EMAILS", "Sent batch (`" + lock.p + "` / `" + lock.b + "`): " + doneTot + " SENT, " + failTot + " ERROR. Locked `queueRows` (" + queueRows.length + " STUDENTS row IDs) were followed exactly without re-filtering as state changed.");
  flushLogs();
  return {
    ok: true, done: true, mode: "done", title: "Send Result Emails — DONE",
    summary: { sent: doneTot, errors: failTot, remainingUnprocessed: 0 },
    message: "Sent **" + doneTot + "** email(s) via Apps Script `MailApp` (Sender name: `" + fromName + "`" + (text(replyTo) ? (", Reply-To: `" + replyTo + "`") : "") + " — using the `script.send_mail` scope!). `FAILED` students you did not tick were not emailed, and `BLOCKED` students were never included. Logged in `EMAIL LOG` and V2 `STUDENTS` cols `AD`–`AE`. To send another batch, run Preview Result Emails again (locks are single-use).",
    links: [{ label: "Open V2 `EMAIL LOG` tab", url: v2TabUrl("EMAIL LOG") }, { label: "Open V2 `STUDENTS` tab", url: v2TabUrl("STUDENTS") }]
  };
}


// ===================== FILE: 10_blogger_updates_dates.js =====================
// ======================================================================
// 10. PHASE 4 — BLOGGER UPDATES (`Preview Blogger Updates` & `Apply Blogger Updates`)
//     Base sa CC `_blogger.js` (`matchPhotos`, `photoCandidates`, `wantedPhoto`,
//     `formatGrade`, `generatePassword`, `replaceDetails`) + GS rules mo:
//       • Lagi magla-link sa `PAGE ID` muna (`getPage` by PAGE ID) — HINDI hinahanap sa pag-title!
//       • `STUDENTS` `RESULT = FAILED` rows ay LAGING SKIPPED dito!
//       • Photo on `.student-image` LANG (`height:auto` non-distorting) — Logo on `#certificationLogo`
//         ay **HINDI GINAGALAWAN kapag `LOGO_URL` blank sa SETTINGS** (kaya nananatili ang `5L3LOXc.png` ng CSA!).
//       • Password per `PASSWORD_MODE` (`PRESERVE` default): sheet `PASSWORDD` non-blank (`Abo283`) → gamitin;
//         sheet password blangko → HINDI galawin ang page password (`Esc310` ni Mary Joy safe!). Optional
//         `DEL_RULE` sa SETTINGS = auto Del123 password mula sa surname + last 3 cert digits.
//       • Default ON: `cleanInnerName` (nililinis ang inner `NAME:` cell sa page HTML, gaya ng pagtawid ni
//         Mary Joy mula kay `MAXENE FLOR O. ABOBO` → `MARY JOY ESCALA`!) at `cleanTitle` (`FULL NAME, CSA`).
//       • **DATES HINDI KAILANMAN GINAGALAWAN DITO!** May hiwalay na menu (`Dates Update`) para sa dates.
//       • `PUT` `?publish=false` at body `{title, content}` lang — `page.url` ni-verify bago at pagkatapos!
//       • Optional `photoFolderUrl`: para makuha ang photo ng mga walang `DRIVE LINK` (gaya ni Mary Joy sa
//         `16ZF` col C na blangko!) mula sa Drive folder ng batch (`POSTER PASSERS PER PROGRAM` o `BATCH 18`) gamit
//         ang CC `matchPhotos` (na sinisiguro lang ang exact/clear matches — ambiguous ay hinayaang nakatambak
//         para i-review mo; `DONT POST` filenames ay hindi kailanman pipiliin!).
//       • Sa `16ZF` source: `16ZF` mismo ay **READ-ONLY** — HINDI sinulatan ang `PAGE ID` col G nito!
//         Ang `PAGE ID` ng mga walang col G sa `16ZF` ay hinuhugot mula sa V2 `STUDENTS` (linked na by `Sync Pages`)!

// ---------- CC `matchPhotos` exact GS port (safe, mabait sa `DONT POST`, hindi nagu-guessing pag ambiguous) ----------

function normNameB(v) { return normNameCmp(v).replace(/\b(?:SIR|MAM|MAAM|MS|MR)\b/g, " ").replace(/\s+/g, " ").trim(); }
function compactB(v) { return normNameB(v).replace(/ /g, ""); }
function photoCandKeys(row) {
  var out = [];
  function add(v) { var k = compactB(v); if (k && out.indexOf(k) < 0) out.push(k); }
  var full = normNameB(row.fullName || [row.firstName, row.lastName].filter(Boolean).join(" ")), last = normNameB(row.lastName);
  add(full);
  if (last && full.endsWith(" " + last)) {
    var first = full.slice(0, full.length - last.length).trim(), fTok = first.split(" ")[0];
    add(last + " " + first);
    if (fTok && fTok !== first) add(last + " " + fTok);
  }
  if (last) add(last);
  return out;
}
function fileBaseName(name) {
  return normNameB(String(name || "").replace(/\.[A-Za-z0-9]{2,5}$/, "").replace(/\s*\(\d+\)\s*$/, ""));
}
var NO_POST_F = /(?:^|\s)(?:(?:DONT|DON T|DO NOT|NEVER)\s+POST(?:ING)?|NOT\s+FOR\s+POST(?:ING)?|HINDI\s+(?:I)?POST)(?:\s|$)/;
function initialOnlyB(one, other) {
  var a = normNameB(one).split(" ").filter(Boolean), b = normNameB(other).split(" ").filter(Boolean);
  if (a.length < 2 || a.length >= b.length) return false;
  for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  for (var j = a.length; j < b.length; j++) if (!/^[A-Z]{1,2}$/.test(b[j])) return false;
  return true;
}
function sameNameInitB(x, y) { return initialOnlyB(x, y) || initialOnlyB(y, x); }

function matchPhotosGs(rows, files) {
  var all = (files || []).map(function (f) {
    return { id: String(f.id || ""), name: text(f.name), flat: compactB(fileBaseName(f.name)), key: fileBaseName(f.name), at: text(f.modifiedTime) ? Date.parse(text(f.modifiedTime)) || 0 : (Number(f.at) || 0) };
  });
  var list = all.filter(function (f) { return f.id && f.flat && !NO_POST_F.test(f.key); });
  var groups = [];
  list.slice().sort(function (a, b) { return b.at - a.at || String(b.id).localeCompare(String(a.id)); }).forEach(function (file) {
    var g = null;
    for (var i = 0; i < groups.length; i++) if (groups[i].flat === file.flat || sameNameInitB(groups[i].key, file.key)) { g = groups[i]; break; }
    if (!g) { g = { flat: file.flat, key: file.key, files: [] }; groups.push(g); }
    g.files.push(file);
  });
  var newestBy = {};
  groups.forEach(function (g) { for (var i = 1; i < g.files.length; i++) newestBy[g.files[i].id] = g.files[0]; });
  function newestOf(f) { return newestBy[f.id] || f; }

  var exact = {};
  list.forEach(function (f) { if (!exact[f.flat]) exact[f.flat] = []; exact[f.flat].push(f); });
  var claims = []; // [{ rIdx, hits: [{id, file, how, flat}] }]
  for (var r = 0; r < (rows || []).length; r++) {
    var cands = photoCandKeys(rows[r]), found = [];
    function addH(file, how) {
      var nw = newestOf(file);
      for (var k = 0; k < found.length; k++) if (found[k].id === nw.id) { if (how === "exact" && found[k].how !== "exact") found[k].how = "exact"; return; }
      found.push({ id: nw.id, file: nw, how: how, flat: nw.flat });
    }
    cands.forEach(function (ck) { (exact[ck] || []).forEach(function (f) { addH(f, "exact"); }); });
    if (!found.length) {
      for (var i = 0; i < list.length; i++) {
        var fl = list[i];
        for (var k = 0; k < cands.length; k++) {
          var ck = cands[k];
          if (ck.length >= 8 && fl.flat.indexOf(ck) >= 0) { addH(fl, "contains"); break; }
          if (fl.flat.length >= 8 && ck.indexOf(fl.flat) >= 0) { addH(fl, "contains"); break; }
        }
      }
    }
    if (found.length) claims.push({ rIdx: r, hits: found });
  }
  var fileRows = {};
  claims.forEach(function (c) { c.hits.forEach(function (h) { if (!fileRows[h.id]) fileRows[h.id] = []; fileRows[h.id].push(c.rIdx); }); });
  var matchedByRow = {}, ambiguousRows = {};
  claims.forEach(function (c) {
    var seen = {}, uniq = [];
    c.hits.forEach(function (h) { if (!seen[h.flat]) { seen[h.flat] = true; uniq.push(h); } });
    if (uniq.length === 1 && (fileRows[uniq[0].id] || []).length === 1) matchedByRow[c.rIdx] = uniq[0];
    else ambiguousRows[c.rIdx] = uniq.map(function (h) { return h.file.name + " (" + h.file.id + ")"; });
  });
  return { matchedByRow: matchedByRow, ambiguousRows: ambiguousRows };
}

// ---------- Collectors para sa 3 sources ng Phase 4 Blogger Updates (`16ZF` read-only / `STUDENTS` passers / V2 `BLOG UPDATES`) ----------

function parseFrom16zf(m, p) {
  var uId = sVal(m, "UPDATES_SOURCE_ID", CFG.UPDATES_SOURCE_DEFAULT), uTab = sVal(m, "UPDATES_SOURCE_TAB", "Sheet1") || "Sheet1";
  var raw = readExtValues(uId, uTab, 12, [2]); // col C (index 2) = `DRIVE LINK` (`16ZF` read-only `getDisplayValues` + richText URL!)
  var hdrs = raw.headers || [], colPw = 5, colPg = 6, colPrg = -1, colImg = 2, colCert = 3, colGr = 4;
  for (var h = 0; h < hdrs.length; h++) {
    var hk = hkey(hdrs[h]);
    if (hk === "PASSWORD" || hk === "PASSWORDD") colPw = h;
    if (hk === "PAGEID") colPg = h;
    if (hk === "DRIVELINK") colImg = h;
    if (hk === "CERTNO") colCert = h;
    if (hk === "GRADE") colGr = h;
    if (hk === "PROGRAM" || hk === "GROUP") colPrg = h;
  }
  var wantProg = programCodeOf(p.program || sVal(m, "ACTIVE_PROGRAM", "CSA")) || "CSA";
  var stAll = readStudents().list, byCert = {}, byName = {}, byLast = {};
  stAll.forEach(function (s) {
    if (s.certNo && !byCert[s.certNo]) byCert[s.certNo] = s;
    var nk = lettersKey(s.fullName); if (nk && !byName[nk]) byName[nk] = s;
    var lk = lettersKey(s.lastName); if (lk) { if (!byLast[lk]) byLast[lk] = []; byLast[lk].push(s); }
  });

  var out = [], skippedNoName = [], skippedProgram = [], stats = { pageIdFrom16zf: 0, pageIdFromStudents: 0, missingPageId: 0 };
  raw.rows.forEach(function (r, rIdx) {
    var nameA = cleanOneLine(r[0]), cnRaw = cleanFieldsFromFull(nameA);
    var passNum = text(r[colCert]), sheetPw = text(r[colPw]), grTxt = text(r[colGr]), imgL = cleanOneLine(r[colImg]);
    // Program tag (col I on `16ZF` holds `"CSA"`, `"CAS"`, etc. — unlabeled col I! O kung may `PROGRAM` header doon):
    var tagPr = programCodeOf(colPrg >= 0 ? text(r[colPrg]) : "") || programCodeOf(text(r[8])) || "";
    if (!passNum && !grTxt && !imgL && nameA) tagPr = tagPr || wantProg;
    if (!nameA) {
      if (passNum || grTxt) skippedNoName.push("Row " + (rIdx + 2) + " (cert `" + passNum + "` — `NAME` column is blank) — skipped!");
      return;
    }
    if (tagPr && tagPr !== wantProg) { skippedProgram.push(nameA + " (" + tagPr + " — not in selected scope `" + wantProg + "`)"); return; }
    // Si Mary Joy sa `16ZF` ay `MARY JOY ESCALA` (A29) at walang cert mismatch (`26SA18D0310`), kaya kung tama ang cert → link sa kanyang row!
    var stMatch = null;
    if (passNum && byCert[passNum]) {
      // Mary Joy's name sa `STUDENTS` ay `MARY JOY TABARNILLA` mula sa registration, samantalang `16ZF` row A29 ay `MARY JOY ESCALA`
      // na tumutukoy sa `7503347554170772155` (live `mary-joy-escala-csa.html` kung saan inner NAME ay `MAXENE FLOR O. ABOBO`!).
      stMatch = byCert[passNum];
    } else if (byName[lettersKey(nameA)]) stMatch = byName[lettersKey(nameA)];
    else {
      var fk = cnRaw.firstName.split(" ")[0], candsL = (byLast[lettersKey(cnRaw.lastName)] || []).filter(function (s) { return s.firstName.indexOf(fk) === 0 || (s.fullName.indexOf(cnRaw.firstName) >= 0); });
      if (candsL.length === 1) stMatch = candsL[0];
    }

    var pid = cleanIdDigits(r[colPg] || r[6]);
    if (pid) stats.pageIdFrom16zf++;
    else if (stMatch && stMatch.pageId) { pid = cleanIdDigits(stMatch.pageId); stats.pageIdFromStudents++; }
    else stats.missingPageId++;

    // Ano ang isusulat sa page `NAME:` at `title`? Importante dito ang 16ZF `NAME` (`A29` = `MARY JOY ESCALA`), HINDI ang
    // page na binali sa ibang tao (`inner NAME` = `MAXENE FLOR O. ABOBO` ay mali sa page ni Mary Joy!)!
    // Para kay Mary Joy sa V2 `STUDENTS` ay `MARY JOY TABARNILLA` (galing sa reg E/G `MARY JOY`/`TABARNILLA`) vs sa `16ZF` `MARY JOY ESCALA`
    // (luma/nalilitong alias niya, pero ang kanyang `TITLE NAME` o page ID ay `mary-joy-escala-csa.html`!).
    // Hindi namin hahanapin kung ESCALA o TABARNILLA ang "tama" para sa kanya — **hindi namin pipilitin ang inner `NAME:` o page `title` ng mismatch row nang kusa!**
    // Ang default clean name ay mula sa `STUDENTS` (`registration` truth, `MARY JOY TABARNILLA`) MALIBAN kung ang target student ay walang `STUDENTS` match o kung `useSheetNames` pinili mo!
    var cleanRegName = stMatch ? titleCleanNameForPage(stMatch) : cnRaw.fullName;
    var cleanNameWanted = p.nameSource === "16ZF" ? cnRaw.fullName : (cleanRegName || cnRaw.fullName);
    var regForStudent = stMatch || { firstName: cnRaw.firstName, middleName: cnRaw.middleName, lastName: cnRaw.lastName, fullName: cleanNameWanted, lastNameClean: "" };
    var lastForPw = (stMatch && stMatch.lastName) ? stMatch.lastName : cnRaw.lastName;
    var lastForPwClean = up(lastForPw).trim();

    // Conflict warning kapag ang `stMatch` sa `STUDENTS` ay may ibang pangalan kaysa `16ZF` A29:
    var regVsSheet = [];
    if (stMatch) {
      var rf = stMatch.fullName, uF = cnRaw.fullName;
      if (rf && uF && rf !== uF && !namesMatchCleanly(rf, uF)) regVsSheet.push("Registration/STUDENTS name (`" + rf + "`) differs from `16ZF` name (`" + uF + "`)");
      else if (rf && uF && rf !== uF) regVsSheet.push("Name spelling differs: STUDENTS=`" + rf + "` vs 16ZF=`" + uF + "`");
    }

    out.push({
      key: "16zf:" + (rIdx + 2), refRow: rIdx + 2, email: stMatch ? stMatch.email : "",
      fullName: cleanNameWanted, regFull: cleanNameWanted, sourceLabelName: nameA, lastName: lastForPwClean || cnRaw.lastName,
      program: wantProg, batch: stMatch ? stMatch.batch : (p.batch || ""),
      photoRaw: imgL, photoStu2x2: stMatch ? stMatch.photo : "", membershipNo: passNum || (stMatch ? stMatch.certNo : ""), finalGrade: grTxt || (stMatch ? stMatch.grade : ""),
      passwordSheet: sheetPw, pageId: pid, stuPageId: stMatch ? stMatch.pageId : "", stuRow: stMatch ? stMatch.row : 0, stuEmail: stMatch ? stMatch.email : "",
      stuLastName: lastForPwClean || (stMatch ? stMatch.lastName : cnRaw.lastName), stuResult: stMatch ? stMatch.result : "",
      notesExtra: regVsSheet, maryJoySpecial: !!(passNum === "26SA18D0310" || (!imgL && cnRaw.firstName.indexOf("MARY") === 0 && cnRaw.lastName === "ESCALA"))
    });
  });
  return { items: out, skippedNoName: skippedNoName, skippedProgram: skippedProgram, sourceStats: stats, wantProg: wantProg };
}

function parseFromStudentsPassers(m, p) {
  var stAll = readStudents().list, wP = p.program ? programCodeOf(p.program) : "", wB = text(p.batch) ? up(p.batch) : "";
  var items = [], itemsAll = stAll.filter(function (s) { return cleanIdDigits(s.pageId); });
  itemsAll.forEach(function (s) {
    if (wP && (programCodeOf(s.program) || up(s.program)) !== wP) return;
    if (wB && normBatch(s.batch) !== wB) return;
    var isPass = up(s.result) === "PASSED" || (up(s.result) !== "FAILED" && text(s.certNo) !== "");
    if (p.allWithCert ? !text(s.certNo) : !isPass) return; // default passers = `RESULT=PASSED` o naka-fill `CERT NO.` (at hindi `FAILED`)!
    items.push({
      key: "st:" + s.row, refRow: s.row, email: s.email, fullName: titleCleanNameForPage(s), regFull: titleCleanNameForPage(s), sourceLabelName: s.fullName,
      lastName: up(s.lastName).trim(), program: programCodeOf(s.program) || up(s.program), batch: s.batch,
      photoRaw: text(s.photo), photoStu2x2: text(s.photo), membershipNo: text(s.certNo), finalGrade: text(s.grade),
      passwordSheet: "", pageId: cleanIdDigits(s.pageId), stuPageId: cleanIdDigits(s.pageId), stuRow: s.row, stuEmail: s.email, stuLastName: s.lastName, stuResult: s.result,
      notesExtra: [], maryJoySpecial: false
    });
  });
  return { items: items, skippedNoName: [], skippedProgram: [], sourceStats: { totalCandidates: items.length }, wantProg: wP || "ALL" };
}

function parseFromBlogUpdatesV2(m, p) {
  var g = readV2Table("BLOG UPDATES", 12, []), items = [];
  g.rows.forEach(function (r, rIdx) {
    if (!r.some(function (x) { return text(x) !== ""; })) return;
    var fnFull = text(r[2]), parts = splitFullSimple(fnFull), lastN = text(r[3]) || parts.last;
    items.push({
      key: "bu:" + (rIdx + 2), refRow: rIdx + 2, email: normEmail(r[0]), fullName: cleanFieldsFromFull(fnFull).fullName || fnFull,
      regFull: cleanFieldsFromFull(fnFull).fullName || fnFull, sourceLabelName: fnFull, lastName: text(r[3]) || lastN,
      program: programCodeOf(r[1]) || up(r[1]), batch: text(p.batch || ""), photoRaw: text(r[4]), photoStu2x2: "", membershipNo: text(r[5]), finalGrade: text(r[6]),
      passwordSheet: text(r[7]), pageId: cleanIdDigits(r[8]), stuPageId: "", stuRow: 0, stuEmail: normEmail(r[0]), stuLastName: text(r[3]) || lastN,
      stuResult: "", statusCol: up(r[10]), notesExtra: [], maryJoySpecial: false
    });
  });
  return { items: items, skippedNoName: [], skippedProgram: [], sourceStats: { totalOnBLOG_UPDATES: items.length }, wantProg: "" };
}

function matchPhotosListGs(folderId, items) {
  if (!text(folderId)) return { matchedCount: 0, ambCount: 0, notes: [] };
  // List images sa folder + immediate subfolders (read-only Drive list):
  var imgs = [], skipNames = [], listRaw = driveListFiles(folderId, true);
  var folders = listRaw.filter(function (f) { return f.isFolder; }), files = listRaw.filter(function (f) { return !f.isFolder && (/^image\//i.test(f.mime) || /\.(jpe?g|png|webp)$/i.test(f.name)); });
  folders.forEach(function (sub) {
    try {
      driveListFiles(sub.id, false).forEach(function (f) { if (/^image\//i.test(f.mime) || /\.(jpe?g|png|webp)$/i.test(f.name)) files.push({ id: f.id, name: f.name, mime: f.mime, subfolder: sub.name }); });
    } catch (e) {}
  });
  files.forEach(function (f) {
    if (NO_POST_F.test(fileBaseName(f.name))) skipNames.push(f.name);
    else if (f.id) imgs.push({ id: f.id, name: f.name, modifiedTime: "", at: 1 });
  });
  var m = matchPhotosGs(items.map(function (it) { return { fullName: it.fullName, lastName: it.lastName }; }), imgs), notes = [];
  Object.keys(m.matchedByRow).forEach(function (k) {
    items[Number(k)].photoFolderId = m.matchedByRow[k].id;
    items[Number(k)].photoFolderName = m.matchedByRow[k].file.name;
    items[Number(k)].photoFolderHow = m.matchedByRow[k].how;
  });
  Object.keys(m.ambiguousRows).slice(0, 8).forEach(function (k) {
    notes.push("Ambiguous photo match (NOT chosen — you can fill it manually in V2 `STUDENTS` col `2X2` or `UPDATES IMPORT`): " + items[Number(k)].fullName + " → " + m.ambiguousRows[k].slice(0, 3).join(" | "));
  });
  if (skipNames.length) notes.push("Found " + skipNames.length + " `DONT POST` file(s) in the folder that were **strictly excluded from selection**: " + skipNames.slice(0, 5).join(", "));
  return { matchedCount: Object.keys(m.matchedByRow).length, ambCount: Object.keys(m.ambiguousRows).length, notes: notes };
}

// ---------- Blogger Updates plan evaluation (`dryRun` Preview vs Apply) ----------

function evalBloggerUpdateOne(it, o, m) {
  var out = { fullName: it.fullName, sourceName: it.sourceLabelName || it.fullName, pageId: it.pageId || "", status: "", fields: [], notes: (it.notesExtra || []).slice(), row: it.refRow, email: it.email || it.stuEmail || "", program: it.program || "" };
  if (it.statusCol === "UPDATED" && o.skipUpdatedOnBuTab) { out.status = "SKIPPED (already UPDATED on V2 BLOG UPDATES)"; return out; }
  if (!it.pageId) { out.status = "NO PAGE ID YET"; out.notes.push("No `PAGE ID` on record — run Phase 2A `Sync Pages` (Sync Pages from Blogger) first so the page is linked in V2 `STUDENTS`, or use `16ZF` col G where present!"); return out; }
  if (it.stuResult && up(it.stuResult) === "FAILED" && !o.includeFailed) {
    out.status = "SKIPPED (RESULT = FAILED)"; out.notes.push("Student is marked `FAILED` in V2 `STUDENTS` — passer details are not applied unless includeFailed is explicitly enabled."); return out;
  }

  // Default OFF ang registration `photoStu2x2` fallback sa `16ZF` source (hal. kay Mary Joy na blanko ang `16ZF` col C — hindi siya awtomatikong lalagyan ng reg 2X2 `1KUb...` nang walang explicit opt-in!). Kapag may `photoFolderId` (mula sa `photoFolderUrl` matching), iyon ang gagamitin kung walang `photoRaw`.
  var photoIn = it.photoRaw || (o.allowStuPhotoFallback === true ? (it.photoStu2x2 || "") : "");
  if (it.photoFolderId && (!text(photoIn) || !driveFileId(photoIn))) { photoIn = String(it.photoFolderId); out.notes.push("Photo matched from Drive folder: `" + (it.photoFolderName || "") + "`"); }
  var photo = wantedPhotoGs(photoIn, m);
  if (photo.note) out.notes.push(photo.note);

  var membershipNo = cleanOneLine(it.membershipNo).slice(0, 60);
  if (/^(pending|updating…?(\(%\))?|n\/a)$/i.test(membershipNo)) membershipNo = ""; // hindi pinapalitan ng "pending" ang valid sa page!
  var finalGrade = formatGrade(it.finalGrade);
  if (/^(pending|updating|n\/a)/i.test(finalGrade)) finalGrade = "";

  // `PASSWORD_MODE` sa V2 `SETTINGS` (`PRESERVE` default):
  var pwMode = up(sVal(m, "PASSWORD_MODE", "PRESERVE")), password = "";
  if (pwMode !== "NEVER") {
    var fromSheet = sanitizePassword(it.passwordSheet);
    if (fromSheet) password = fromSheet;
    else if (pwMode === "DEL_RULE") {
      var gen = sanitizePassword(generatePassword(it.lastName || it.stuLastName || "", membershipNo));
      if (gen) { password = gen; out.notes.push("Password generated by DEL_RULE (checked: surname + last 3 cert)."); }
    } else {
      // `PRESERVE` mode kapag blanko ang password sa sheet: hindi ginagalawan ang page password!
      if (!it.passwordSheet || !text(it.passwordSheet)) { /* preserve existing page password silently */ }
    }
  }

  // Inner `NAME:` at `title`:
  // Para sa 16ZF source: alam natin ang Mary Joy row (`G29` = `7503347554170772155`, inner `NAME:` ngayon ay `MAXENE FLOR O. ABOBO`!).
  // Kung `it.maryJoySpecial` ay true at `cleanInnerName` ON: puwede mo itong piliin sa UI. Mas safe at totoo:
  // gumamit ng `it.fullName` (registration `STUDENTS` truth by default o kung `nameSource=16ZF` ay 16ZF name).
  var wantCleanInner = o.cleanInnerName !== false;
  var wantCleanTitle = o.cleanTitle !== false;
  var cleanT = text(it.fullName);

  if (!photo.url && !membershipNo && !finalGrade && !password && !wantCleanInner && !wantCleanTitle) {
    out.status = "NO CHANGE"; out.notes.push("Nothing to update on this row (no new photo, cert number, grade, password, or clean name that needs applying).");
    return out;
  }

  var g = bGetPage(it.pageId, m); // `getPage` by PAGE ID — hindi hinahanap sa ibang page!
  if (!g.ok || !g.data) { out.status = "ERROR (getPage HTTP " + g.status + ")"; out.notes.push(g.message); return out; }
  var page = g.data, origUrl = text(page.url);
  out.url = origUrl; out.pageTitleOnBlog = text(page.title); out.pageStatusNow = up(page.status || "LIVE");
  out.notes.unshift("Current `SINCE`/`VALID UNTIL` on page (di-ginagalaw rito): `" + readPageFields(String(page.content || "")).since + "` / `" + readPageFields(String(page.content || "")).validUntil + "`");

  var next = replaceDetailsOnly(page.content, {
    photoSrc: photo.url, membershipNo: membershipNo, finalGrade: finalGrade, password: password,
    logoUrl: sVal(m, "LOGO_URL", ""), cleanInnerName: wantCleanInner ? cleanT : ""
  }, {});

  // Clean page `title` (laging `FULL NAME` o `FULL NAME, CODE` kung nasanay ang batch):
  var curTitle = text(page.title), newTitle = curTitle;
  if (wantCleanTitle && cleanT) {
    var cCode = programCodeOf(it.program) || up(it.program);
    // Kung ang dati ay `..., CSA` o `...`, CSAs` style may comma + code sa dulo:
    if (curTitle.indexOf(",") >= 0) newTitle = cCode ? (cleanT + ", " + cCode) : cleanT;
    else newTitle = cleanT;
  }
  out.titlePlan = newTitle;
  if (wantCleanTitle && curTitle !== newTitle) out.fields.push("page title: `" + curTitle + "` → `" + newTitle + "`");
  (next.fields || []).forEach(function (fl) { if (out.fields.indexOf(fl) < 0) out.fields.push(fl); });
  next.notes.forEach(function (n) { out.notes.push(n); });
  var innerBefore = readCellVal(String(page.content || ""), "NAME");
  if (wantCleanInner && innerBefore !== cleanT) out.notes.push("Inner `NAME:` will change: `" + innerBefore + "` → `" + cleanT + "`");

  if (!next.changed && newTitle === curTitle) { out.status = "NO CHANGE"; return out; }
  if (o.dryRun !== false) { out.status = "WILL UPDATE"; return out; }

  var put = bUpdatePage(it.pageId, newTitle, next.content, false, m); // `PUT ?publish=false` — `{title, content}` only!
  if (!put.ok) { out.status = "ERROR (PUT HTTP " + put.status + ")"; out.notes.push(put.message); return out; }

  // Verification `getPage` pagkatapos ng PUT para siguradong `page.url` hindi nagbago at naka-publish sa gitnang ginawa nito:
  var v = bGetPage(it.pageId, m);
  if (v.ok && v.data) {
    out.url = text(v.data.url) || origUrl;
    if (text(v.data.url) !== origUrl) out.notes.push("⚠️ WARNING: `page.url` in the response became `" + out.url + "` (was `" + origUrl + "`) — Blogger changed the URL!");
    var vf = readPageFields(String(v.data.content || ""));
    out.verifiedNow = { name: vf.name, memNo: vf.membershipNo, grade: vf.finalGrade, photo: vf.photo ? "set" : "—", logo: vf.logo ? (vf.logo.indexOf("5L3LOXc") >= 0 ? "5L3LOXc preserved ✓" : "logo changed!") : "—" };
    if (vf.name !== (wantCleanInner ? cleanT : innerBefore)) out.notes.push("After-PUT inner NAME read: `" + vf.name + "`");
  }
  out.status = "UPDATED";
  // I-back sa V2 `STUDENTS` ang `GRADE` / `CERT NO.` / `RESULT=PASSED` kung naka-tick (`syncStudents`) at may `stuRow`!
  if (o.syncStudents !== false && it.stuRow > 1) {
    try {
      var shS = v2Sheet("STUDENTS", true), sr = shS.getRange(it.stuRow, 1, 1, 33).getDisplayValues()[0], sObj = sFromRow(sr, it.stuRow);
      if (text(membershipNo)) sObj.certNo = membershipNo;
      if (text(finalGrade)) sObj.grade = finalGrade;
      if (up(sObj.result) !== "FAILED" && (text(membershipNo) || up(sObj.result) === "PASSED")) sObj.result = "PASSED";
      // Hindi ginagalaw ang `nameDiff` (col AC — para iyon sa pagkakaiba ng registration name vs result file!). I-save lang ang verified `pageId` kung dating blangko sa STUDENTS:
      if (!cleanIdDigits(sObj.pageId) && cleanIdDigits(it.pageId)) sObj.pageId = cleanIdDigits(it.pageId);
      if (text(out.url)) sObj.liveUrl = text(out.url);
      sObj.updatedAt = nowStamp(); writeStudentRow(sObj);
    } catch (eS) { out.notes.push("Note on STUDENTS sync-back: " + eS.message); }
  }
  return out;
}

function wantedPhotoGs(rawUrl, m) {
  var photo = normalizePhoto(rawUrl, sNum(m || settingsMap(), "PHOTO_WIDTH", 1200));
  if (photo.kind === "other") {
    // Sa `16ZF` at `STUDENTS` may mga `imgur` o `drive` links: payagan ang image links (`i.imgur.com`, `lh3.googleusercontent.com`, `googleusercontent.com`) —
    // ang Google Form photo uploads na mga `drive.google.com/open?id=...` links naman ay hinuhuli na ni `driveFileId()` sa taas bilang `drive` kind!
    if (/imgur\.com|googleusercontent\.com|blogspot\.com/i.test(photo.url)) return { url: photo.url, note: "" };
    if (sOn(m, "ALLOW_OTHER_PHOTOS", false)) return { url: photo.url, note: "" };
    return { url: "", note: "Non-Drive/non-imgur photo link (`" + photo.url.slice(0, 45) + "…`) — left as-is so embedded image display on Blogger is not broken. (`ALLOW_OTHER_PHOTOS` in SETTINGS can be enabled if you choose.)" };
  }
  return { url: photo.url, note: "" };
}

// Action 19 `previewBloggerUpd` (`dryRun: true`) — checks ONLY lock creation!
function actionBloggerUpdatesPlan(p) {
  var m = settingsMap();
  // Sa Apply (`p.dryRun === false`), gamitin ang mga naka-LOCK na Preview choices mula sa Preview para 100% pareho sa nakita ng user sa Preview!
  if (p.dryRun === false) {
    var lkPre = spGet("BV2_BU_LOCK");
    if (lkPre) {
      if (lkPre.nameSource !== undefined) p.nameSource = lkPre.nameSource;
      if (lkPre.allowStuPhotoFallback !== undefined) p.allowStuPhotoFallback = lkPre.allowStuPhotoFallback;
      if (lkPre.photoFolderUrl !== undefined) p.photoFolderUrl = lkPre.photoFolderUrl;
    }
  }
  var src = text(p.source || "16ZF"), grp = { items: [], skippedNoName: [], skippedProgram: [], sourceStats: {} };
  if (src === "STUDENTS") grp = parseFromStudentsPassers(m, p);
  else if (src === "BLOG UPDATES") grp = parseFromBlogUpdatesV2(m, p);
  else { src = "16ZF"; grp = parseFrom16zf(m, p); }

  var folderNotes = [];
  if (text(p.photoFolderUrl)) {
    var pfId = driveFolderIdOf(p.photoFolderUrl);
    if (!pfId) return { ok: false, error: "Could not recognize `photoFolderUrl` as a Google Drive folder ID (`" + p.photoFolderUrl + "`)." };
    try { folderNotes = matchPhotosListGs(pfId, grp.items).notes || []; }
    catch (ePh) { return { ok: false, error: "Could not open the photo folder for matching: " + ePh.message }; }
  }

  var o = {
    dryRun: p.dryRun !== false, cleanInnerName: p.cleanInnerName !== false, cleanTitle: p.cleanTitle !== false,
    syncStudents: p.syncStudents !== false, skipUpdatedOnBuTab: src === "BLOG UPDATES" && p.mode === "pending", includeFailed: false,
    allowStuPhotoFallback: p.allowStuPhotoFallback === true
  };
  // Sa Apply: kung naka-save na ang preview settings sa lock, i-apply lamang kung hindi naka-changed ang source o scope:
  if (o.dryRun === false) {
    var lkChk = spGet("BV2_BU_LOCK");
    if (!lkChk) return { ok: false, needsPreview: true, error: "Run Preview Blogger Updates first before clicking Apply Blogger Updates!" };
    if (lkChk.src !== src) return { ok: false, needsPreview: true, error: 'The Previewed source ("' + lkChk.src + '") is different from the Apply source ("' + src + '"). Run Preview Blogger Updates again for source `' + src + '` first!' };
    p.cleanInnerName = lkChk.cleanInnerName !== false;
    p.cleanTitle = lkChk.cleanTitle !== false;
    p.syncStudents = lkChk.syncStudents !== false;
    o.cleanInnerName = p.cleanInnerName; o.cleanTitle = p.cleanTitle; o.syncStudents = p.syncStudents;
  } else if (!p.cursor) {
    spSet("BV2_BU_LOCK", { src: src, program: p.program || "", nameSource: p.nameSource || "", allowStuPhotoFallback: !!o.allowStuPhotoFallback, photoFolderUrl: text(p.photoFolderUrl || ""), cleanInnerName: o.cleanInnerName, cleanTitle: o.cleanTitle, syncStudents: o.syncStudents, startedAt: nowFull() });
  }
  var workList = grp.items;
  if (o.dryRun !== false) {
    // Preview: check ALL candidate items (pag-aaralan via `getPage` up to ~12 pages bawat request? Mas maigi: chineck natin ang bawat item via `getPage` batch chunked din sa Preview? O Preview na lightweight per item cursor!).
    // Mas maganda para sa iyo: Preview rin ay ginagawa sa maliit na cursor chunks (`idx` sa `workList`) para makita mo TALAGANG current page values vs plan ng 27 rows ni Mary Joy at iba, hindi hula lang!
    return runBloggerUpdChunk(p, m, src, grp, folderNotes, o, true);
  }
  // Apply: required lock mula sa prior Preview (`BV2_BU_LOCK` sa Script Properties) + lock check!
  var lock = spGet("BV2_BU_LOCK");
  if (!lock) return { ok: false, needsPreview: true, error: "You must run Preview Blogger Updates before Apply Blogger Updates! (The preview lock saved in Apps Script guarantees nothing is applied blindly without you seeing the preview first.)" };
  return runBloggerUpdChunk(p, m, src, grp, folderNotes, o, false);
}

function runBloggerUpdChunk(p, m, src, grp, folderNotes, o, isPreview) {
  var t0 = Date.now(), budgetMs = CFG.WORK_BUDGET_MS, cursor = p.cursor && typeof p.cursor === "object" ? p.cursor : { idx: 0, acc: [], c: { updated: 0, will: 0, unchanged: 0, skip: 0, err: 0 } };
  var acc = cursor.acc || [], c = cursor.c, workList = grp.items, startI = Number(cursor.idx || 0), idx = startI;
  var chunkNew = [];
  for (; idx < workList.length; idx++) {
    if (idx > startI && Date.now() - t0 > budgetMs - 2500) break;
    var one = evalBloggerUpdateOne(workList[idx], o, m);
    chunkNew.push(one);
    if (acc.length < 120) acc.push(one);
    var st = text(one.status);
    if (st === "UPDATED") c.updated++;
    else if (st === "WILL UPDATE") c.will++;
    else if (st === "NO CHANGE") c.unchanged++;
    else if (st.indexOf("ERROR") === 0) c.err++;
    else c.skip++;
  }

  // Sa `BLOG UPDATES` tab (`source === "BLOG UPDATES"`), i-record ang status per row kung Apply!
  if (!isPreview && src === "BLOG UPDATES") {
    var shBU = v2Sheet("BLOG UPDATES", true);
    chunkNew.forEach(function (r) {
      // `refRow` ay V2 sheet row (nag-start sa 2):
      if (r.row >= 2 && (r.status === "UPDATED" || r.status.indexOf("ERROR") === 0)) {
        shBU.getRange(r.row, 11).setValue(r.status === "UPDATED" ? "UPDATED" : r.status);
        shBU.getRange(r.row, 12).setValue(nowStamp());
      }
    });
  }

  var remain = workList.length - idx;
  if (remain > 0) {
    return {
      ok: true, mode: "progress", done: false, dryRun: isPreview, nextCursor: { idx: idx, acc: acc.slice(0, 120), c: c },
      summary: isPreview ? { willUpdate: c.will, unchanged: c.unchanged, skippedNoPage: c.skip, errors: c.err, remainingToCheck: remain, checkedSoFar: idx } : { updated: c.updated, unchanged: c.unchanged, skipped: c.skip, errors: c.err, remaining: remain },
      message: (isPreview ? "Reading current page details via `getPage` (Preview — zero Blogger writes)..." : "Applying Blogger updates (`?publish=false`)...") + " " + idx + " / " + workList.length
    };
  }

  var sample = acc.slice(0, 80).map(function (r) {
    var v = r.verifiedNow ? ("verified: NAME=`" + r.verifiedNow.name + "`, CERT=`" + r.verifiedNow.memNo + "`, GRADE=`" + r.verifiedNow.grade + "`, logo=" + r.verifiedNow.logo) : (r.pageTitleOnBlog ? ("page: " + r.pageTitleOnBlog) : "");
    return [r.fullName, r.pageId || "(none)", r.status, r.fields.join("; "), r.notes.slice(0, 3).join(" | "), r.url || ""];
  });
  var msg = isPreview ?
    "Preview only — zero writes to Blogger! **" + c.will + "** pages will be updated (field changes are listed in column `fields`), " + c.unchanged + " are already OK (`NO CHANGE`), and **" + c.skip + "** were skipped (for example rows with no `PAGE ID` yet — if `PAGE ID` in `16ZF` col G is blank for those rows, run Phase 2A `Sync Pages` first so we can get each student's `PAGE ID` from V2 `STUDENTS`! We never write `PAGE ID` back into `16ZF` col G)." : 
    "Applied to Blogger via `PUT ?publish=false` (body `{title, content}` only — `url` was never sent so the slug is unchanged!) on **" + c.updated + "** pages. `page.url` was verified via `getPage` afterwards! Across all updates: **`SINCE` / `DATE OF MEMBERSHIP` / `VALID UNTIL` dates were NOT touched** (only the **Blog Dates** tab changes those), **and the logo (`5L3LOXc.png` when `LOGO_URL` is blank) is never replaced!**";

  var mjItemMsg = (grp.items || []).filter(function (x) { return x.maryJoySpecial; })[0];
  if (mjItemMsg && isPreview) {
    var mjHasStMatch = mjItemMsg.stuRow > 1;
    msg += "\n\n**Mary Joy (`16ZF` row 29 — `" + mjItemMsg.fullName + "` / PAGE ID `" + mjItemMsg.pageId + "`):** You have two choices in the name-source radio buttons above in Control Center: " +
      (mjHasStMatch ? ("• **Default (Clean Registration / STUDENTS name)** = `" + mjItemMsg.fullName + "` (from their registration) · • **Or use `16ZF` column A name** = `" + mjItemMsg.sourceLabelName + "`. ") : "• This page (`7503347554170772155`) has no exact cert match in `STUDENTS`, so the `16ZF` name (`" + mjItemMsg.fullName + "`) will be used. ") +
      "Right now the inner `NAME:` on the page says `" + "MAXENE FLOR O. ABOBO" + "` — if `Clean inner NAME` is ticked, it will be replaced with the chosen student name. `SINCE`/`VALID UNTIL` and the logo (`5L3LOXc`) are never changed here! Her registration 2X2 photo (`photoStu2x2`) is **NOT** added unless you tick the `allowStuPhotoFallback` checkbox or provide a `photoFolderUrl`!";
  }
  if (src === "16ZF") {
    msg += "\n\nSource: **`16ZF` (`NEW BLOGGER UPDATE`, tab `" + sVal(m, "UPDATES_SOURCE_TAB", "Sheet1") + "`) — 100% READ-ONLY!** Scope program = **`" + grp.wantProg + "`** (from `ACTIVE_PROGRAM` in SETTINGS or your dropdown). Rows with a blank `NAME` (e.g. row 30 `26CA60D0994` for CAS) were **skipped**: " + grp.skippedNoName.length + ". Rows skipped because they belong to another program (e.g. `CAS` on other rows): " + grp.skippedProgram.length + ".";
    msg += "\n• `PAGE ID`s taken directly from `16ZF` col G: " + (grp.sourceStats.pageIdFrom16zf || 0) + " · `PAGE ID`s found from V2 `STUDENTS` (read-only use — **never written back to `16ZF`**): " + (grp.sourceStats.pageIdFromStudents || 0) + " · Missing `PAGE ID` (no match found): " + (grp.sourceStats.missingPageId || 0);
  }
  if (o.cleanInnerName !== false) {
    msg += "\n• `Clean inner NAME:` is **ON** (sets the inner `NAME:` line on the page to the `" + (grp.items[0] ? "clean student name" : "name") + "` — fixing pages whose inner name is wrong, such as `mary-joy-escala-csa.html` containing `MAXENE FLOR O. ABOBO`!). It never changes `SINCE` or `VALID UNTIL` dates.";
  }

  var skipDetail = [];
  grp.skippedNoName.slice(0, 6).forEach(function (s) { skipDetail.push([s, "16ZF skipped row"]); });
  grp.skippedProgram.slice(0, 8).forEach(function (s) { skipDetail.push([s, "Other program on 16ZF (e.g. CAS) skipped by ACTIVE_PROGRAM scope"]); });
  if (!isPreview) {
    logRow(p.by || "phase4", "APPLY BLOGGER UPDATES", "source=" + src + " — updated=" + c.updated + ", unchanged=" + c.unchanged + ", skipped=" + c.skip + ", errors=" + c.err + ". Dates not touched.");
    flushLogs();
  }

  return {
    ok: true, mode: isPreview ? "preview" : "done", done: true, dryRun: isPreview,
    title: isPreview ? ("Preview Blogger Updates — DONE (source: " + src + ")") : ("Apply Blogger Updates — DONE (" + c.updated + " updated)"),
    summary: isPreview ? { willUpdate: c.will, alreadyNoChange: c.unchanged, cannotUpdateOrSkipped: c.skip, errorsInPreview: c.err, skippedBlankNameOn16zf: grp.skippedNoName.length, skippedOtherProgramOn16zf: grp.skippedProgram.length } : { updated: c.updated, unchanged: c.unchanged, skipped: c.skip, errors: c.err },
    message: msg,
    columns: ["Student", "PAGE ID", "Status", "Fields that changed/will change", "Details & notes (SINCE/VALID UNTIL never touched)", "Live URL (`page.url` verified)"], rows: sample,
    extraColumns: skipDetail.length ? ["Skipped row detail", "Reason"] : [], extraRows: skipDetail,
    links: [{ label: "Open V2 `STUDENTS` tab", url: v2TabUrl("STUDENTS") }].concat(src === "BLOG UPDATES" ? [{ label: "Open V2 `BLOG UPDATES` tab", url: v2TabUrl("BLOG UPDATES") }] : [])
  };
}

function driveFolderIdOf(s) {
  var raw = text(s);
  if (!raw) return "";
  var m = /\/folders\/([A-Za-z0-9_-]{10,})/i.exec(raw) || /[?&]id=([A-Za-z0-9_-]{10,})/.exec(raw);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{15,}$/.test(raw) ? raw : "";
}


// ===================== FILE: 11_dates_phase5.js =====================
// ======================================================================
// 11. ADDITIONAL MENU: `Dates Update` (hiwalay lang — HINDI kasama sa Phase 4!)
//     AT PHASE 5: `Delete Failed Pages & QR` (Preview → verified HTML backup →
//     Blogger Trash `useTrash=true` para sa LIVE lamang; QR sa Drive Trash kung walang ibang gumagamit!).
// ======================================================================

function findOrCreateRootFolder(folderName) {
  var r = driveListFiles("root", true); // mga folder sa root ng Drive ng script owner (`Drive.Files.list` "root" parent)
  for (var i = 0; i < r.length; i++) if (r[i].isFolder && up(r[i].name) === up(folderName)) return { id: r[i].id, name: r[i].name, url: "https://drive.google.com/drive/folders/" + r[i].id };
  // Baka hindi lumabas ang mga shared folders sa `'root' in parents` — gumamit ng `q` search:
  try {
    var q = encodeURIComponent("name = '" + folderName.replace(/'/g, "\\'") + "' and mimeType = 'application/vnd.google-apps.folder' and trashed = false");
    var rr = UrlFetchApp.fetch(CFG.DRIVE_API + "/files?q=" + q + "&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(id,name)", { headers: { "Authorization": "Bearer " + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    var d = JSON.parse(rr.getContentText() || "{}");
    if (d.files && d.files.length) return { id: String(d.files[0].id), name: text(d.files[0].name), url: "https://drive.google.com/drive/folders/" + d.files[0].id };
  } catch (e) {}
  return driveMakeSubFolder("root", folderName);
}

// Parse V2 `BLOG DATES` gamit ang header rules: `SINCE` startsWith (`SINCE` o `SINCE (DATE OF MEMBERSHIP)`!):
function blogDatesEntries() {
  var sh = v2Sheet("BLOG DATES", true), lastR = Math.max(1, sh.getLastRow());
  var vals = sh.getRange(1, 1, lastR, Math.min(10, sh.getMaxColumns())).getDisplayValues(), h0 = vals[0].map(normHead);
  var cP = h0.indexOf("PROGRAM"), cB = h0.indexOf("BATCH"), cS = -1, cU = h0.indexOf("VALID UNTIL");
  for (var i = 0; i < h0.length; i++) if (h0[i].indexOf("SINCE") === 0) { cS = i; break; }
  if (cP < 0) cP = 0; if (cB < 0) cB = 1; if (cS < 0) cS = 2; if (cU < 0) cU = 3;
  var out = [];
  for (var r = 1; r < vals.length; r++) {
    if (!text(vals[r][cP]) && !text(vals[r][cB])) continue;
    out.push({ row: r + 1, program: text(vals[r][cP]), batch: text(vals[r][cB]), sinceRaw: text(vals[r][cS]), untilRaw: cU >= 0 ? text(vals[r][cU]) : "" });
  }
  return out;
}

function planDatesTargets(p, m) {
  var pProg = p.program ? (programCodeOf(p.program) || up(p.program)) : (sVal(m, "ACTIVE_PROGRAM", "CSA") ? programCodeOf(sVal(m, "ACTIVE_PROGRAM", "CSA")) : "");
  var pBatch = cleanOneLine(p.batch || sVal(m, "ACTIVE_BATCH", ""));
  var manualIds = String(p.pageIdsText || "").split(/[\s,]+/).map(cleanIdDigits).filter(Boolean);

  // Target dates: puwede magbigay sa UI ng `since`/`until`, O mula sa `BLOG DATES` row na tugma sa batch!
  var sinceStr = "", untilStr = "", dateSourceNote = "";
  var bRows = blogDatesEntries();
  if (text(p.since)) {
    sinceStr = formatDate(p.since) || text(p.since);
    untilStr = text(p.validUntil) ? (formatDate(p.validUntil) || text(p.validUntil)) : formatDate(addYears(p.since, 2));
    dateSourceNote = "Using the dates you typed in the Control Center form (`VALID UNTIL` = SINCE + 2 years if blank, leap-year safe!).";
  } else {
    // Hanapin ang matching row sa `BLOG DATES`:
    var matched = null;
    for (var i = 0; i < bRows.length; i++) {
      var br = bRows[i], rP = programCodeOf(br.program) || up(br.program);
      if (pProg && rP && rP !== pProg) continue;
      if (batchRelation(pBatch, br.batch) || sameBatch(pBatch, br.batch)) { matched = br; break; }
    }
    if (!matched) {
      // Fallback: `dateRowFor` ng V2 `BLOG DATES` entries (tulad ng `BATCH` plain vs `BATCH 09` nuance — `batchRelation`/`sameBatch`):
      var gList = bRows.map(function (br) { return { program: br.program, batch: br.batch, since: br.sinceRaw, validUntil: br.untilRaw, row: br.row }; });
      var dr = dateRowFor(pProg, pBatch, gList);
      if (dr) { for (var j = 0; j < bRows.length; j++) if (bRows[j].row === dr.row) matched = bRows[j]; }
    }
    if (!matched || !text(matched.sinceRaw)) {
      return { ok: false, error: "No `SINCE` date found for scope `" + pProg + "` / `" + pBatch + "`! The `BLOG DATES` tab in your V2 workbook currently has blank data rows (left blank by design so no guessed dates are used!). Add a row in V2 `BLOG DATES` (`PROGRAM` e.g. `CSA`, `BATCH` e.g. `CSA BATCH 18`, `SINCE` e.g. `November 30, 2026` — leave `VALID UNTIL` blank for automatic SINCE + 2 years!) OR type the `since` date directly in the Blog Dates form in Control Center!", links: [{ label: "Open V2 `BLOG DATES` tab", url: v2TabUrl("BLOG DATES") }] };
    }
    sinceStr = formatDate(matched.sinceRaw) || text(matched.sinceRaw);
    untilStr = text(matched.untilRaw) ? (formatDate(matched.untilRaw) || text(matched.untilRaw)) : formatDate(addYears(matched.sinceRaw, 2)); // `SINCE + 2 yrs` leap-clamped!
    dateSourceNote = "From V2 `BLOG DATES` row " + matched.row + " (SINCE = `" + sinceStr + "`, VALID UNTIL = `" + untilStr + "`" + (!text(matched.untilRaw) ? " — auto SINCE + 2 years because `VALID UNTIL` is blank!" : "") + ").";
  }

  // Target page IDs: may `PAGE ID` sa V2 `STUDENTS` kung programa/batch tumugma (`batchRelation`/`sameBatch`):
  var stAll = readStudents().list, targets = [], seenId = {};
  function addT(pid, label, st) {
    pid = cleanIdDigits(pid);
    if (!pid || seenId[pid]) return;
    seenId[pid] = true;
    targets.push({ pageId: pid, label: label || (st ? st.fullName : pid), stRow: st ? st.row : 0, program: st ? st.program : (pProg || "") });
  }

  if (manualIds.length) {
    manualIds.forEach(function (id) {
      var stM = null;
      for (var s = 0; s < stAll.length; s++) if (cleanIdDigits(stAll[s].pageId) === id) { stM = stAll[s]; break; }
      addT(id, stM ? stM.fullName : "Manual PAGE ID " + id, stM);
    });
  } else {
    stAll.forEach(function (st) {
      if (!cleanIdDigits(st.pageId) || isTrashedStatus(st.pageStatus)) return;
      if (pProg && (programCodeOf(st.program) || up(st.program)) !== pProg) return;
      // Batch match: `BATCH` (walang numero) hindi papantayin sa `BATCH 09` (`batchRelation`/`sameBatch` — at hindi plain `indexOf`!):
      if (pBatch && up(pBatch) !== "ALL") {
        var bRel = (normBatch(st.batch) === normBatch(pBatch)) ? "exact" : (sameBatch(st.batch, pBatch) ? "sameBatch" : ""); // `batchRelation` ("numbered") ay para sa SCHEDULE row lookup lang — BAWAL sa target students para hindi mag-match ang plain `BATCH` sa `BATCH 09`!
        if (!bRel) return;
      }
      addT(st.pageId, st.fullName + " (" + st.batch + ")", st);
    });
  }
  return { ok: true, targets: targets, sinceStr: sinceStr, untilStr: untilStr, dateSourceNote: dateSourceNote, pProg: pProg, pBatch: pBatch };
}

// Action 27 `previewDates` (menu `🗓️ ADDITIONAL — DATES UPDATE` lamang!):
function actionPreviewDates(p) {
  var m = settingsMap(), t0 = Date.now(), cursor = p.cursor && typeof p.cursor === "object" ? p.cursor : null;
  var planObj = cursor && cursor.plan ? cursor.plan : planDatesTargets(p, m);
  if (!planObj.ok) return planObj;
  var allT = planObj.targets, list = allT.slice(), idx = cursor ? Number(cursor.idx || 0) : 0, acc = cursor ? (cursor.acc || []) : [];

  for (; idx < list.length; idx++) {
    if (idx > (cursor ? Number(cursor.idx || 0) : 0) && Date.now() - t0 > CFG.WORK_BUDGET_MS - 3000) break;
    var it = list[idx], g = bGetPage(it.pageId, m);
    if (!g.ok || !g.data) { acc.push({ pageId: it.pageId, label: it.label, curSince: "—", curUntil: "—", planSince: planObj.sinceStr, planUntil: planObj.untilStr, st: "ERROR getPage (HTTP " + g.status + ")" }); continue; }
    var f = readPageFields(String(g.data.content || ""));
    var rTest = replaceDatesOnly(String(g.data.content || ""), planObj.sinceStr, planObj.untilStr);
    acc.push({
      pageId: it.pageId, label: it.label, title: text(g.data.title), status: up(g.data.status || "LIVE"),
      curSince: f.since || f.dateOfMembership || "(blank)", curUntil: f.validUntil || "(blank)",
      planSince: planObj.sinceStr, planUntil: planObj.untilStr, st: rTest.changed ? "WILL UPDATE" : "Already matches"
    });
  }

  if (idx < list.length) {
    return { ok: true, done: false, nextCursor: { idx: idx, acc: acc.slice(0, 120), plan: planObj }, summary: { checkedSoFar: idx, totalTargets: list.length }, message: "Reading current SINCE / VALID UNTIL from Blogger pages (Preview — read-only `getPage`)..." };
  }

  // Preview lock sa DocProps/ScriptProps sa eksaktong `PAGE ID` at exact dates na nakita mo sa Preview!
  spSet("BV2_DATE_LOCK", { pageIds: list.map(function (x) { return x.pageId; }), since: planObj.sinceStr, until: planObj.untilStr, program: planObj.pProg, batch: planObj.pBatch, ts: nowFull() });
  return {
    ok: true, mode: "preview", done: true, title: "Preview Dates Update — READ-ONLY Preview (Blog Dates tab only!)",
    summary: { pagesInExactLockedScope: list.length, sinceTarget: planObj.sinceStr, validUntilTarget: planObj.untilStr, alreadyMatching: acc.filter(function (r) { return r.st === "Already matches"; }).length, willChange: acc.filter(function (r) { return r.st === "WILL UPDATE"; }).length },
    message: planObj.dateSourceNote + "\n\nScope: program **`" + (planObj.pProg || "ALL") + "`**, batch **`" + (planObj.pBatch || "ALL") + "`** — `PAGE ID`s in V2 `STUDENTS` matching that batch via `sameBatch`/`batchRelation` (a plain `BATCH` label without numbers never matches `BATCH 09`!). Only these exact locked IDs will be updated by Apply! Apply uses **`?publish=false`** (drafts stay drafts, live stays live, and page URL never changes). This **Blog Dates** tab is the ONLY place that changes dates — Blogger Updates never touches dates.",
    columns: ["Student / Target", "PAGE ID", "Current `SINCE` / `DATE OF MEMBERSHIP`", "Target `SINCE`", "Current `VALID UNTIL`", "Target `VALID UNTIL`", "Result", "Status"],
    rows: acc.slice(0, 80).map(function (r) { return [r.label, r.pageId, r.curSince, r.planSince, r.curUntil, r.planUntil, r.st, r.status || ""]; }),
    links: [{ label: "Open V2 `BLOG DATES` tab", url: v2TabUrl("BLOG DATES") }]
  };
}

// Action 28 `applyDates` — locked sa exact PAGE IDs na pinreview mo lang! `PUT ?publish=false`:
function actionApplyDates(p) {
  var m = settingsMap(), lock = spGet("BV2_DATE_LOCK");
  if (!lock || !lock.pageIds || !lock.pageIds.length) return { ok: false, needsPreview: true, error: "No locked `Preview Dates` lock found — run Preview Dates on the Blog Dates tab first!" };
  var wantTxt = "UPDATE " + lock.pageIds.length;
  if (!p.cursor && text(p.typedConfirm || "") !== wantTxt) {
    return { ok: false, needConfirmText: true, error: "For safety, type exactly `" + wantTxt + "` to apply `SINCE = " + lock.since + "` and `VALID UNTIL = " + lock.until + "` to the " + lock.pageIds.length + " exact page IDs locked in Preview." };
  }
  var t0 = Date.now(), cursor = p.cursor && typeof p.cursor === "object" ? p.cursor : { idx: 0, doneCount: 0, failCount: 0, unchCount: 0, errs: [] }, idx = Number(cursor.idx || 0);
  var ids = lock.pageIds;
  for (; idx < ids.length; idx++) {
    if (idx > Number(cursor.idx || 0) && Date.now() - t0 > CFG.WORK_BUDGET_MS - 3000) break;
    var id = ids[idx], g = bGetPage(id, m);
    if (!g.ok || !g.data) { cursor.failCount++; cursor.errs.push(id + " (getPage HTTP " + g.status + ")"); continue; }
    var pg = g.data, oldUrl = text(pg.url), next = replaceDatesOnly(String(pg.content || ""), lock.since, lock.until);
    if (!next.changed) { cursor.unchCount++; continue; }
    var put = bUpdatePage(id, text(pg.title), next.content, false, m); // `publish=false` — hindi binabago ang publish status o url!
    if (!put.ok) { cursor.failCount++; if (cursor.errs.length < 10) cursor.errs.push(id + " (" + text(pg.title) + "): " + put.message); }
    else {
      var vf = bGetPage(id, m), urlOk = !vf.ok || text(vf.data && vf.data.url) === oldUrl;
      cursor.doneCount++;
      if (!urlOk && cursor.errs.length < 10) cursor.errs.push("URL changed note on " + id + "!");
    }
  }

  if (idx < ids.length) {
    return { ok: true, mode: "progress", done: false, nextCursor: { idx: idx, doneCount: cursor.doneCount, failCount: cursor.failCount, unchCount: cursor.unchCount, errs: cursor.errs }, summary: { appliedSoFar: cursor.doneCount, unchanged: cursor.unchCount, errors: cursor.failCount, remaining: ids.length - idx }, message: "Applying dates (`?publish=false`) to locked PAGE IDs..." };
  }

  // Record metadata sa V2 `BLOG DATES` matching row (cols `UPDATED AT` at `PAGES UPDATED` — V2 lamang!):
  try {
    var bdSh = v2Sheet("BLOG DATES", true), vals = bdSh.getRange(1, 1, Math.max(2, bdSh.getLastRow()), 8).getDisplayValues();
    for (var r = 1; r < vals.length; r++) {
      var bP = programCodeOf(vals[r][0]) || up(vals[r][0]), bB = text(vals[r][1]);
      if ((bP === lock.program || !lock.program) && (normBatch(bB) === normBatch(lock.batch) || !lock.batch)) {
        bdSh.getRange(r + 1, 7).setValue(nowStamp());
        bdSh.getRange(r + 1, 8).setValue(String(cursor.doneCount));
        break;
      }
    }
  } catch (eB) {}

  spDel("BV2_DATE_LOCK");
  logRow(p.by || "dates", "APPLY DATES UPDATE (separate menu)", "Locked " + ids.length + " IDs; `SINCE`/`DATE OF MEMBERSHIP` = `" + lock.since + "`, `VALID UNTIL` = `" + lock.until + "`. Updated " + cursor.doneCount + " via `?publish=false`.");
  flushLogs();
  return {
    ok: true, done: true, mode: "done", title: "Apply Dates Update — DONE (`?publish=false`)",
    summary: { updatedPages: cursor.doneCount, alreadyMatchingUnchanged: cursor.unchCount, errors: cursor.failCount, lockedPageIds: ids.length },
    message: "Applied `SINCE` & `DATE OF MEMBERSHIP` = **" + lock.since + "** and `VALID UNTIL` = **" + lock.until + "** to **" + cursor.doneCount + "** locked pages (`publish=false`!). No pages outside those exact Preview PAGE IDs were touched. A note was logged in V2 `BLOG DATES`!" + (cursor.errs.length ? "\n\nNotes:\n• " + cursor.errs.join("\n• ") : ""),
    links: [{ label: "Open V2 `BLOG DATES` tab", url: v2TabUrl("BLOG DATES") }]
  };
}

// ================= PHASE 5 — SAFE DELETE FAILED PAGES & QR =================

function planDeleteFailed(p, m) {
  var passG = sNum(m, "PASSING_GRADE", 75) || 75;
  var stAll = readStudents().list, idCount = {};
  stAll.forEach(function (s) { var id = cleanIdDigits(s.pageId); if (id) idCount[id] = (idCount[id] || 0) + 1; });

  var wantG = text(p.group || sVal(m, "ACTIVE_BATCH", "")), isAll = !wantG || up(wantG) === "ALL";
  var wantProg = p.program ? programCodeOf(p.program) : "";

  var candidates = [], excludedNotes = [];
  stAll.forEach(function (st) {
    var rVal = up(st.result);
    if (rVal !== "FAILED") return; // UNANG GUARD: laging explicit `FAILED` sa STUDENTS (`16ZF` absence o `RESULTS` tab wala → hindi `FAILED`!)
    if (!isAll && normBatch(st.batch) !== normBatch(wantG)) return;
    if (wantProg && (programCodeOf(st.program) || up(st.program)) !== wantProg) return;
    var pid = cleanIdDigits(st.pageId), cnClean = titleCleanNameForPage(st);
    var gNum = gradePctNum(st.grade);

    if (!pid) { excludedNotes.push(st.fullName + ": no `PAGE ID` in STUDENTS so there is no page to delete."); return; }
    if (isTrashedStatus(st.pageStatus)) { excludedNotes.push(cnClean + ": `PAGE STATUS` is already `TRASHED`."); return; }
    if (idCount[pid] > 1) { excludedNotes.push(cnClean + " (Page ID " + pid + "): this PAGE ID is **assigned to MORE THAN ONE student in STUDENTS** — excluded for safety!"); return; }
    if (isFinite(gNum) && gNum >= passG) { excludedNotes.push(cnClean + " (grade " + st.grade + " ≥ " + passG + "%) — has a failing label but a passing grade on record, so it is **excluded for safety**!"); return; }
    if (!isFinite(gNum) && p.allowMissingGrade !== true) { excludedNotes.push(cnClean + ": `GRADE` is blank/unreadable — held out of Phase 5 unless you tick the `Allow missing grade` checkbox." ); return; }
    candidates.push({ stuRow: st.row, fullName: cnClean, rawStuFull: st.fullName, email: st.email, lastName: st.lastName, pageId: pid, qrFileId: text(st.qrFileId), grade: st.grade });
  });
  return { candidates: candidates, excludedNotes: excludedNotes, scopeTxt: isAll ? "ALL batches in STUDENTS" : ("batch/group `" + wantG + "`") };
}

// Action 29 `previewDeleteFailed` — read-only sa Blogger (`getPage`) at Drive (info lang); hindi nagtatraspa sa Preview!
function actionPreviewDeleteFailed(p) {
  var m = settingsMap(), pl = planDeleteFailed(p, m), list = pl.candidates, cursor = p.cursor && typeof p.cursor === "object" ? p.cursor : null;
  var idx = cursor ? Number(cursor.idx || 0) : 0, acc = cursor ? (cursor.acc || []) : [], excl = cursor ? (cursor.excl || pl.excludedNotes) : pl.excludedNotes.slice();
  var t0 = Date.now();

  for (; idx < list.length; idx++) {
    if (idx > (cursor ? Number(cursor.idx || 0) : 0) && Date.now() - t0 > CFG.WORK_BUDGET_MS - 3000) break;
    var it = list[idx], g = bGetPage(it.pageId, m);
    var rowR = {
      stuRow: it.stuRow, fullName: it.fullName, pageId: it.pageId, qrFileId: it.qrFileId, grade: it.grade,
      title: "", pageStatus: "", innerName: "", liveUrl: "", planAction: "", qrPlan: "", allowed: false, pageContentLen: 0
    };
    if (!g.ok || !g.data) {
      rowR.planAction = "SKIP (getPage HTTP " + g.status + " — page could not be verified, will not be deleted)"; acc.push(rowR); continue;
    }
    var pg = g.data, pSt = up(pg.status || "LIVE"), innerN = readCellVal(String(pg.content || ""), "NAME");
    rowR.title = text(pg.title); rowR.pageStatus = pSt; rowR.innerName = innerN; rowR.liveUrl = text(pg.url);
    rowR.pageContentLen = String(pg.content || "").length;

    if (pSt === "DRAFT" && p.allowDrafts !== true) {
      rowR.planAction = "SKIP — DRAFT page (DRAFTs are excluded unless you tick the `Include DRAFT pages` option `allowDrafts`!)";
    } else if (!innerN) {
      rowR.planAction = "SKIP — inner `NAME:` on the page is blank (cannot prove this page belongs to the student, so it will NOT be deleted!)";
    } else if (!namesMatchCleanly(innerN, it.fullName) && !namesMatchCleanly(innerN, it.rawStuFull)) {
      rowR.planAction = "SKIP — inner `NAME:` on the page (`" + innerN + "`) does NOT match the student (`" + it.fullName + "`) — cloned / misassigned page safety guard!";
    } else {
      rowR.allowed = true;
      rowR.planAction = (pSt === "DRAFT") ? "TRASH PERMANENT (DRAFT — explicit `allowDrafts` ON — DRAFTs do not go to Blogger Trash!)" : "MOVE TO BLOGGER TRASH (`useTrash=true` — recoverable in Blogger Trash for ~30 days!)";
    }
    // QR Trash safety (binabasa lang ang metadata ng file ngayon — read-only):
    if (it.qrFileId) {
      var qMeta = UrlFetchApp.fetch(CFG.DRIVE_API + "/files/" + encodeURIComponent(it.qrFileId) + "?fields=id,name,trashed,description&supportsAllDrives=true", { method: "get", headers: { "Authorization": "Bearer " + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
      if (qMeta.getResponseCode() === 200) {
        var qd = JSON.parse(qMeta.getContentText() || "{}");
        // QR referenced by other students?
        var stNow = readStudents().list, sharedByOther = stNow.some(function (s) { return s.row !== it.stuRow && text(s.qrFileId) === it.qrFileId; });
        var descOk = !text(qd.description) || (rowR.liveUrl && text(qd.description) === rowR.liveUrl);
        if (qd.trashed) rowR.qrPlan = "Already in Drive Trash";
        else if (sharedByOther) rowR.qrPlan = "KEEP QR file (shared with another student in STUDENTS!)";
        else if (!descOk) rowR.qrPlan = "KEEP QR file (`description` metadata does not match the page URL — not certain it belongs to this page!)";
        else rowR.qrPlan = "MOVE QR TO DRIVE TRASH (`setTrashed` — recoverable in Drive Trash for ~30 days!)";
      } else rowR.qrPlan = "QR metadata unreadable — QR file will NOT be touched.";
    } else rowR.qrPlan = "No `QR FILE ID` in this row — no QR will be touched.";
    acc.push(rowR);
  }

  if (idx < list.length) {
    return { ok: true, done: false, nextCursor: { idx: idx, acc: acc.slice(0, 120), excl: excl.slice(0, 80) }, summary: { checkedSoFar: idx, totalCandidates: list.length }, message: "Verifying pages via `getPage` (Phase 5 Preview — read-only)..." };
  }

  var allowedList = acc.filter(function (r) { return r.allowed; });
  // Store exact locked IDs in Script Properties (4KB safe compact object):
  var lockData = {
    pages: allowedList.map(function (r) { return { pageId: r.pageId, stuRow: r.stuRow, fullName: r.fullName, isDraft: r.pageStatus === "DRAFT" }; }),
    qrIds: allowedList.filter(function (r) { return text(r.qrPlan).indexOf("MOVE QR") === 0; }).map(function (r) { return r.qrFileId; }),
    allowDrafts: p.allowDrafts === true, group: p.group || "", batchTs: nowFull()
  };
  spSet("BV2_DEL_LOCK", lockData);
  var lockCount = lockData.pages.length, typedPhrase = "TRASH " + lockCount;

  return {
    ok: true, mode: "preview", done: true, title: "Preview Delete Failed Pages & QR — READ-ONLY (0 nadelete!)",
    summary: { willTrashToTrashBin: lockCount, draftsSkippedInThisPreview: acc.filter(function (r) { return r.pageStatus === "DRAFT" && !p.allowDrafts; }).length, skippedByInnerNameOrOtherGuard: acc.filter(function (r) { return !r.allowed; }).length - acc.filter(function (r) { return r.pageStatus === "DRAFT" && !p.allowDrafts && !r.allowed; }).length, qrFilesToTrash: lockData.qrIds.length },
    message: "0 pages and 0 QRs were changed here — this is Preview only! The students in **Locked Plan** (" + lockCount + ") are **explicitly marked `RESULT = FAILED` in V2 `STUDENTS`**, not sharing their PAGE ID with another student, below passing grade, **and their inner `NAME:` on the page matches** (so cloned or misnamed pages are never hit!).\n\nDuring Apply: **1.) We save each page's full HTML backup to your Google Drive folder `ACTI V2 Page Backups` FIRST** before deleting; **2.) LIVE pages → Blogger Trash (`useTrash=true` — restorable from Blogger UI for ~30 days!)**; DRAFTs are not deleted unless `allowDrafts` is ticked; **3.) QR PNGs in `QR UPLOADING` → Drive Trash only if no other student in `STUDENTS` uses the same file and its `description` matches the page URL!**\n\nTo Apply, type: **`" + typedPhrase + "`** (the script locked these exact " + lockCount + " PAGE IDs in Script Properties — the list cannot grow!).",
    columns: ["Student", "PAGE ID", "Page status", "Inner `NAME:` on page", "Phase 5 Page action", "QR plan", "Live URL"], rows: acc.slice(0, 80).map(function (r) { return [r.fullName, r.pageId, r.pageStatus, r.innerName, r.planAction, r.qrPlan, r.liveUrl]; }),
    extraColumns: (excl.length ? ["Excluded from Phase 5 candidates (why they were not included)"] : []), extraRows: excl.slice(0, 40).map(function (s) { return [s]; }),
    lockCountForUi: lockCount, typedPhraseForUi: typedPhrase
  };
}

// Action 30 `applyDeleteFailed` — type `TRASH <N>` bago gumana; locked sa exact `pageId`s!
function actionApplyDeleteFailed(p) {
  var m = settingsMap(), lock = spGet("BV2_DEL_LOCK");
  if (!lock || !lock.pages) return { ok: false, needsPreview: true, error: "No locked `Phase 5 Preview` found — run Preview Phase 5 first!" };
  var want = "TRASH " + lock.pages.length;
  if (!p.cursor && text(p.typedConfirm || "") !== want) {
    return { ok: false, needConfirmText: true, error: 'Confirmation did not match. Type exactly `' + want + '` to move the ' + lock.pages.length + ' locked FAILED pages to Blogger Trash (after saving HTML backups to Drive!).' };
  }

  var cursor = p.cursor && typeof p.cursor === "object" ? p.cursor : { idx: 0, backedUp: 0, trashedLive: 0, trashedQr: 0, skipped: 0, errs: [] };
  if (!cursor.bkFolder) { var bkf = findOrCreateRootFolder("ACTI V2 Page Backups"); cursor.bkFolder = bkf.id; }
  var t0 = Date.now(), budgetMs = CFG.WORK_BUDGET_MS, idx = Number(cursor.idx || 0), pages = lock.pages;
  var touchedStRows = [];

  for (; idx < pages.length; idx++) {
    if (idx > Number(cursor.idx || 0) && Date.now() - t0 > budgetMs - 5000) break;
    var it = pages[idx], g = bGetPage(it.pageId, m);

    // Verify ulit na kanya pa rin ang page bago mag-delete (double-safety):
    if (!g.ok || !g.data) { cursor.errs.push(it.fullName + ": skip (getPage HTTP " + g.status + " — could not verify the page, so nothing was deleted!)"); cursor.skipped++; continue; }
    var pg = g.data, pSt = up(pg.status || "LIVE"), innerN = readCellVal(String(pg.content || ""), "NAME");
    if (innerN && !namesMatchCleanly(innerN, it.fullName)) { cursor.errs.push(it.fullName + ": skip — inner `NAME:` is `" + innerN + "`, not `" + it.fullName + "`"); cursor.skipped++; continue; }

    if (pSt === "DRAFT" && !lock.allowDrafts) { cursor.skipped++; continue; }

    // 1) Backup full HTML to Drive folder `ACTI V2 Page Backups` BAGO mag-DELETE (crash-safe intent):
    try {
      var bkpName = "BACKUP_" + it.pageId + "_" + lettersKey(it.fullName) + "_" + nowStamp().replace(/[^0-9]/g, "") + ".html";
      var bkp = driveUploadBytes("", cursor.bkFolder, bkpName, "text/html", Utilities.newBlob(String(pg.content || ""), "text/html").getBytes(), JSON.stringify({ title: text(pg.title), url: text(pg.url), status: pSt, savedAt: nowFull(), pageId: it.pageId }));
      // Private folder lang (hindi ginagawang public ang backup!) — accessible sa iyo (`management@actinst.com` default owner kung siya nag-deploy):
      driveShareReaderWithCC(bkp.id);
      cursor.backedUp++;
    } catch (eBk) {
      cursor.errs.push(it.fullName + ": BACKUP FAILED (" + String(eBk.message || eBk).slice(0, 90) + ") — **NOT DELETED because backup failed!**");
      cursor.skipped++; continue;
    }

    // 2) Write `TRASHING...` intent sa V2 `STUDENTS` muna bago DELETE:
    if (it.stuRow > 1) {
      var shS = v2Sheet("STUDENTS", true), sr = shS.getRange(it.stuRow, 1, 1, 33).getDisplayValues()[0], sO = sFromRow(sr, it.stuRow);
      sO.pageStatus = "TRASHING (" + nowStamp() + ")"; writeStudentRow(sO); SpreadsheetApp.flush();
    }

    var delRes = (pSt === "DRAFT" && lock.allowDrafts) ? bDeletePermanentDraft(it.pageId, m) : bTrashLive(it.pageId, m); // `useTrash=true` on LIVE!
    if (delRes.ok || delRes.status === 404) {
      if (it.stuRow > 1) {
        var shS2 = v2Sheet("STUDENTS", true), sr2 = shS2.getRange(it.stuRow, 1, 1, 33).getDisplayValues()[0], sO2 = sFromRow(sr2, it.stuRow);
        sO2.pageStatus = (pSt === "DRAFT") ? "DELETED (draft)" : "TRASHED (Blogger Trash)"; sO2.liveUrl = text(pg.url);
        // 3) QR sa Drive Trash kung kasama sa lock `qrIds` at hindi ginagamit ng iba:
        if (lock.qrIds && lock.qrIds.indexOf(text(sO2.qrFileId)) >= 0 && text(sO2.qrFileId)) {
          var qrShare = false;
          // Double-check fresh kung may ibang student ngayon na may ganitong `QR FILE ID`:
          var allOther = readStudents().list.some(function (x) { return x.row !== sO2.row && text(x.qrFileId) === text(sO2.qrFileId); });
          if (!allOther) {
            var tq = UrlFetchApp.fetch(CFG.DRIVE_API + "/files/" + encodeURIComponent(sO2.qrFileId) + "?supportsAllDrives=true&fields=id,trashed", {
              method: "patch", headers: { "Authorization": "Bearer " + ScriptApp.getOAuthToken() },
              contentType: "application/json", payload: JSON.stringify({ trashed: true }), muteHttpExceptions: true
            });
            if (tq.getResponseCode() < 300) { sO2.qrStatus = "TRASHED (Drive Trash)"; cursor.trashedQr++; }
          }
        }
        sO2.updatedAt = nowStamp(); writeStudentRow(sO2);
      }
      cursor.trashedLive++;
    } else {
      cursor.errs.push(it.fullName + ": Blogger Trash failed HTTP " + delRes.status + " (" + delRes.message + ") — HTML backup is already safely saved in Drive (`ACTI V2 Page Backups`)!");
      if (it.stuRow > 1) {
        var shS3 = v2Sheet("STUDENTS", true), sr3 = shS3.getRange(it.stuRow, 1, 1, 33).getDisplayValues()[0], sO3 = sFromRow(sr3, it.stuRow);
        sO3.pageStatus = "TRASH FAILED (see RUN LOG)"; writeStudentRow(sO3);
      }
    }
  }

  if (idx < pages.length) {
    return { ok: true, mode: "progress", done: false, nextCursor: { idx: idx, backedUp: cursor.backedUp, trashedLive: cursor.trashedLive, trashedQr: cursor.trashedQr, skipped: cursor.skipped, errs: cursor.errs, bkFolder: cursor.bkFolder }, summary: { backedUp: cursor.backedUp, trashedToBloggerTrash: cursor.trashedLive, qrMovedToDriveTrash: cursor.trashedQr, remaining: pages.length - idx }, message: "Phase 5 running (HTML backup to Drive first → Blogger `useTrash=true` Trash)..." };
  }

  spDel("BV2_DEL_LOCK");
  logRow(p.by || "delete", "PHASE 5 DELETE FAILED", "Moved to Blogger Trash: " + cursor.trashedLive + " page(s) (HTML backups saved in Drive folder `" + cursor.bkFolder + "`); QRs moved to Drive Trash: " + cursor.trashedQr + "; skipped: " + cursor.skipped + "; errors: " + cursor.errs.length + ".");
  flushLogs();
  return {
    ok: true, done: true, mode: "done", title: "Delete Failed Pages & QR — DONE",
    summary: { htmlBackupsSavedFirst: cursor.backedUp, movedToBloggerTrash: cursor.trashedLive, qrFilesMovedToDriveTrash: cursor.trashedQr, skipped: cursor.skipped, errors: cursor.errs.length },
    message: "**" + cursor.trashedLive + "** pages were moved to Blogger Trash (`useTrash=true` — you can restore them from Blogger Dashboard → Pages → Trash for about 30 days before they expire!). Before being moved, **each page's full HTML was saved to your Google Drive folder `ACTI V2 Page Backups`** (link below — private to your account!). Unshared QRs with matching `description` were moved to Drive Trash (" + cursor.trashedQr + "). ZERO external spreadsheets were touched!" + (cursor.errs.length ? "\n\nNotes:\n• " + cursor.errs.slice(0, 10).join("\n• ") : ""),
    links: [{ label: "Open `ACTI V2 Page Backups` Drive folder (HTML backups)", url: "https://drive.google.com/drive/folders/" + cursor.bkFolder }, { label: "Open V2 `STUDENTS` tab", url: v2TabUrl("STUDENTS") }]
  };
}


// ===================== FILE: 12_phase6_misc.js =====================
// ======================================================================
// 12. PHASE 6 — Certificate & Membership ID Lists (`.xlsx` exact CC format!)
//     AT SAFETY / ADVANCED TOOLS (`Open RUN LOG`, `Pause Queue` / `Resume Queue`,
//     `Guarded Trash Pages` — LIVE only via `useTrash=true`, never hard-delete LIVE),
//     AT V2 Tab Viewer helper para makita mo ang mga tab values sa loob ng Control Center!
// ======================================================================

// CC `certificatesPlan` para sa V2 `STUDENTS` (passers lamang — `RESULT=PASSED` o `RESULT` blank na `GRADE >= passing`; `FAILED` hindi kasama!):
function computeCertPlan(p, m) {
  var passG = sNum(m || settingsMap(), "PASSING_GRADE", 75) || 75, stAll = readStudents().list;
  var wP = p.program ? (programCodeOf(p.program) || up(p.program)) : "";
  var wB = text(p.batch) ? up(p.batch) : (p.group && up(p.group) !== "ALL" ? up(p.group) : "");
  var exSet = {};
  (p.excludeRows || []).forEach(function (rn) { exSet[Number(rn)] = true; });

  var inScope = stAll.filter(function (st) {
    if (exSet[st.row]) return false;
    if (wP && (programCodeOf(st.program) || up(st.program)) !== wP) return false;
    if (wB && normBatch(st.batch) !== wB && !sameBatch(st.batch, wB)) return false;
    // Passers only: `RESULT` ay `PASSED` o grade ≥ passing kapag blangko ang `RESULT` (`16ZF` / results table rule ni CC).
    // Hindi kailanman passers ang `RESULT = FAILED`!
    if (up(st.result) === "FAILED") return false;
    var rEff = up(st.result) === "PASSED" ? "PASSED" : resultFromGradeVal(st.grade, passG, 100);
    return rEff === "PASSED";
  });

  var rows = [], discrepancies = [], missing = [];
  inScope.forEach(function (st) {
    var parts = nameParts(st), first = text(st.firstName) || text(st.fullName), last = text(st.lastName);
    // For full middle name: `nameParts` strips `N/A` → `""`:
    var mMid = noMiddle(parts.middle) ? "" : up(parts.middle);
    var stForCert = { firstName: first, middleName: parts.middle, lastName: last, fullName: st.fullName };
    // `membershipFirstNameOf` expects `firstName` na maaaring may middle initial (`MAXENE FLOR O.`) — gamitin ang `cleanNameFields().posterFirst` para ganun katulad ng CC `nameParts`:
    var cn = cleanNameFields(first || st.fullName, parts.middle, last);
    var mfStudent = { firstName: cn.posterFirst || st.firstName, middleName: parts.middle, lastName: last || cn.lastName, fullName: st.fullName };
    var mFirst = membershipFirstNameOf(mfStudent).toUpperCase();
    var mMidFull = noMiddle(st.middleName) ? "" : up(text(st.middleName)); // full middle name CAPS (`""` if `N/A`)
    var mLast = up(last || cn.lastName);
    var certN = text(st.certNo), certIsMissing = !certN || /FOR\s*UPDATE/i.test(certN);

    var entry = {
      row: st.row, name: certificateNameOf({ firstName: cn.posterFirst || first, middleName: st.middleName, lastName: last, fullName: st.fullName }),
      certNumber: certN,
      membershipFirst: mFirst, membershipMiddle: mMidFull, membershipLast: mLast,
      program: wP || (programCodeOf(st.program) || up(st.program)), batch: text(st.batch) || text(p.batch || p.group || ""),
      photo: st.photo, signature: st.signature, qrLink: st.qrLink, examDate: st.examDate, email: st.email, differs: text(st.nameDiff) ? text(st.nameDiff).split(/\s*;\s*/).filter(Boolean) : []
    };
    // Keep certNumber col as text (`CERT. NO.` sa `.xlsx` ay `t="inlineStr"` para hindi maging scientific notation!):
    if (certIsMissing) missing.push({ row: st.row, name: entry.name, reason: certN ? "CERT. NO. = FOR UPDATE" : "no CERT. NO. yet (blank in STUDENTS col AA)" });
    if (entry.differs.length) discrepancies.push({ row: st.row, name: entry.name, certNumber: entry.certNumber, differs: entry.differs });
    rows.push(entry);
  });
  rows.sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
  return { rows: rows, discrepancies: discrepancies, missing: missing };
}

// Pure-GS OOXML `.xlsx` writer gamit ang `Utilities.zip` (blob names = paths sa loob ng zip — siniguro ng Google docs na ganito!).
function writeSimpleXlsxBlob(sheetTitle, headers, widths, rowsData, fileName) {
  function xmlEsc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  // `sheet1.xml` — laging string (`t="inlineStr"`) ang cells para `CERT. NO.` ay laging text (`26SA18D0283` o numbers string safe!):
  var totalCols = headers.length, lastColL = colLetter(totalCols - 1), refDim = "A1:" + lastColL + (Math.max(rowsData.length + 1, 1));
  var colsXml = "";
  for (var w = 0; w < widths.length; w++) colsXml += '<col min="' + (w + 1) + '" max="' + (w + 1) + '" width="' + Number(widths[w]) + '" customWidth="1"/>';
  var sheetXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="' + refDim + '"/>' +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="18"/>' +
    (colsXml ? '<cols>' + colsXml + '</cols>' : '') +
    '<sheetData>';
  var allR = [headers].concat(rowsData.map(function (r) {
    var o = []; for (var i = 0; i < totalCols; i++) o.push(r[i] === undefined || r[i] === null ? "" : String(r[i]));
    return o;
  }));
  for (var ri = 0; ri < allR.length; ri++) {
    var rNum = ri + 1, isH = (ri === 0);
    sheetXml += '<row r="' + rNum + '"' + (isH ? ' s="1" customFormat="1"' : '') + '>';
    for (var ci = 0; ci < totalCols; ci++) {
      sheetXml += '<c r="' + colLetter(ci) + rNum + '" t="inlineStr"' + (isH ? ' s="1"' : '') + '><is><t xml:space="preserve">' + xmlEsc(allR[ri][ci]) + '</t></is></c>';
    }
    sheetXml += '</row>';
  }
  sheetXml += '</sheetData></worksheet>';

  var xmlDecl = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  var contentTypes = xmlDecl + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    '</Types>';
  var relsXml = xmlDecl + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';
  var wbXml = xmlDecl + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheets><sheet name="' + xmlEsc(String(sheetTitle).slice(0, 31)) + '" sheetId="1" r:id="rId1"/></sheets></workbook>';
  var wbRels = xmlDecl + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '</Relationships>';
  var stylesXml = xmlDecl + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="2"><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="49" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/></cellXfs>' +
    '</styleSheet>';

  var blobs = [
    Utilities.newBlob(contentTypes, "application/xml", "[Content_Types].xml"),
    Utilities.newBlob(relsXml, "application/xml", "_rels/.rels"),
    Utilities.newBlob(wbXml, "application/xml", "xl/workbook.xml"),
    Utilities.newBlob(wbRels, "application/xml", "xl/_rels/workbook.xml.rels"),
    Utilities.newBlob(stylesXml, "application/xml", "xl/styles.xml"),
    Utilities.newBlob(sheetXml, "application/xml", "xl/worksheets/sheet1.xml")
  ];
  // `Utilities.zip(blobs, fileName)` — i-check kung may 2-arg version sa GAS (`Utilities.zip(blobs, name)` ay mayroon sa docs!); kung hindi, `Utilities.zip(blobs)` at i-set lang ang name ng returned blob:
  var zipBlob;
  try { zipBlob = Utilities.zip(blobs, fileName); }
  catch (e) { zipBlob = Utilities.zip(blobs); }
  zipBlob.setName(fileName).setContentType(CFG.XLSX_MIME);
  return zipBlob;
}

function filePartClean(v) {
  var raw = String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return raw.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").toUpperCase() || "ALL";
}
function scopeFileParts(p, planRows, m) {
  var wantP = text(p.program) || sVal(m || settingsMap(), "ACTIVE_PROGRAM", "CSA");
  if (!wantP && planRows.length) wantP = planRows[0].program;
  var pPart = filePartClean(programCodeOf(wantP) || wantP);
  // Batch part: ang `GROUPS` ay madalas `"CSA BATCH 18"` — alisin lang kung nauulit ang program code sa unahan para hindi maging `cert_CSA_CSA_BATCH_18`:
  var rawB = text(p.batch || p.group || "");
  if (!rawB || up(rawB) === "ALL") rawB = planRows.length ? planRows[0].batch : "";
  var bClean = up(rawB);
  if (pPart && bClean.indexOf(pPart + " ") === 0) bClean = bClean.slice(pPart.length + 1).trim();
  var bPart = filePartClean(bClean || p.batch || p.group || "ALL");
  return { pPart: pPart, bPart: bPart };
}

// Action 31 `certCheck` (`Check Certificate & ID List` — Preview lang, hindi nage-export):
function actionCertCheck(p) {
  var m = settingsMap(), plan = computeCertPlan(p, m);
  var rowsP = plan.rows.slice(0, 100).map(function (r) {
    return [r.name, r.certNumber || "(MISSING!)", (r.membershipFirst + " | " + r.membershipMiddle + " | " + r.membershipLast).replace(/\|\s*\|\s*/g, "|").replace(/\s+\|$/, ""), r.program + " · " + r.batch, r.differs.length ? r.differs.join("; ") : "—"];
  });
  return {
    ok: true, mode: "preview", title: "Cert Check — Passers only!",
    summary: { passersInScope: plan.rows.length, withCertNumber: plan.rows.filter(function (r) { return r.certNumber && !/FOR\s*UPDATE/i.test(r.certNumber); }).length, missingOrForUpdateCert: plan.missing.length, withNameDiffNotes: plan.discrepancies.length },
    message: "Scope is **passers only** (`RESULT = PASSED` or `GRADE ≥ " + (sNum(m, "PASSING_GRADE", 75)) + "%` and not marked `FAILED`). `CERT. NO.` is taken from col AA of V2 `STUDENTS` (`@` plain text).\n\n" +
      (plan.missing.length ? ("⚠️ **" + plan.missing.length + " PASSER(S) IN SCOPE HAVE NO `CERT NO.` OR HAVE `FOR UPDATE`** — they start **unticked** so they do not get exported with a blank/for-update number (the script refuses to put `FOR UPDATE` or blank numbers on certificates!). Fill in their `CERT NO.` in V2 `STUDENTS` (col AA) — or leave them unticked below.\n") : "✅ All passers in scope already have a complete `CERT. NO.`!\n") +
      (plan.discrepancies.length ? ("\n⚠️ **" + plan.discrepancies.length + "** student(s) have a `NAME DIFFERENCE` note (col AC of STUDENTS, from difference between registration name and result-file name). Names on the Certificate are always the **registration name** (proper case, one M.I.) — tick the **`Confirm name differences`** checkbox before downloading to include them.") : "\nNo pending `NAME DIFFERENCE` discrepancies in this scope!"),
    columns: ["Name on Certificate (proper case, one M.I.)", "CERT. NO. (text)", "Membership (FIRST | MIDDLE | LAST)", "Program · Batch", "NAME DIFFERENCE (col AC)"], rows: rowsP,
    certPlanUi: {
      summary: { passers: plan.rows.length, missing: plan.missing.length, discrepancies: plan.discrepancies.length },
      missing: plan.missing, discrepancies: plan.discrepancies.slice(0, 60),
      passers: plan.rows.map(function (r) { return { row: r.row, name: r.name, certNumber: r.certNumber, hasMissing: !r.certNumber || /FOR\s*UPDATE/i.test(r.certNumber), hasDiff: !!r.differs.length }; })
    }
  };
}

// Action 32 `certExport` — bumubuo ng `.xlsx` sa `ACTI V2 ID & Cert Lists` Drive folder AT nagbibigay ng base64 content
// para direct na ma-download ng browser ng Control Center via `/api/blogger-v2`!
function actionCertExport(p) {
  var m = settingsMap(), kind = p.kind === "membership" ? "membership" : "certificate";
  var plan = computeCertPlan(p, m);
  if (!plan.rows.length) return { ok: false, error: "No passers found in the selected Program/Batch! (Requires `RESULT` = `PASSED` or grade ≥ 75 in `STUDENTS` and not excluded.) Click Run Cert Check first to see who qualifies." };

  // REFUSAL GUARD: bawal i-export kapag may kahit isa pa lang passer na kasama na walang CERT. NO. o `FOR UPDATE`!
  if (plan.missing.length) {
    return {
      ok: false, missingCertNumbers: true,
      error: "EXPORT BLOCKED FOR SAFETY: **" + plan.missing.length + "** passer(s) included in your selection have a blank `CERT NO.` or `FOR UPDATE` in `STUDENTS` column `CERT NO.` (AA): **" + plan.missing.map(function (x) { return x.name + " (" + x.reason + ")"; }).join(", ") + "**. Certificates or IDs must never be exported with blank or `FOR UPDATE` numbers! Fill in their numbers in V2 `STUDENTS` col AA (`CERT NO.`) — or **leave them unticked** in the Cert Check list (click Run Cert Check again) so only passers with cert numbers are exported.",
      links: [{ label: "Open V2 `STUDENTS` (fill in `CERT NO.` in col AA)", url: v2TabUrl("STUDENTS") }]
    };
  }
  if (plan.discrepancies.length && p.confirmNameDiff !== true) {
    return {
      ok: false, confirmDiffRequired: true,
      error: "To protect certificate/ID names: **" + plan.discrepancies.length + "** student(s) have a difference between their registration name and their result-file name (listed in Cert Check). Tick the **`Confirm name differences`** checkbox before downloading. Registration names are still used on the `.xlsx` — names are not overwritten!"
    };
  }

  var pP = scopeFileParts(p, plan.rows, m);
  var sheetTitle = kind === "membership" ? "Membership" : "Certificate";
  var header = kind === "membership" ? ["FIRST NAME", "MIDDLE NAME", "LAST NAME", "CERT. NO."] : ["NAME", "CERT. NO."];
  var widths = kind === "membership" ? [26, 26, 26, 18] : [36, 18];
  var vals = plan.rows.map(function (r) { return kind === "membership" ? [String(r.membershipFirst), String(r.membershipMiddle), String(r.membershipLast), String(r.certNumber)] : [String(r.name), String(r.certNumber)]; });
  var baseName = kind === "membership" ? ("memb_ID_" + pP.pPart + "_" + pP.bPart) : ("cert_" + pP.pPart + "_" + pP.bPart);
  var cleanBaseName = baseName + ".xlsx";
  var xlsxBlob = writeSimpleXlsxBlob(sheetTitle, header, widths, vals, cleanBaseName);

  // I-save din sa Drive folder `ACTI V2 ID & Cert Lists` (may timestamp suffix para walang file na nahuhugutan/overwritten) — PRIVATE lang:
  var savedLink = "";
  try {
    var outF = findOrCreateRootFolder("ACTI V2 ID & Cert Lists"), stSuf = Utilities.formatDate(new Date(), CFG.TZ, "yyyyMMdd-HHmmss");
    var fSaved = driveUploadBytes("", outF.id, cleanBaseName.replace(/\.xlsx$/i, "_" + stSuf + ".xlsx"), CFG.XLSX_MIME, xlsxBlob.getBytes(), "Exported from Blogger Auto V2 (Control Center menu via Apps Script engine) for " + plan.rows.length + " passers");
    driveShareReaderWithCC(fSaved.id);
    savedLink = fSaved.url;
  } catch (eSv) {
    // Direct download pa rin gagana kahit nag-timeout ang pag-save sa Drive folder (sinasabi namin sa note!):
    logRow("cert", "CERT EXPORT DRIVE SAVE NOTE", String(eSv.message || eSv));
  }

  // Fill optional `FOR ID LIST` sa V2 (12 cols incl `SIGNATURE` mula sa `STUDENTS` col N `signature` — base ng ID layout!):
  if (p.fillForIdList === true) {
    // I-verify exact header positions ng `FOR ID LIST` (12 headers):
    var specH = specForTab("FOR ID LIST").headers;
    var fixedRows = plan.rows.map(function (r) {
      var obj = {};
      obj["FIRST NAME"] = r.membershipFirst; obj["MIDDLE NAME"] = r.membershipMiddle; obj["LAST NAME"] = r.membershipLast;
      obj["CERT. NO."] = String(r.certNumber); obj["PROGRAM"] = pP.pPart; obj["BATCH"] = text(r.batch || p.batch || p.group || "");
      obj["EXAM DATE"] = r.examDate || ""; obj["2X2 LINK"] = text(r.photo || ""); obj["SIGNATURE"] = text(r.signature || "");
      obj["QR LINK"] = text(r.qrLink || ""); obj["FULL NAME"] = r.name; obj["STATUS"] = "READY";
      return specH.map(function (h) { return obj[h] !== undefined ? String(obj[h]) : ""; });
    });
    writeV2Full("FOR ID LIST", specH, fixedRows, { clearWidth: 12, textCols: [3] });
  }

  logRow(p.by || "cert", "EXPORT " + (kind === "membership" ? "MEMBERSHIP ID" : "CERTIFICATE") + " LIST", baseName + ".xlsx — " + plan.rows.length + " passers, `.xlsx` sheet `" + sheetTitle + "` with `inlineStr` plain-text columns (`CERT. NO.` safe!).");
  flushLogs();

  return {
    ok: true, isDownload: true,
    fileName: cleanBaseName, mimeType: CFG.XLSX_MIME, base64: Utilities.base64Encode(xlsxBlob.getBytes()),
    sheetName: sheetTitle, columnsInfo: header.join(", "), widthsInfo: widths.join(", "),
    summary: { rowsExported: plan.rows.length, formatDetails: kind === "membership" ? "4 cols (FIRST NAME CAPS no M.I. | full MIDDLE NAME CAPS (`\"\"` if N/A) | LAST NAME CAPS | CERT. NO. text), width [26,26,26,18]" : "2 cols (`NAME` proper case one M.I. | `CERT. NO.` text), width [36,18]" },
    title: (kind === "membership" ? "Membership ID" : "Certificate") + " `.xlsx` — READY TO DOWNLOAD! (" + plan.rows.length + " rows)",
    message: "This does not open a Google Sheet — it downloads the file **`" + cleanBaseName + "`** directly to your computer from here in Control Center! Formatted to exact spec: sheet **`" + sheetTitle + "`**, and every `CERT. NO.` is **plain text** (`t=\"inlineStr\"`, `@` format so leading zeros are never lost or turned into decimals). " + (savedLink ? ("A private backup copy was also saved in your Google Drive folder `ACTI V2 ID & Cert Lists` — link below.") : "") + (p.fillForIdList ? " And the V2 tab **`FOR ID LIST`** was also filled (12 columns including `SIGNATURE` from STUDENTS col N!)!" : ""),
    links: [{ label: "Open V2 `FOR ID LIST` tab", url: v2TabUrl("FOR ID LIST") }].concat(savedLink ? [{ label: "Open saved backup copy in Google Drive (`ACTI V2 ID & Cert Lists`)", url: savedLink }] : [])
  };
}

// ================= SAFETY / ADVANCED (5 items: Open RUN LOG, Pause Queue, Resume Queue, Guarded Trash Preview, Guarded Trash Apply — o 1 combined pa kay UI) =================

function actionOpenRunLog() {
  var sh = v2Sheet("RUN LOG", true), lastR = sh.getLastRow();
  var vals = lastR >= 1 ? sh.getRange(Math.max(1, lastR - 119), 1, Math.min(120, lastR), 4).getDisplayValues() : [];
  var rowsOut = [];
  for (var i = vals.length - 1; i >= 0; i--) { if (text(vals[i][2]) || text(vals[i][3])) rowsOut.push([vals[i][0], vals[i][1], vals[i][2], vals[i][3]]); }
  return {
    ok: true, title: "Open RUN LOG — latest " + rowsOut.length + " log entries in V2",
    summary: { recentLogEntries: rowsOut.length },
    message: "Here are the latest V2 activity entries (`RUN LOG` tab inside your `ACTI BLOGGER V2` workbook only — no other spreadsheet's tabs are read!). Prefer viewing in full Google Sheets? Link below.",
    columns: ["Timestamp", "User", "Action", "Details"], rows: rowsOut.slice(0, 100),
    links: [{ label: "Open the full V2 `RUN LOG` tab in Google Sheets", url: v2TabUrl("RUN LOG") }]
  };
}

function actionTogglePause(toPaused) {
  setSettingValue("PAUSED", toPaused ? "YES" : "NO");
  logRow("safety", toPaused ? "PAUSE QUEUE" : "RESUME QUEUE", toPaused ? "`PAUSED` = YES — all queues and batch loops stop (QR, Create Pages, Sync Pages, Updates, Emails)." : "`PAUSED` = NO — queues can run again.");
  flushLogs();
  return {
    ok: true, mode: "done", paused: !!toPaused, title: toPaused ? "Queue PAUSED (`PAUSED = YES`)" : "Queue RESUMED (`PAUSED = NO`)",
    summary: { paused: !!toPaused },
    message: toPaused ? "`PAUSED = YES` is now set in V2 `SETTINGS`! Every batch loop in the script (`Create Pages`, `Create QR`, `Sync Pages`, `Apply Blogger Updates`, `Send Emails`, `Apply Dates`, `Phase 5`) checks this at every chunk and stops when it is `YES`!" : "`PAUSED = NO` is back in `SETTINGS` — queues are active again, so you can run your buttons!",
    links: [{ label: "Open V2 `SETTINGS` tab (`PAUSED` on row 21)", url: v2TabUrl("SETTINGS") }]
  };
}

// `Guarded Trash Pages` — user supplies explicit `PAGE ID`s (`pageIdsText`) → verify via `getPage` → LIVE lang (`useTrash=true`) → typed `TRASH <N>`!
function actionGuardedTrash(p) {
  var m = settingsMap(), isPreview = p.dryRun !== false;
  if (isPreview) {
    var rawIds = String(p.pageIdsText || "").split(/[\s,;]+/).map(cleanIdDigits).filter(function (id, idx, arr) { return id && arr.indexOf(id) === idx; });
    if (!rawIds.length) return { ok: false, error: "No `PAGE ID`s entered in the box! Paste numeric Blogger Page IDs (18–19 digit numbers — not a page URL or the Blog ID)." };

    var cursor = p.cursor && typeof p.cursor === "object" ? p.cursor : { idx: 0, rows: [] }, idx = Number(cursor.idx || 0), acc = cursor.rows || [], t0 = Date.now();
    for (; idx < rawIds.length; idx++) {
      if (idx > Number(cursor.idx || 0) && Date.now() - t0 > CFG.WORK_BUDGET_MS - 3000) break;
      var id = rawIds[idx], g = bGetPage(id, m);
      if (!g.ok || !g.data) { acc.push({ pageId: id, allowed: false, status: "NOT FOUND", title: "", inner: "", msg: "Could not retrieve this page ID on your blog via `getPage` (HTTP " + g.status + "). Will not be touched." }); continue; }
      var pg = g.data, st = up(pg.status || "LIVE"), innerN = readCellVal(String(pg.content || ""), "NAME");
      acc.push({
        pageId: id, allowed: st === "LIVE", status: st, title: text(pg.title), inner: innerN, url: text(pg.url),
        msg: st === "LIVE" ? ("OK for Blogger Trash (`useTrash=true`) — recoverable in Blogger Trash") : (st === "DRAFT" ? "SKIPPED — DRAFT pages are never touched here (Guarded Trash moves LIVE pages to `useTrash` only!)" : "SKIPPED — status `" + st + "` (not LIVE)")
      });
    }
    if (idx < rawIds.length) {
      return { ok: true, done: false, nextCursor: { idx: idx, rows: acc }, summary: { checkedSoFar: idx, total: rawIds.length }, message: "Verifying supplied PAGE IDs via `getPage`..." };
    }
    var okList = acc.filter(function (r) { return r.allowed; });
    spSet("BV2_GUARD_TRASH", { ids: okList.map(function (r) { return r.pageId; }), ts: nowFull() });
    return {
      ok: true, mode: "preview", done: true, title: "Guarded Trash — Preview (LIVE pages only, via Blogger Trash)",
      summary: { lockedLiveTargets: okList.length, skippedDraftsOrNotFound: acc.length - okList.length },
      message: "**`useTrash=true` on LIVE pages only** (`GET` + `useTrash=true` on Blogger — recoverable in Blogger Trash for ~30 days!). NEVER uses permanent delete on LIVE pages, NEVER touches `DRAFT` pages or pages not on your list.\n\nType **`TRASH " + okList.length + "`** in the confirmation box in Control Center when you Apply.",
      columns: ["PAGE ID", "Blogger status", "Page title", "Inner `NAME:` on page", "Plan", "Live URL"], rows: acc.slice(0, 80).map(function (r) { return [r.pageId, r.status, r.title, r.inner, r.msg, r.url || ""]; }),
      lockCountForUi: okList.length, typedPhraseForUi: "TRASH " + okList.length
    };
  }

  var lockG = spGet("BV2_GUARD_TRASH");
  if (!lockG || !lockG.ids) return { ok: false, needsPreview: true, error: "Run Preview Guarded Trash first (so your PAGE IDs are verified and locked before applying!)." };
  var n = lockG.ids.length, wantT = "TRASH " + n;
  if (!p.cursor && text(p.typedConfirm || "") !== wantT) return { ok: false, needConfirmText: true, error: "Type exactly `" + wantT + "` to move the " + n + " locked LIVE PAGE IDs to Blogger Trash." };
  var t0 = Date.now(), cur = p.cursor && typeof p.cursor === "object" ? p.cursor : { idx: 0, done: 0, skip: 0, errs: [] }, ix = Number(cur.idx || 0), arrG = lockG.ids;
  for (; ix < arrG.length; ix++) {
    if (ix > Number(cur.idx || 0) && Date.now() - t0 > CFG.WORK_BUDGET_MS - 3000) break;
    var gp = bGetPage(arrG[ix], m);
    if (!gp.ok || !gp.data || up(gp.data.status || "LIVE") !== "LIVE") { cur.skip++; continue; } // LIVE ONLY — double-verified before DELETE!
    var dr = bTrashLive(arrG[ix], m);
    if (dr.ok || dr.status === 404) cur.done++;
    else { cur.skip++; cur.errs.push(arrG[ix] + " HTTP " + dr.status + ": " + dr.message); }
  }
  if (ix < arrG.length) return { ok: true, done: false, nextCursor: { idx: ix, done: cur.done, skip: cur.skip, errs: cur.errs }, summary: { movedSoFar: cur.done, remaining: arrG.length - ix }, message: "Guarded Trash running (`useTrash=true` on verified LIVE pages only)..." };
  spDel("BV2_GUARD_TRASH");
  logRow(p.by || "guard", "GUARDED TRASH PAGES", "Moved " + cur.done + " LIVE page(s) to Blogger Trash (`useTrash=true`). Zero hard-deletes, zero drafts touched.");
  flushLogs();
  return { ok: true, done: true, mode: "done", title: "Guarded Trash — DONE (in Blogger Trash)", summary: { movedToBloggerTrash: cur.done, skippedBecauseNotLive: cur.skip }, message: "Moved **" + cur.done + "** LIVE page(s) to Blogger Trash (`useTrash=true`) from the exact PAGE IDs you supplied and previewed. You can restore them in Blogger Dashboard → Pages → Trash! No DRAFT pages were touched.", links: [{ label: "Open V2 RUN LOG", url: v2TabUrl("RUN LOG") }] };
}

// Para sa "View V2 Tabs" section sa ilalim ng UI (`Blogger Auto V2` data inspector — 100% READ-ONLY sa V2 workbook lang!):
function actionReadTabView(p) {
  var name = text(p.tab || "STUDENTS"), sp = specForTab(name);
  if (!sp || name === "START HERE") {
    // Support any of the 23 known spec tabs only (safe whitelist — hindi arbitrary sheet sa ibang ID!):
    return { ok: false, error: "The tab `" + name + "` is not among the allowed V2 tabs of this script." };
  }
  var tCols = (name === "STUDENTS") ? ST_TEXT_COLS : [];
  var g = readV2Table(name, sp.headers.length, tCols), allRows = [];
  for (var i = 0; i < g.rows.length; i++) if (g.rows[i].some(function (x) { return text(x) !== ""; })) allRows.push(g.rows[i].slice(0, sp.headers.length));

  var qS = up(p.search || ""), filtered = qS ? allRows.filter(function (r) { return up(r.join(" ")).indexOf(qS) >= 0; }) : allRows;
  var pageIdx = Math.max(0, Number(p.page || 0) || 0), pageSz = 30, sliceRows = filtered.slice(pageIdx * pageSz, (pageIdx + 1) * pageSz);
  return {
    ok: true, tab: name, columns: sp.headers, rows: sliceRows, totalMatching: filtered.length, totalRows: allRows.length, page: pageIdx, pageSize: pageSz,
    hasPrev: pageIdx > 0, hasNext: (pageIdx + 1) * pageSz < filtered.length, v2TabUrl: v2TabUrl(name)
  };
}

// List ng mga `GROUPS` o unique batches na nasa `PROGRAM` mirror (o `STUDENTS`) para sa dropdown sa UI:
function actionOptions() {
  var m = settingsMap(), pr = getProgramMirrorRows(m), groupsSeen = {}, groupsList = [];
  pr.rows.forEach(function (r) { var g = text(r.group); if (g && !groupsSeen[g]) { groupsSeen[g] = true; groupsList.push(g); } });
  groupsList.sort();

  var st = readStudents().list, sScopes = {}, stB = {};
  st.forEach(function (s) {
    var pc = programCodeOf(s.program) || up(s.program);
    if (pc) sScopes[pc] = (sScopes[pc] || 0) + 1;
    if (s.batch) {
      if (!stB[s.batch]) stB[s.batch] = { total: 0, withPage: 0, qrSaved: 0, pass: 0, fail: 0, withCert: 0 };
      var e = stB[s.batch]; e.total++; if (s.pageId) e.withPage++; if (s.qrFileId && s.qrStatus === "SAVED") e.qrSaved++; if (up(s.result) === "PASSED") e.pass++; if (up(s.result) === "FAILED") e.fail++; if (s.certNo) e.withCert++;
    }
  });

  // Email programs summary para alam agad kung aling programs ang `READY` at aling BLOKADO (hal. `CFAS` o `QB&XA`):
  var epInfo = [];
  try {
    var tbl = readEmailTables();
    Object.keys(PROGRAM_NAMES).forEach(function (code) {
      var prObj = tbl.programs[code] || {};
      var missing = ["programName", "examName", "designation", "formsLink", "membershipEmail", "applicationSubject"].filter(function (k) { return !text(prObj[k]); });
      epInfo.push({ code: code, name: text(prObj.programName) || PROGRAM_NAMES[code], readyForEmails: !!prObj.program && missing.length === 0, missingCount: prObj.program ? missing.length : 6, hasFbLink: !!prObj.fbGroupLink });
    });
  } catch (e) {}

  return {
    ok: true, blogId: sVal(m, "BLOG_ID", CFG.BLOG_ID_DEFAULT), blogUrl: sVal(m, "BLOG_URL", CFG.BLOG_URL_DEFAULT),
    v2SpreadsheetId: CFG.V2_SS_ID, v2Url: "https://docs.google.com/spreadsheets/d/" + CFG.V2_SS_ID + "/edit",
    qrFolderId: sVal(m, "QR_FOLDER_ID", CFG.QR_FOLDER_DEFAULT), qrFolderUrl: "https://drive.google.com/drive/folders/" + sVal(m, "QR_FOLDER_ID", CFG.QR_FOLDER_DEFAULT),
    intakeSourceId: sVal(m, "INTAKE_SOURCE_ID", CFG.INTAKE_SOURCE_DEFAULT), intakeMasterId: sVal(m, "INTAKE_MASTER_ID", CFG.MASTER_SOURCE_DEFAULT), updatesSourceId: sVal(m, "UPDATES_SOURCE_ID", CFG.UPDATES_SOURCE_DEFAULT),
    activeProgram: sVal(m, "ACTIVE_PROGRAM", "CSA"), activeBatch: sVal(m, "ACTIVE_BATCH", "CSA BATCH 18"), paused: isPaused(),
    logoUrl: sVal(m, "LOGO_URL", ""), passwordMode: up(sVal(m, "PASSWORD_MODE", "PRESERVE")) || "PRESERVE",
    programs: Object.keys(PROGRAM_NAMES).map(function (code) { return { code: code, name: PROGRAM_NAMES[code] }; }),
    groups: groupsList, groupsFromMirror: groupsList.length, groupsSourceNote: groupsList.length ? "from the V2 `PROGRAM` mirror (`GROUPS` col D — mirrored from `INTAKE_MASTER_ID` " + sVal(m, "INTAKE_MASTER_ID", CFG.MASTER_SOURCE_DEFAULT).slice(0, 6) + "…)" : "No rows yet in the V2 `PROGRAM` mirror — click `Sync SOURCE & PROGRAM (GROUPS) to V2 Mirrors` on the Setup tab first to load `GROUPS` (from `18Rk` PROGRAM — `1Yzru0` has no `PROGRAM` tab)!",
    scopesOnStudents: stB, emailProgramsSummary: epInfo
  };
}


// ===================== FILE: 13_doPost_routing.js =====================
// ======================================================================
// 13. WEB APP `doPost` ROUTER (connection ng Control Center `api/blogger-v2.js`!)
//     AT SEED MENU SETUP TOKEN (`setupWebToken` — isang beses lang i-Run mo para sa token!)
// ======================================================================

// Routing table — lahat ng inaakala ng Control Center front-end na actions.
// Bawat isa ay dito sa Apps Script ang pumapasok — si Control Center ang front-end (`/api/blogger-v2` proxy lang ang Vercel, walang sariling business logic dun!).
var BV2_ACTIONS = {
  options: function (p) { return actionOptions(); },
  setupTabs: function (p) { return actionSetupTabs(); },
  loadRefs: function (p) { return actionLoadRefs(); },
  health: function (p) { return actionHealth(); },
  syncSource: function (p) { return actionSyncSource(); },
  refreshMaps: function (p) { return actionRefreshMaps(p); },

  previewPoster: function (p) { return actionPreviewPoster(p); },
  buildPoster: function (p) { return actionBuildPoster(p); },
  buildThisWeek: function (p) { return actionBuildThisWeek(p); },

  previewForBloggerList: function (p) { p.dryRun = true; return actionForBloggerList(p); },
  applyForBloggerList: function (p) { p.dryRun = false; return actionForBloggerList(p); },
  syncPages: function (p) { return actionSyncPages(p); },
  previewCreatePages: function (p) { return actionPreviewCreatePages(p); },
  createPages: function (p) { return actionCreatePages(p); },

  previewQr: function (p) { return actionPreviewQr(p); },
  createQr: function (p) { return actionCreateQr(p); },

  previewResultsLink: function (p) { p.dryRun = true; return actionImportResultsLink(p); },
  importResultsLink: function (p) { p.dryRun = false; return actionImportResultsLink(p); },
  previewResultsTab: function (p) { p.dryRun = true; return actionImportResultsTab(p); },
  importResultsTab: function (p) { p.dryRun = false; return actionImportResultsTab(p); },

  previewEmails: function (p) { return actionPreviewEmails(p); },
  sendEmails: function (p) { return actionSendEmails(p); },

  previewBloggerUpdates: function (p) { p.dryRun = true; return actionBloggerUpdatesPlan(p); },
  applyBloggerUpdates: function (p) { p.dryRun = false; return actionBloggerUpdatesPlan(p); },

  previewDeleteFailed: function (p) { return actionPreviewDeleteFailed(p); },
  applyDeleteFailed: function (p) { return actionApplyDeleteFailed(p); },

  certCheck: function (p) { return actionCertCheck(p); },
  certExport: function (p) { return actionCertExport(p); },

  previewDates: function (p) { return actionPreviewDates(p); },
  applyDates: function (p) { return actionApplyDates(p); },

  openRunLog: function (p) { return actionOpenRunLog(); },
  pauseQueue: function (p) { return actionTogglePause(true); },
  resumeQueue: function (p) { return actionTogglePause(false); },

  previewGuardedTrash: function (p) { p.dryRun = true; return actionGuardedTrash(p); },
  applyGuardedTrash: function (p) { p.dryRun = false; return actionGuardedTrash(p); },

  readTab: function (p) { return actionReadTabView(p); }
};

// Standard JSON response ng Web App. (`ContentService` sa GAS ay nagre-return ng 200 + redirect sa `googleusercontent.com`,
// kung saan nakapaloob ang JSON ng `doPost`.)
function respondJson(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  LOG_Q = [];
  var out;
  try {
    var raw = (e && e.postData && e.postData.contents) ? String(e.postData.contents) : "{}";
    var body = {};
    try { body = raw.trim() ? JSON.parse(raw) : {}; } catch (jErr) { return respondJson({ ok: false, error: "Invalid JSON body on `doPost` request: " + String(jErr.message || jErr) }); }

    // 1) AUTH GATE: Secret token mula sa `BLOGGER_V2_GAS_TOKEN` sa Vercel vs `BV2_API_SECRET` sa Script Properties ng Apps Script!
    var props = PropertiesService.getScriptProperties(), expected = text(props.getProperty("BV2_API_SECRET"));
    var given = text(body.token || (e && e.parameter && e.parameter.token) || "");
    if (!expected) {
      return respondJson({
        ok: false, needsSecretSetup: true,
        error: "The Apps Script engine is already pasted in your workbook, BUT `BV2_API_SECRET` is not set in Script Properties yet! To connect Control Center: in the Apps Script editor, select the function **`setupWebToken`** in the dropdown at the top and click **`Run`** (`▶`). A popup will show your secret token — copy it and add it to Vercel Environment Variables as `BLOGGER_V2_GAS_TOKEN` (and put your Web App `/exec` URL as `BLOGGER_V2_GAS_URL`), then Redeploy on Vercel."
      });
    }
    if (!given || given !== expected) {
      return respondJson({ ok: false, badSecret: true, error: "The `BLOGGER_V2_GAS_TOKEN` in Vercel does not match `BV2_API_SECRET` in Apps Script! Make sure they are identical values in Vercel Environment Variables (Production and Preview), then Redeploy." });
    }

    var act = text(body.action || "options");
    if (act === "bv2_version") return respondJson({ ok: true, engine: "ACTI BLOGGER AUTO V2 — Apps Script GS Engine", version: "2.0.0", spreadsheetId: CFG.V2_SS_ID });

    var fn = BV2_ACTIONS[act];
    if (!fn) return respondJson({ ok: false, error: "The Apps Script engine does not recognize the action `" + act + "`. Your `Code.gs` in V2 Apps Script may be an older version! Supported actions here: " + Object.keys(BV2_ACTIONS).join(", ") });

    out = fn(body) || { ok: true, title: act, message: "Done." };
    // External spreadsheet safety reminder sa summary:
    if (!out.message && out.title) out.message = out.title;
    flushLogs();
    out.v2WorkbookUrl = "https://docs.google.com/spreadsheets/d/" + CFG.V2_SS_ID + "/edit";
    return respondJson(out);
  } catch (err) {
    var stack = (err && err.stack) ? String(err.stack).split("\n").slice(0, 4).join("\n") : "";
    try { logRow("engine", "ERROR", String(err && err.message || err) + "\n" + stack); flushLogs(); } catch (eL) {}
    return respondJson({
      ok: false,
      error: String(err && err.message ? err.message : err),
      detail: stack,
      message: "Apps Script engine error: " + String(err && err.message ? err.message : err)
    });
  }
}

// Read-only status ping for `GET` requests on `/exec`. Runs NO actions and NEVER writes to
// Sheets, Blogger, or Drive — only lets you (or a health probe) confirm in a browser tab that
// the Web App is deployed publicly (`Anyone`) and running the expected build instead of showing
// a Google Sign-in page. Actual work still runs ONLY through token-authenticated `doPost`.
var BV2_BUILD_TAG = "2026-12-21-bridge-setup1";
function doGet() {
  return respondJson({
    ok: true,
    bridgeReady: true,
    service: "ACTI Blogger Auto V2 Bridge",
    version: "2.0.0",
    buildTag: BV2_BUILD_TAG,
    spreadsheetId: CFG.V2_SS_ID,
    note: "Web App endpoint is live and reachable. Control Center calls doPost (POST) with the bridge token. No actions run on GET."
  });
}

// ==================== ONE-CLICK CONNECT HELPER (run ONCE in Apps Script editor) ====================
// Isang beses i-Run ang `setupBridge` mula sa Apps Script dropdown (o sa `BLOGGER V2` menu ng sheet):
//   1) Gumagawa (o kinukuhang muli kung meron na para hindi mag-iba ang token!) ng `BV2_API_SECRET`.
//   2) Nagti-`Setup Tabs`, tinutulungan ang `SCHOOLS`/`COURSES` kung kulang (laging non-destructive).
//   3) Nagti-`Sync SOURCE & PROGRAM` sa V2 workbook (external `1Yzru0` at `18Rk` ay READ-ONLY pa rin!)
//      at `Refresh MAPS` (suggestions lang sa V2 `maps` tab) para pagpasok mo sa Control Center ay
//      may laman na agad ang V2 mirrors, batches dropdowns, at tab viewer!
//   4) Tumatatakbo ng `Health Check` (kasama ang Blogger Admin check).
//   5) Isinusulat ang token sa `SETTINGS!F2` at ang summary sa `SETTINGS!F4:F5`. Hindi mo na kailangang
//      mag-copy ng token! Ikaw na lang ang magpa-paste ng `/exec` Web App URL sa dilaw na cell na `SETTINGS!F3`.
function setupBridge() {
  var props = PropertiesService.getScriptProperties();
  var token = text(props.getProperty("BV2_API_SECRET"));
  if (!token) {
    token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, "");
    props.setProperty("BV2_API_SECRET", token);
  }

  var m = settingsMap();
  var sSh = v2Sheet("SETTINGS", true);
  var notes = [], syncSummary = "", healthPass = false, bloggerDetail = "", mapSummary = "";

  function paintHandoff(statusText) {
    sSh.getRange("E1").setValue("CONTROL CENTER BRIDGE (AUTO)").setFontWeight("bold").setBackground("#1a73e8").setFontColor("#ffffff");
    sSh.getRange("F1").setValue("Handled by setupBridge — helper cells only (engine reads columns A–B only)").setBackground("#e8f0fe");
    sSh.getRange("E2").setValue("BV2_TOKEN (auto)").setFontWeight("bold");
    sSh.getRange("F2").setValue(String(token)).setNumberFormat("@").setBackground("#e6f4ea");
    sSh.getRange("E3").setValue("Web App /exec URL → paste in F3").setFontWeight("bold");
    sSh.getRange("F3").setNumberFormat("@").setBackground("#fff9c4").setFontWeight("bold");
    sSh.getRange("E4").setValue("setupBridge status").setFontWeight("bold");
    sSh.getRange("F4").setValue(statusText || "Running...");
    sSh.getRange("E5").setValue("Blogger API / Blog Admin status").setFontWeight("bold");
    SpreadsheetApp.flush();
  }
  paintHandoff("Running setupBridge... please keep this tab open (about 30–90 seconds for initial SOURCE mirror).");

  try { actionSetupTabs(); notes.push("tabs OK"); } catch (eT) { notes.push("setupTabs note: " + String(eT && eT.message || eT)); }

  try {
    var sCnt = Math.max(0, (v2Sheet("SCHOOLS", true).getLastRow() || 1) - 1);
    var cCnt = Math.max(0, (v2Sheet("COURSES", true).getLastRow() || 1) - 1);
    if (sCnt < SEED_SCHOOLS.length || cCnt < SEED_COURSES.length) {
      actionLoadRefs(); notes.push("seeded 136 SCHOOLS & 127 COURSES");
    } else {
      notes.push("SCHOOLS=" + sCnt + ", COURSES=" + cCnt + " already present");
    }
  } catch (eL) { notes.push("loadRefs note: " + String(eL && eL.message || eL)); }

  try {
    var sRes = actionSyncSource();
    var sm = (sRes && sRes.summary) || {};
    syncSummary = (sm.sourceRowsMirrored || 0) + " SOURCE rows & " + (sm.programRowsMirrored || 0) + " PROGRAM rows mirrored into V2 (" + (sm.groupsCount || 0) + " batches)";
  } catch (eS) { syncSummary = "Mirror sync note: " + String(eS && eS.message || eS) + " (you can click Sync SOURCE & PROGRAM in Control Center once linked)."; }

  try {
    var mRes = actionRefreshMaps({ by: "setupBridge" });
    var mm = (mRes && mRes.summary) || {};
    mapSummary = (mm.reviewRows || 0) + " review row(s) in V2 `maps` (suggestions only)";
  } catch (eM) { mapSummary = "Maps refresh note: " + String(eM && eM.message || eM); }

  try {
    var hRes = actionHealth();
    healthPass = !!(hRes && hRes.pass);
    var list = (hRes && hRes.checks) || [];
    for (var i = 0; i < list.length; i++) {
      if (/Blogger API/i.test(list[i].label || "")) { bloggerDetail = String(list[i].detail || "") + (list[i].ok ? " [OK]" : " [NEEDS ACTION]"); break; }
    }
  } catch (eH) { bloggerDetail = "Health check note: " + String(eH && eH.message || eH); }

  var who = "";
  try { who = Session.getEffectiveUser().getEmail() || currentEmail(); } catch (eW) { who = currentEmail(); }
  var acctNote = (who === "management@actinst.com") ? "" :
    ("⚠️ WRONG ACCOUNT WARNING: setupBridge ran as " + who + ", but the engine must be deployed as management@actinst.com " +
     "(the owner of V2, 16ZF, and QR folder, with Blogger Admin access). Please switch to management@actinst.com in your browser, " +
     "re-open Extensions > Apps Script from the V2 sheet, re-run setupBridge, and Deploy with Execute as = Me (management@actinst.com).");
  var summaryText = "DONE (" + notes.join("; ") + ") — " + (syncSummary || "sync checked") + " — " + (mapSummary || "maps checked");
  paintHandoff(summaryText);
  sSh.getRange("F5").setValue(bloggerDetail || "Not checked").setBackground(bloggerDetail && bloggerDetail.indexOf("[OK]") >= 0 ? "#e6f4ea" : "#fce8b2");
  try { SpreadsheetApp.flush(); } catch (eF) {}

  try { logRow("setup", "ONE-CLICK BRIDGE SETUP (setupBridge)", "Run by " + who + ". " + summaryText); flushLogs(); } catch (eLog) {}

  var msg = "✅ SETUP BRIDGE DONE! Running account: " + who + "\n\n" +
    (acctNote ? acctNote + "\n\n" : "") +
    "• Secret token saved in Script Properties AND auto-filled in `SETTINGS!F2` (you never have to copy it!).\n" +
    "• " + syncSummary + "\n\n" +
    (bloggerDetail ? "BLOGGER CHECK: " + bloggerDetail + "\n\n" : "") +
    "LAST TWO STEPS TO CONNECT CONTROL CENTER:\n" +
    "1) Click `Deploy` (top right) → `New deployment` → click the gear icon and choose `Web app`:\n" +
    "   • `Execute as` = **Me** (must be this account: `" + who + "`)\n" +
    "   • `Who has access` = **Anyone**\n" +
    "   Click `Deploy` and `Authorize access` if asked.\n\n" +
    "2) Copy the **Web App URL** (`https://script.google.com/macros/s/.../exec`) and **paste it into cell `SETTINGS!F3`** (the yellow box on the `SETTINGS` tab of this sheet).\n\n" +
    "That's all — your assistant reads `F2` and `F3` from the sheet and links Vercel + Control Center for you automatically! Just reply 'done' here after pasting it into F3.";

  Logger.log(msg);
  try { SpreadsheetApp.getUi().alert("Blogger Auto V2 — Bridge Setup Done", msg, SpreadsheetApp.getUi().ButtonSet.OK); } catch (eUi) {}
  return { ok: true, tokenSaved: true, summary: summaryText, blogger: bloggerDetail };
}

// ---------------- Paano ma-setup ang Secret token (madali para sa user!) ----------------

// I-Run mo ito ONCE mula sa Apps Script editor dropdown (`setupWebToken` → `▶ Run`) — hindi ito nagsesend sa labas ng kaklase mo!
function setupWebToken() {
  var props = PropertiesService.getScriptProperties(), current = text(props.getProperty("BV2_API_SECRET"));
  var fresh = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, "");
  props.setProperty("BV2_API_SECRET", fresh);
  var msg = "✅ SECRET TOKEN FOR CONTROL CENTER GENERATED!\n\n" +
    "Put these two values in **Vercel → Project `controlcenter` → Settings → Environment Variables**:\n\n" +
    "1) Name: `BLOGGER_V2_GAS_TOKEN` (for Production and Preview)\n   Value: **`" + fresh + "`**\n\n" +
    "2) Name: `BLOGGER_V2_GAS_URL` — paste your **Web App URL (`/exec`)** from `Deploy → Manage deployments` (e.g. `https://script.google.com/macros/s/.../exec`)!\n\n" +
    "⚠️ IMPORTANT FOR YOUR WEB APP DEPLOYMENT:\n" +
    "• `Deploy as` / Type = **Web app**\n" +
    "• `Execute as` = **Me** (`" + currentEmail() + "` — this account must be Blog Admin on `acti-passers.com`!)\n" +
    "• `Who has access` = **Anyone** (so the Vercel server of Control Center can reach it — **it stays protected by this secret token**; requests without a valid token are refused!).\n\n" +
    "This token is also printed in the **Execution log** below (`BV2_TOKEN:`).";
  Logger.log("BV2_TOKEN: " + fresh);
  try { SpreadsheetApp.getUi().alert("Blogger Auto V2 — Web App Token Ready", msg, SpreadsheetApp.getUi().ButtonSet.OK); } catch (e) {}
  return fresh;
}

// Optional helper para mag-reset ng token kung naka-share na nang hindi sinasadya:
function resetWebToken() { return setupWebToken(); }

// Munting menu sa mismong `ACTI BLOGGER V2` sheet (`onOpen` lang — para sa 2 basic non-Blogger tools kung nasa Google Sheet ka):
function onOpen() {
  try {
    SpreadsheetApp.getUi().createMenu("BLOGGER V2")
      .addItem("1. Setup Tabs & Headers (V2 only)", "bv2SheetSetupTabs")
      .addItem("2. Load SCHOOLS (136) & COURSES (127)", "bv2SheetLoadRefs")
      .addSeparator()
      .addItem("⭐ Connect Control Center (One-Click Setup)", "setupBridge")
      .addSeparator()
      .addItem("🔗 Setup Web App Token for Control Center", "setupWebToken")
      .addToUi();
  } catch (e) {}
}
function bv2SheetSetupTabs() {
  var r = actionSetupTabs();
  try { SpreadsheetApp.getUi().alert(r.title, r.message, SpreadsheetApp.getUi().ButtonSet.OK); } catch (e) {}
  return r;
}
function bv2SheetLoadRefs() {
  var r = actionLoadRefs();
  try { SpreadsheetApp.getUi().alert(r.title, r.message, SpreadsheetApp.getUi().ButtonSet.OK); } catch (e) {}
  return r;
}

