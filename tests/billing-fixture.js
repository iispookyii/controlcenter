/* The Google Sheet "REFUND AND INVOICE REQUEST" as the Sheets API returns it
   (UNFORMATTED_VALUE, dates as serial numbers) — the real tabs, read on
   2026-12-04.  Used by tests/billing.test.js. */

const SHEET_ID = "1CHvXsxWA2fdBTpIgblDf2-YqDIIYkDG2rntjxFEvJJ8";

const TABS = {
  "INVOICE REQUESTS": [
    ["Timestamp", "Email Address", "NAME OF ENROLLEE/STUDENT", "PROGRAM ENROLLED",
      "INVOICE COPY\nNote: If you request a physical invoice after your certificate and membership ID have already been shipped, you will be responsible for the shipping fee.  ",
      "FACEBOOK ACCOUNT NAME", "AMOUNT PAID", "ATTACH PROOF OF PAYMENT", "NAME OF COMPANY/PAYEE",
      "COMPLETE ADDRESS", "TAXPAYER IDENTIFICATION NUMBER (TIN)", "LINE OF BUSINESS", "STATUS"],
    [46358.67198407407, "paghubasanjohe@adzu.edu.ph", "John Carlo Noege E. Paghubasan",
      "CIAS - CERTIFIED INTERNAL AUDIT SPECIALIST", "SCANNED COPY - will send to your facebook messenger",
      "JC PAGHUBASAN", 2900, "https://drive.google.com/open?id=10PotL45sjW1KzlwmXqoC4B9xGDxKW9_g",
      "ATENEO DE ZAMBOANGA UNIVERSITY", "ZONE III, La Purisima, Zamboanga City", "0005678850000", "EDUCATION ",
      "SHIPPED W/ CERT AND ID"],
    ["", "", "", "", "", "", "", "", "", "", "", "", "", "EVERY 30TH"] // a stray note outside the table
  ],
  "REFUND REQUESTS": [
    ["Timestamp", "Email Address", "FULL NAME - (e.g. JUAN CRUZ LUNA)", "FACEBOOK ACCOUNT NAME",
      "PROGRAM ENROLLED", "AMOUNT PAID", "ATTACH PROOF OF PAYMENT", "ATTACH REFUND FORM", "STATUS"],
    [], // a blank row
    [46356.45385136574, "pascua22jasmin@gmail.com", "JAMILA SAN PEDRO PASCUA", "JAMILA PASCUA",
      "CAS - COST ACCOUNTING SPECIALIST, CSA - CERTIFIED ACCOUNTING SYSTEM AUDITOR", 2600,
      "https://drive.google.com/open?id=1m2ATocvS540erZxdlGaT0Q7jhlOUqgtX", "", "ENDORSED TO SUP."],
    [46356.46960601852, "libunganericka75@gmail.com", "JAMILA SAN PEDRO PASCUA", "Jamila Pascua",
      "CSA - CERTIFIED ACCOUNTING SYSTEM AUDITOR", 2600,
      "https://drive.google.com/open?id=18uD8YLyf5F5-L_TE7tD0HdZO8jiQzF6l", "", "ENDORSED TO SUP."]
  ],
  "INVOICE": [
    ["NO.", "DATE", "PAYEE", "COMPANY NAME", "COMPLETE ADDRESS", "TIN", "LINE OF BUSINESS", "PROGRAM", "AMOUNT", "STATUS"],
    [1, 46296, "NICOLE NICART", "COUNTRY FUNDERS FINANCE CORPORATION", "ROPALI PLAZA, ESCRIVA DRIVE, ORTIGAS CENTER, PASIC CITY", "005-070-153", "FINANCING COMPANY", "CBLP - CERTIFIED BUSINESS LAW PARALEGALS", 4500, "FOR SHIPPING"],
    [2, 46280, "HANNAH ARCENA RODAJE", "", "", "", "", "CTP - CHARTERED TAX PROFESSIONAL", "", "FOR SHIPPING"],
    [3, 46259, "JUSTINE RHANE TOLENTINO", "MILESTONE PETROELUM MARKETING CORPORATION", "Unit 506 Textron building 168 Luna Mencias ST Addition Hills San Juan City 1500", "220-989-452", "LOGISTICS", "NCB - NATIONAL CERTIFIED BOOKKEEPER", "2946.43\n350.00", "FOR SHIPPING", "COD"],
    [4, 46326, "COLEEN JAY AMBROCIO", "ESTAMA SUMMIT CORPORATION", "CEBU CITY", "649-289-457-002", "", "CSA - CERTIFIED ACCOUNTING SYSTEM AUDITOR", 4100, "RESOLVED"],
    [5, 46303, "ZSARMAINE LANDAS LAZARO", "", "", "", "", "CFAS - CERTIFIED FUNDAMENTAL ACCOUNTING SPECIALIST", "", "RESOLVED"],
    [6], [7], [8], [9], [10] // numbered rows waiting for an entry
  ],
  "REFUND": [
    ["NAME ", "PROGRAM", "AMOUNT", "5%", "CONVENIENCE FEE", "REFUND AMOUNT", "Column 9", "STATUS", "REMARKS"],
    ["DEONIEL TUMAMBING", "CFAS", 1250, 62.5, 150, 1100, 1095, "REFUNDED", "ENROLLMENT"],
    ["REINZ CELESTE TUSO", "NCB", 3000, 150, 150, 2850, 2845, "REFUNDED", "ENROLLMENT"],
    ["ALEISSA GRACE PRIDAS MONTOYA", "NCB", 3000, 150, 150, 2850, 2845, "REFUNDED", "ENROLLMENT"],
    ["MA JESSICA REGENCIA", "NCB", 3000, 150, 150, 2850, 2845, "REFUNDED", "ENROLLMENT"],
    ["KIARA MARIE JANDOC", "CFMA", 1500, 75, 150, 1350, 1345, "REFUNDED", "ENROLLMENT"],
    ["SAM ILLE", "NCB", 3000, 150, 150, 2850, 2845, "REFUNDED", "ENROLLMENT"],
    ["JEAN BALASA", "CIAS", 1000, 50, 150, 850, 845, "REFUNDED", "ENROLLMENT"],
    ["VAUGHN EUNICE GRACE GERONIMO", "NCB MEMBERSHIP", 3150, 157.5, 150, 3000, 2995, "REFUNDED", "NCB MEMBERSHIP", "JNT FUND KAY EDS WITH AR"],
    [], [], [], [], [], [], [],
    ["REQUEST FOR REFUND FORM"],
    ["https://drive.google.com/file/d/1EajoSh3rAALc4XEfhp5DdpA16jhOxRRN/view?usp=sharing"],
    [],
    ["GOOGLE FORMS - REFUND APPLICATION FORM"],
    ["https://forms.gle/N5Tbu93gAirhcXaA8"]
  ]
};

/* sheetId (gid) of every tab, as the spreadsheet metadata lists them */
const META = [
  { sheetId: 1419820775, title: "INVOICE REQUESTS" },
  { sheetId: 1110743213, title: "REFUND REQUESTS" },
  { sheetId: 0, title: "REFUND" },
  { sheetId: 1484927009, title: "INVOICE" }
];

const clone = (value) => JSON.parse(JSON.stringify(value));

module.exports = { SHEET_ID, TABS, META, clone };
