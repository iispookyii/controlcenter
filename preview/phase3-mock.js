/* A stand-in for /api/blogger, used only by preview/phase3.html so the Phase 3
   screen can be looked at without a workbook. It answers the same shapes the
   route answers; nothing here is written to production. */
(function () {
  "use strict";

  var f = function (key, label, value, now, changed) {
    return { key: key, label: label, value: value, now: now, changed: changed };
  };

  var DATA = {
    sheetId: "1lMWQWq1TUuvTmde0LSH9CYRScnOMbiJ7UFnNIA3pPsw",
    blogId: "7849997954804289339",
    blogUrl: "https://www.acti-passers.com",
    photoFolderId: "1Folder0000000000000000",
    qrFolderId: "135kJ6uzuOXWnLm6hi2FHzJAFOoVI6CT5",
    photoWidth: 400,
    logoUrl: "",
    allowOtherPhotos: false,
    google: { sheets: "user", drive: "service-account", blogger: "user", serviceAccount: "control-center@automatic-vent-516723-r1.iam.gserviceaccount.com" },
    settings: { membershipPassword: "123123" },
    counts: { rows: 0, pending: 0, updated: 0, errors: 0, noPageId: 0, incomplete: 0, batches: 2, pages: 0, students: 0, pagesOutsideBatches: 0 },
    programs: {},
    updates: [],
    dates: [],
    log: []
  };

  var DETAILS = {
    ok: true, program: "NCB", batch: "153", total: 6, toUpdate: 4, ready: 2, note: "nothing is written here",
    fields: ["NAME", "CERTIFICATION PROGRAM", "MEMBERSHIP NUMBER", "FINAL GRADE", "PASSWORD", "PICTURE", "SINCE", "VALID UNTIL", "DATE OF MEMBERSHIP"],
    rows: [
      {
        row: 2, fullName: "MABELLE PRINCESS CASTRO", email: "castro.mpe@gmail.com", program: "NCB", batch: "153",
        action: "update", pageId: "3876164650486634502", url: "https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html",
        changes: ["MEMBERSHIP NUMBER", "FINAL GRADE", "PICTURE"], changeCount: 3, notes: [],
        fields: [
          f("name", "NAME", "MABELLE PRINCESS CASTRO", "MABELLE PRINCESS CASTRO", false),
          f("program", "CERTIFICATION PROGRAM", "CERTIFIED BOOKKEEPING", "CERTIFIED BOOKKEEPING", false),
          f("membershipNo", "MEMBERSHIP NUMBER", "26CP10D00300", "FOR UPDATE", true),
          f("finalGrade", "FINAL GRADE", "88.00%", "FOR UPDATE", true),
          f("password", "PASSWORD", "Cas300", "Cas300", false),
          f("picture", "PICTURE", "https://lh3.googleusercontent.com/d/1CastroPoster00000000000=w400", "https://lh3.googleusercontent.com/d/1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP=w400", true),
          f("since", "SINCE", "Nov 29, 2026", "Nov 29, 2026", false),
          f("validUntil", "VALID UNTIL", "Nov 29, 2028", "Nov 29, 2028", false),
          f("dateOfMembership", "DATE OF MEMBERSHIP", "Nov 29, 2026", "Nov 29, 2026", false)
        ],
        onPage: { picture: "https://lh3.googleusercontent.com/d/1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP=w400", name: "MABELLE PRINCESS CASTRO", program: "CERTIFIED BOOKKEEPING" }
      },
      {
        row: 3, fullName: "KHATRISSE JOY U. ABO", email: "abo.khatrisse@gmail.com", program: "NCB", batch: "153",
        action: "update", pageId: "1635083176937059449", url: "https://www.acti-passers.com/p/khatrisse-joy-u-abo-ncb.html",
        changes: ["FINAL GRADE"], changeCount: 1, notes: ["no poster: the page keeps the 2x2"],
        fields: [
          f("name", "NAME", "KHATRISSE JOY U. ABO", "KHATRISSE JOY U. ABO", false),
          f("program", "CERTIFICATION PROGRAM", "CERTIFIED BOOKKEEPING", "CERTIFIED BOOKKEEPING", false),
          f("membershipNo", "MEMBERSHIP NUMBER", "26CP10D00301", "26CP10D00301", false),
          f("finalGrade", "FINAL GRADE", "90.00%", "FOR UPDATE", true),
          f("password", "PASSWORD", "Abo301", "Abo301", false),
          f("picture", "PICTURE", "https://lh3.googleusercontent.com/d/1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP=w400", "https://lh3.googleusercontent.com/d/1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP=w400", false),
          f("since", "SINCE", "Nov 29, 2026", "Nov 29, 2026", false),
          f("validUntil", "VALID UNTIL", "Nov 29, 2028", "Nov 29, 2028", false),
          f("dateOfMembership", "DATE OF MEMBERSHIP", "Nov 29, 2026", "Nov 29, 2026", false)
        ],
        onPage: null
      },
      {
        row: 4, fullName: "ROSE MAY DONAN", email: "donanrosemay@gmail.com", program: "NCB", batch: "153",
        action: "create", pageId: "", url: "", changes: [], changeCount: 0, notes: ["no page yet"],
        fields: [
          f("name", "NAME", "ROSE MAY DONAN", "", true),
          f("program", "CERTIFICATION PROGRAM", "CERTIFIED BOOKKEEPING", "", true),
          f("membershipNo", "MEMBERSHIP NUMBER", "26CP10D00302", "", true),
          f("finalGrade", "FINAL GRADE", "85.50%", "", true),
          f("password", "PASSWORD", "Don302", "", true),
          f("picture", "PICTURE", "https://lh3.googleusercontent.com/d/1DonanPoster000000000=w400", "", false),
          f("since", "SINCE", "Nov 29, 2026", "", true),
          f("validUntil", "VALID UNTIL", "Nov 29, 2028", "", true),
          f("dateOfMembership", "DATE OF MEMBERSHIP", "Nov 29, 2026", "", true)
        ],
        onPage: null
      },
      {
        row: 5, fullName: "ANGIE MAE P. ROMANDA", email: "romanda.angie@gmail.com", program: "NCB", batch: "153",
        action: "update", pageId: "8147294305584073810", url: "https://www.acti-passers.com/p/angie-mae-p-romanda-ncb.html",
        changes: ["MEMBERSHIP NUMBER", "PASSWORD"], changeCount: 2, notes: [],
        fields: [
          f("name", "NAME", "ANGIE MAE P. ROMANDA", "ANGIE MAE P. ROMANDA", false),
          f("program", "CERTIFICATION PROGRAM", "CERTIFIED BOOKKEEPING", "CERTIFIED BOOKKEEPING", false),
          f("membershipNo", "MEMBERSHIP NUMBER", "26CP10D00303", "", true),
          f("finalGrade", "FINAL GRADE", "92.00%", "92.00%", false),
          f("password", "PASSWORD", "Rom304", "", true),
          f("picture", "PICTURE", "https://lh3.googleusercontent.com/d/1RomandaPoster0000000=w400", "https://lh3.googleusercontent.com/d/1RomandaPoster0000000=w400", false),
          f("since", "SINCE", "Nov 29, 2026", "Nov 29, 2026", false),
          f("validUntil", "VALID UNTIL", "Nov 29, 2028", "Nov 29, 2028", false),
          f("dateOfMembership", "DATE OF MEMBERSHIP", "Nov 29, 2026", "Nov 29, 2026", false)
        ],
        onPage: null
      },
      {
        row: 6, fullName: "JOSHUA JOSEPH PUNO", email: "puno.joshua@gmail.com", program: "NCB", batch: "153",
        action: "none", pageId: "7000000000000000009", url: "https://www.acti-passers.com/p/joshua-joseph-puno-ncb.html",
        changes: [], changeCount: 0, notes: [],
        fields: [
          f("name", "NAME", "JOSHUA JOSEPH PUNO", "JOSHUA JOSEPH PUNO", false),
          f("program", "CERTIFICATION PROGRAM", "CERTIFIED BOOKKEEPING", "CERTIFIED BOOKKEEPING", false),
          f("membershipNo", "MEMBERSHIP NUMBER", "26CP10D00304", "26CP10D00304", false),
          f("finalGrade", "FINAL GRADE", "87.00%", "87.00%", false),
          f("password", "PASSWORD", "Pun305", "Pun305", false),
          f("picture", "PICTURE", "https://lh3.googleusercontent.com/d/1PunoPoster0000000000=w400", "https://lh3.googleusercontent.com/d/1PunoPoster0000000000=w400", false),
          f("since", "SINCE", "Nov 29, 2026", "Nov 29, 2026", false),
          f("validUntil", "VALID UNTIL", "Nov 29, 2028", "Nov 29, 2028", false),
          f("dateOfMembership", "DATE OF MEMBERSHIP", "Nov 29, 2026", "Nov 29, 2026", false)
        ],
        onPage: null
      },
      {
        row: 7, fullName: "HANNY JOY R. AGUILA", email: "hannyaguila07@gmail.com", program: "NCB", batch: "153",
        action: "none", pageId: "7000000000000000011", url: "https://www.acti-passers.com/p/hanny-joy-r-aguila-ncb.html",
        changes: [], changeCount: 0, notes: [],
        fields: [
          f("name", "NAME", "HANNY JOY R. AGUILA", "HANNY JOY R. AGUILA", false),
          f("program", "CERTIFICATION PROGRAM", "CERTIFIED BOOKKEEPING", "CERTIFIED BOOKKEEPING", false),
          f("membershipNo", "MEMBERSHIP NUMBER", "26CP10D00305", "26CP10D00305", false),
          f("finalGrade", "FINAL GRADE", "89.50%", "89.50%", false),
          f("password", "PASSWORD", "Agu306", "Agu306", false),
          f("picture", "PICTURE", "https://lh3.googleusercontent.com/d/1AguilaPoster000000000=w400", "https://lh3.googleusercontent.com/d/1AguilaPoster000000000=w400", false),
          f("since", "SINCE", "Nov 29, 2026", "Nov 29, 2026", false),
          f("validUntil", "VALID UNTIL", "Nov 29, 2028", "Nov 29, 2028", false),
          f("dateOfMembership", "DATE OF MEMBERSHIP", "Nov 29, 2026", "Nov 29, 2026", false)
        ],
        onPage: null
      }
    ]
  };

  var BLANKS = {
    ok: true, tab: "NO POSTER", waitingCount: 2, foundCount: 4, programs: 2,
    scopes: [],
    rows: [
      { row: 2, email: "castro.mpe@gmail.com", fullName: "MABELLE PRINCESS CASTRO", program: "NCB", batch: "153",
        whatIsWritten: "the 2x2 picture", note: "updated, but the picture on the page is the 2x2: no poster was found",
        lookedFor: ["CASTRO, MABELLE PRINCESS", "CASTRO", "MABELLE"], foundAt: "", foundOn: "", waiting: true },
      { row: 3, email: "abo.khatrisse@gmail.com", fullName: "KHATRISSE JOY U. ABO", program: "NCB", batch: "153",
        whatIsWritten: "the 2x2 picture", note: "", lookedFor: ["ABO, KHATRISSE JOY U", "ABO"], foundAt: "", foundOn: "", waiting: true },
      { row: 4, email: "donanrosemay@gmail.com", fullName: "ROSE MAY DONAN", program: "NCB", batch: "153",
        whatIsWritten: "no page yet", note: "", lookedFor: ["DONAN, ROSE MAY", "DONAN"], foundAt: "Dec 12, 2026", foundOn: "Dec 12, 2026", waiting: false },
      { row: 5, email: "romanda.angie@gmail.com", fullName: "ANGIE MAE P. ROMANDA", program: "NCB", batch: "153",
        whatIsWritten: "the poster", note: "", lookedFor: ["ROMANDA, ANGIE MAE P", "ROMANDA"], foundAt: "Dec 12, 2026", foundOn: "Dec 12, 2026", waiting: false }
    ],
    waiting: []
  };
  BLANKS.waiting = BLANKS.rows.filter(function (r) { return r.waiting; });

  var RESULTS = {
    ok: true, total: 6, passed: 4, failed: 2, link: "https://docs.google.com/spreadsheets/d/1lEFpK7h-olaqNQ97VRSgbhV6KrzZcDAl/edit#gid=940678327",
    rows: [
      { row: 2, fullName: "MABELLE PRINCESS CASTRO", email: "castro.mpe@gmail.com", program: "NCB", batch: "153", result: "PASSED", grade: "88.00%", examDate: "November 29, 2026" },
      { row: 3, fullName: "KHATRISSE JOY U. ABO", email: "abo.khatrisse@gmail.com", program: "NCB", batch: "153", result: "PASSED", grade: "90.00%", examDate: "November 29, 2026" },
      { row: 4, fullName: "ROSE MAY DONAN", email: "donanrosemay@gmail.com", program: "NCB", batch: "153", result: "PASSED", grade: "85.50%", examDate: "November 29, 2026" },
      { row: 5, fullName: "ANGIE MAE P. ROMANDA", email: "romanda.angie@gmail.com", program: "NCB", batch: "153", result: "PASSED", grade: "92.00%", examDate: "November 29, 2026" },
      { row: 6, fullName: "JOSHUA JOSEPH PUNO", email: "puno.joshua@gmail.com", program: "NCB", batch: "153", result: "FAILED", grade: "70.00%", examDate: "November 29, 2026" },
      { row: 7, fullName: "HANNY JOY R. AGUILA", email: "hannyaguila07@gmail.com", program: "NCB", batch: "153", result: "FAILED", grade: "68.00%", examDate: "November 29, 2026" }
    ]
  };

  var PREVIEW = {
    ok: true, dryRun: true, counts: { create: 1, update: 4, delete: 0, skip: 1 },
    items: DETAILS.rows.map(function (r) {
      return {
        row: r.row, fullName: r.fullName, email: r.email, result: "PASSED",
        action: r.action === "none" ? "skip" : r.action,
        pageId: r.pageId, title: r.fullName + ", NCB", url: r.url,
        status: r.pageId ? "Published" : "Draft",
        pictureFrom: r.row === 2 ? "poster" : "2x2",
        pictureUrl: r.row === 2
          ? "https://lh3.googleusercontent.com/d/1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP=w220"
          : "https://lh3.googleusercontent.com/d/1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy=w220",
        fields: r.changes, notes: r.notes
      };
    }),
    missingPosters: [{ row: 3, fullName: "KHATRISSE JOY U. ABO" }],
    unreadablePosters: []
  };

  var SCOPES = {
    ok: true,
    programs: ["NCB"], batches: ["153"],
    scopes: [{ program: "NCB", batch: "153", total: 6, passed: 4, withNumber: 4 }]
  };

  window.__mockBlogger = {
    blogger: function () { return Promise.resolve({ ok: true, data: DATA }); },
    bloggerAction: function (payload) {
      var action = payload && payload.action;
      if (action === "blogger_details") return Promise.resolve(DETAILS);
      if (action === "posters_blanks") return Promise.resolve(BLANKS);
      if (action === "results_view") return Promise.resolve(RESULTS);
      if (action === "certificates_scopes") return Promise.resolve(SCOPES);
      if (action === "blogger_preview") return Promise.resolve(PREVIEW);
      if (action === "posters_scan") {
        return Promise.resolve({
          ok: true, folderId: "1FolderFromLink00000000", files: 40, folders: 0, rows: 6,
          matches: [
            { row: 2, fullName: "MABELLE PRINCESS CASTRO", program: "NCB", batch: "153", fileId: "1Castro000000000000000", fileName: "CASTRO.png", folder: "BATCH 153", modifiedTime: "2026-12-11T15:30:00.000Z", how: "exact", thumb: "https://lh3.googleusercontent.com/d/1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP=w220", posterUrl: "https://drive.google.com/file/d/1Castro000000000000000/view", already: false },
            { row: 3, fullName: "KHATRISSE JOY U. ABO", program: "NCB", batch: "153", fileId: "1Abo00000000000000000", fileName: "ABO, KHATRISSE JOY.jpg", folder: "BATCH 153", modifiedTime: "2026-12-04T16:36:00.000Z", how: "exact", thumb: "https://lh3.googleusercontent.com/d/1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy=w220", posterUrl: "https://drive.google.com/file/d/1Abo00000000000000000/view", already: false }
          ],
          replaced: [], ambiguous: [],
          missing: [{ row: 3, fullName: "KHATRISSE JOY U. ABO", program: "NCB", batch: "153", reason: "no file in the folder is named after this student" }],
          unmatchedFiles: [], skipped: []
        });
      }
      if (action === "blogger_no_pages") {
        return Promise.resolve({
          ok: true, program: "NCB", batch: "153", total: 6, noPage: 2, havePage: 4, skipped: 0,
          withoutPoster: 2,
          qrFolder: [{ name: "NCB BATCH 153", program: "NCB", batch: "153", url: "https://drive.google.com/drive/folders/1QrRootFolder00000000000" }],
          rows: [
            { row: 4, fullName: "ROSE MAY DONAN", email: "donanrosemay@gmail.com", program: "NCB", batch: "153",
              title: "ROSE MAY DONAN, NCB", posterUrl: "", poster: "none", pictureFrom: "2x2", notes: ["no 2x2 picture"] },
            { row: 7, fullName: "HANNY JOY R. AGUILA", email: "hannyaguila07@gmail.com", program: "NCB", batch: "153",
              title: "HANNY JOY R. AGUILA, NCB", posterUrl: "https://drive.google.com/file/d/1AguilaPoster000000000/view",
              poster: "ok", pictureFrom: "poster", notes: [] }
          ]
        });
      }
      if (action === "blogger_pages_view") {
        return Promise.resolve({
          ok: true, tab: "FOR POSTER (THIS WEEK)", qrRoot: "1QrRootFolder00000000000",
          qrRootUrl: "https://drive.google.com/drive/folders/1QrRootFolder00000000000",
          total: 6, withPage: 4, withoutPage: 2,
          batches: [{ program: "NCB", batch: "153", name: "NCB BATCH 153", total: 6, withPage: 4, withQr: 4,
            folderUrl: "https://drive.google.com/drive/folders/1QrRootFolder00000000000" }],
          pages: DETAILS.rows.map(function (r) {
            return { row: r.row, fullName: r.fullName, email: r.email, program: r.program, batch: r.batch,
              title: r.pageId ? r.fullName + ", NCB" : "", pageId: r.pageId, pageStatus: r.pageId ? "Published" : "",
              url: r.url, qrUrl: r.pageId ? "https://drive.google.com/file/d/1Qr" + r.row + "000000000000000/view" : "", qrStatus: r.pageId ? "SAVED" : "" };
          })
        });
      }
      if (action === "connection_check") {
        return Promise.resolve({
          ok: true,
          sheets: { ok: true, identity: "user", rows: 2400 },
          drive: { ok: true, identity: "service-account", files: 40 },
          blogger: { ok: true, name: "ACTI Passers", url: "https://www.acti-passers.com", pages: 1234 },
          gmail: { ok: true, email: "management@actinst.com", scope: "send-only" }
        });
      }
      return Promise.resolve({ ok: true });
    },
    bloggerPages: function () { return Promise.resolve({ total: 0, found: 0, pages: [] }); },
    bloggerIntake: function () { return Promise.resolve({ ok: true, exists: false, tab: "FOR POSTER (THIS WEEK)", total: 0, ready: 0, blocked: 0, rows: [] }); },
    bloggerEmails: function () { return Promise.resolve({ ok: true, programs: [], institutes: [], templates: [] }); }
  };
})();
