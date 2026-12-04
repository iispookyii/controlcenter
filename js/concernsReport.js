/* ==========================================================================
   Student Concerns — summary report (the numbers, then the PDF)

   Used by the "Report" tab of the Student Concern Dashboard:

     var report = ConcernsReport.build(tickets, staffNames, { from, to });
     var bytes  = ConcernsReport.toPdf(report, MiniPDF, { preparedBy });

   What the report shows
   - KPI per staff: every ticket resolved in the period adds its complexity
     points and its urgency points (Low = 1, Medium = 2, High = 3). The
     "KPI indicator" is the total; "Demands" is the number of tickets resolved.
   - The resolved concerns of the period (by the date they were resolved).
   - The pending, on-process and needs-more-proof concerns submitted in the
     period, with the category's "Can be handled by" as the admin.
   - The open concerns submitted outside the period, so nothing is hidden.

   Dates are compared as plain "YYYY-MM-DD" text: the server sends the sheet's
   wall-clock time ("2026-12-04 14:48"), which must not be shifted by the
   reader's time zone.
   ========================================================================== */

var ConcernsReport = (function () {
  "use strict";

  var POINTS = { Low: 1, Medium: 2, High: 3 };
  var DEFAULT_LEVEL = "Medium";
  var NOT_RECORDED = "Not recorded";
  var STATUS = {
    PENDING: "Pending",
    NEEDS_INFO: "Needs More Proof/Details",
    ON_PROCESS: "On-Process",
    RESOLVED: "Resolved"
  };

  /* The "Level of Urgency" answers of the form. The form itself cannot be read
     from here (it asks for a Google sign-in), so an answer is matched by its
     wording: the whole answer first, then a part of it. "Not urgent" is listed
     before "urgent" on purpose. Add the exact answers here when the form
     changes; an answer that matches nothing counts as Medium and is flagged. */
  var URGENCY_WORDS = [
    { level: "Low", words: ["not urgent", "non urgent", "low", "low urgency", "minor", "least urgent", "can wait", "no rush"] },
    { level: "Medium", words: ["moderately urgent", "moderate", "medium", "normal", "regular", "standard", "average", "soon"] },
    { level: "High", words: ["very urgent", "extremely urgent", "urgent", "high", "high urgency", "critical", "emergency", "asap", "immediately", "severe"] }
  ];

  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function text(value) { return value === null || value === undefined ? "" : String(value).trim(); }

  /* ---------- levels and points ---------- */

  function complexityLevel(value) {
    var raw = text(value);
    var levels = Object.keys(POINTS);
    for (var i = 0; i < levels.length; i++) {
      if (levels[i].toLowerCase() === raw.toLowerCase()) return { level: levels[i], points: POINTS[levels[i]], known: true, missing: false, raw: raw };
    }
    // the sheet's Complexity cell is empty or holds something else
    return { level: DEFAULT_LEVEL, points: POINTS[DEFAULT_LEVEL], known: false, missing: !raw, raw: raw };
  }

  function urgencyLevel(value) {
    var raw = text(value);
    var words = raw.toLowerCase().replace(/[\s\-_/]+/g, " ").replace(/[^a-z0-9 ]+/g, "").replace(/\s+/g, " ").trim();
    if (!words) return { level: DEFAULT_LEVEL, points: POINTS[DEFAULT_LEVEL], known: true, missing: true, raw: raw };
    var i, j;
    for (i = 0; i < URGENCY_WORDS.length; i++) {
      for (j = 0; j < URGENCY_WORDS[i].words.length; j++) {
        if (URGENCY_WORDS[i].words[j] === words) return { level: URGENCY_WORDS[i].level, points: POINTS[URGENCY_WORDS[i].level], known: true, missing: false, raw: raw };
      }
    }
    // "not so urgent", "less urgent": a negation before the word
    if (/\b(not|no|non|never|least|less)\b/.test(words) && /\b(urgent|priority|important|serious)\b/.test(words)) {
      return { level: "Low", points: POINTS.Low, known: true, missing: false, raw: raw };
    }
    for (i = 0; i < URGENCY_WORDS.length; i++) {
      for (j = 0; j < URGENCY_WORDS[i].words.length; j++) {
        if (words.indexOf(URGENCY_WORDS[i].words[j]) !== -1) return { level: URGENCY_WORDS[i].level, points: POINTS[URGENCY_WORDS[i].level], known: true, missing: false, raw: raw };
      }
    }
    return { level: DEFAULT_LEVEL, points: POINTS[DEFAULT_LEVEL], known: false, missing: false, raw: raw };
  }

  /* The student's answer to "Level of Urgency" (an "answers" entry of the ticket) */
  function urgencyValue(ticket) {
    if (!ticket) return "";
    if (ticket.urgency !== undefined && ticket.urgency !== null) return String(ticket.urgency);
    var answers = Array.isArray(ticket.answers) ? ticket.answers : [];
    for (var i = 0; i < answers.length; i++) {
      var a = answers[i] || {};
      if (/urgency/i.test(String(a.label || ""))) return a.value === null || a.value === undefined ? "" : String(a.value);
    }
    return "";
  }

  /* ---------- dates ---------- */

  /* "2026-12-04 14:48", "2026-12-04", "12/4/2026 14:48:25" -> "2026-12-04" */
  function dateOf(value) {
    if (value === null || value === undefined) return "";
    if (typeof value === "number") {
      var serial = new Date(Math.round((value - 25569) * 86400) * 1000);
      return isNaN(serial.getTime()) ? "" : serial.getUTCFullYear() + "-" + pad(serial.getUTCMonth() + 1) + "-" + pad(serial.getUTCDate());
    }
    var raw = String(value).trim();
    if (!raw) return "";
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T]|$)/.exec(raw);
    if (m) return m[1] + "-" + pad(Number(m[2])) + "-" + pad(Number(m[3]));
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s|$)/.exec(raw);
    if (m) return m[3] + "-" + pad(Number(m[1])) + "-" + pad(Number(m[2]));
    var parsed = new Date(raw);
    return isNaN(parsed.getTime()) ? "" : parsed.getUTCFullYear() + "-" + pad(parsed.getUTCMonth() + 1) + "-" + pad(parsed.getUTCDate());
  }

  function inRange(date, from, to) {
    if (!date) return false;
    return (!from || date >= from) && (!to || date <= to);
  }

  /* The first and the last day of the month of `date` */
  function monthRange(date) {
    var d = date instanceof Date && !isNaN(date.getTime()) ? date : new Date();
    var y = d.getFullYear();
    var m = d.getMonth();
    var last = new Date(y, m + 1, 0).getDate();
    return { from: y + "-" + pad(m + 1) + "-01", to: y + "-" + pad(m + 1) + "-" + pad(last) };
  }

  function rangeLabel(from, to) {
    if (from && to) return from === to ? longDate(from) : longDate(from) + " to " + longDate(to);
    if (from) return "from " + longDate(from);
    if (to) return "up to " + longDate(to);
    return "All dates";
  }

  function longDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
    return m ? MONTHS[Number(m[2]) - 1] + " " + Number(m[3]) + ", " + m[1] : String(iso || "");
  }

  /* "2026-12-04" -> "Dec 4, 2026"; with a time: "Dec 4, 2026 14:48" */
  function shortDate(value, withTime) {
    var raw = String(value === null || value === undefined ? "" : value).trim();
    var iso = dateOf(raw);
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) return raw;
    var out = MONTHS_SHORT[Number(m[2]) - 1] + " " + Number(m[3]) + ", " + m[1];
    var t = /[ T](\d{1,2}):(\d{2})/.exec(raw);
    return withTime && t ? out + " " + pad(Number(t[1])) + ":" + t[2] : out;
  }

  /* ---------- the report ---------- */

  function describe(ticket, isResolved, when) {
    var c = complexityLevel(ticket.complexity);
    var u = urgencyLevel(urgencyValue(ticket));
    return {
      ticketId: text(ticket.ticketId),
      status: text(ticket.status) || STATUS.PENDING,
      student: text(ticket.student),
      email: text(ticket.email),
      program: text(ticket.program),
      batch: text(ticket.batch),
      category: text(ticket.concerns),
      submitted: text(ticket.submitted),
      submittedDate: dateOf(ticket.submitted),
      date: when,
      admin: isResolved ? text(ticket.resolvedBy) : text(ticket.handlers),
      resolvedBy: text(ticket.resolvedBy),
      resolvedAt: text(ticket.resolvedAt),
      complexity: c.level,
      complexityRaw: c.raw,
      complexityKnown: c.known,
      complexityPoints: c.points,
      urgency: u.level,
      urgencyRaw: u.raw,
      urgencyKnown: u.known,
      urgencyMissing: u.missing,
      urgencyPoints: u.points,
      points: c.points + u.points,
      onTime: ticket.onTime === null || ticket.onTime === undefined ? null : !!ticket.onTime
    };
  }

  /* tickets:   the dashboard's tickets (status, submitted, resolvedAt, resolvedBy,
                complexity, answers, handlers, ...)
     staffNames: the staff of the sheet; each gets a KPI row
     range:     { from: "YYYY-MM-DD", to: "YYYY-MM-DD" } — either may be "" */
  function build(tickets, staffNames, range) {
    var list = Array.isArray(tickets) ? tickets.slice() : [];
    var staff = (Array.isArray(staffNames) ? staffNames : []).map(text).filter(Boolean);
    var from = dateOf(range && range.from);
    var to = dateOf(range && range.to);

    var groups = { resolved: [], onProcess: [], needsInfo: [], pending: [], otherOpen: [] };
    var notes = { assumedComplexity: 0, missingUrgency: 0, unknownUrgency: 0, noResolver: 0, resolvedWithoutDate: 0, datedByFallback: 0 };
    var urgencySeen = {};
    var kpi = {};

    // "Charmaine Mallillin" and "CHARMAINE MALLILLIN" are one person
    var canonical = {};
    staff.forEach(function (name) { var key = name.toLowerCase(); if (canonical[key] === undefined) canonical[key] = name; });
    var rowFor = function (name) {
      var label = text(name) || NOT_RECORDED;
      var key = label.toLowerCase();
      if (!kpi[key]) {
        kpi[key] = { name: canonical[key] || label, resolved: 0, complexity: 0, urgency: 0, indicator: 0, levels: { Low: 0, Medium: 0, High: 0 } };
      }
      return kpi[key];
    };
    // the name as the staff list spells it, when it is there
    var staffName = function (name) { return canonical[text(name).toLowerCase()] || text(name); };
    staff.forEach(rowFor);

    list.forEach(function (ticket) {
      if (!ticket) return;
      var status = text(ticket.status) || STATUS.PENDING;
      if (status === STATUS.RESOLVED) {
        // a ticket resolved in the sheet without a Resolved At date is placed
        // on the day it was last updated, or the day it was submitted
        var when = dateOf(ticket.resolvedAt);
        if (!when) {
          when = dateOf(ticket.statusUpdated) || dateOf(ticket.submitted);
          if (when) notes.datedByFallback++; else notes.resolvedWithoutDate++;
        }
        if (!when) return;
        if (!inRange(when, from, to)) return;
        var row = describe(ticket, true, when);
        if (row.resolvedBy) { row.resolvedBy = staffName(row.resolvedBy); row.admin = row.resolvedBy; }
        groups.resolved.push(row);

        if (!row.complexityKnown) notes.assumedComplexity++;
        if (row.urgencyMissing) notes.missingUrgency++;
        else if (!row.urgencyKnown) notes.unknownUrgency++;
        if (!row.resolvedBy) notes.noResolver++;

        var k = rowFor(row.resolvedBy);
        k.resolved++;
        k.complexity += row.complexityPoints;
        k.urgency += row.urgencyPoints;
        k.indicator += row.points;
        k.levels[row.complexity]++;

        var seenKey = row.urgencyMissing ? " missing" : row.urgencyRaw.toLowerCase();
        if (!urgencySeen[seenKey]) {
          urgencySeen[seenKey] = { value: row.urgencyMissing ? "No answer" : row.urgencyRaw, level: row.urgency, points: row.urgencyPoints, known: row.urgencyKnown || row.urgencyMissing, missing: row.urgencyMissing, count: 0 };
        }
        urgencySeen[seenKey].count++;
        return;
      }
      var submitted = dateOf(ticket.submitted);
      var open = describe(ticket, false, submitted);
      if (!inRange(submitted, from, to)) { groups.otherOpen.push(open); return; }
      if (status === STATUS.ON_PROCESS) groups.onProcess.push(open);
      else if (status === STATUS.NEEDS_INFO) groups.needsInfo.push(open);
      else groups.pending.push(open); // Pending, and any other status that is not resolved
    });

    var byDate = function (key) {
      return function (a, b) {
        var da = a[key] || a.date || "";
        var db = b[key] || b.date || "";
        return da === db ? a.ticketId.localeCompare(b.ticketId) : da < db ? -1 : 1;
      };
    };
    groups.resolved.sort(byDate("resolvedAt"));
    groups.onProcess.sort(byDate("submitted"));
    groups.needsInfo.sort(byDate("submitted"));
    groups.pending.sort(byDate("submitted"));
    groups.otherOpen.sort(byDate("submitted"));

    var rows = Object.keys(kpi).map(function (key) { return kpi[key]; });
    rows.sort(function (a, b) {
      if (b.indicator !== a.indicator) return b.indicator - a.indicator;
      if (b.resolved !== a.resolved) return b.resolved - a.resolved;
      return a.name.localeCompare(b.name);
    });
    var totals = rows.reduce(function (sum, r) {
      sum.resolved += r.resolved;
      sum.complexity += r.complexity;
      sum.urgency += r.urgency;
      sum.indicator += r.indicator;
      return sum;
    }, { resolved: 0, complexity: 0, urgency: 0, indicator: 0 });

    var seen = Object.keys(urgencySeen).map(function (key) { return urgencySeen[key]; });
    seen.sort(function (a, b) {
      if (b.points !== a.points) return b.points - a.points;
      return a.value.localeCompare(b.value);
    });

    var counts = {
      resolved: groups.resolved.length,
      onProcess: groups.onProcess.length,
      needsInfo: groups.needsInfo.length,
      pending: groups.pending.length,
      otherOpen: groups.otherOpen.length
    };
    counts.total = counts.resolved + counts.onProcess + counts.needsInfo + counts.pending;

    return {
      range: { from: from, to: to, label: rangeLabel(from, to) },
      counts: counts,
      kpi: rows,
      totals: totals,
      groups: groups,
      urgencySeen: seen,
      notes: notes
    };
  }

  /* The lines that explain how the numbers were counted */
  function methodLines(report) {
    var lines = [
      "KPI indicator = complexity points + urgency points of every ticket resolved in the period. Low = 1, Medium = 2, High = 3. Demands = tickets resolved in the period."
    ];
    if (report.urgencySeen.length) {
      lines.push("Urgency answers counted: " + report.urgencySeen.map(function (u) {
        return u.missing ? "no answer = " + u.points + " (Medium) ×" + u.count
          : "\"" + u.value + "\" = " + u.points + " (" + u.level + (u.known ? "" : ", not in the list") + ") ×" + u.count;
      }).join("; ") + ".");
    }
    var n = report.notes;
    if (n.assumedComplexity) lines.push(n.assumedComplexity + " resolved ticket(s) have no Complexity in the sheet and were counted as Medium.");
    if (n.unknownUrgency) lines.push(n.unknownUrgency + " urgency answer(s) are not in the list and were counted as Medium.");
    if (n.noResolver) lines.push(n.noResolver + " resolved ticket(s) have no Resolved By and are listed under \"" + NOT_RECORDED + "\".");
    if (n.datedByFallback) lines.push(n.datedByFallback + " resolved ticket(s) have no Resolved At date and are counted on the date they were last updated or submitted.");
    if (n.resolvedWithoutDate) lines.push(n.resolvedWithoutDate + " resolved ticket(s) have no date at all and are not in this report.");
    return lines;
  }

  /* ---------- PDF ---------- */

  /* meta: { preparedBy, generatedAt: Date } */
  function toPdf(report, MiniPDF, meta) {
    var m = meta || {};
    if (!MiniPDF) throw new Error("The PDF writer (js/pdf.js) did not load.");
    var doc = new MiniPDF({
      title: "Student Concerns Report - " + report.range.label,
      author: "ACTI Control Center",
      subject: "Resolved, on-process and pending student concerns with the KPI per staff"
    });
    doc.runningHeader = "Student Concerns Report  |  " + report.range.label;
    doc.footerText = "ACTI Control Center" + (text(m.preparedBy) ? " - prepared by " + text(m.preparedBy) : "");

    var generated = m.generatedAt instanceof Date && !isNaN(m.generatedAt.getTime()) ? m.generatedAt : new Date();
    var stamp = MONTHS_SHORT[generated.getMonth()] + " " + generated.getDate() + ", " + generated.getFullYear() +
      " " + pad(generated.getHours()) + ":" + pad(generated.getMinutes());
    var left = doc.margin;

    doc.text("Student Concerns Report", left, doc.y, { size: 17, bold: true });
    doc.y += 26;
    doc.text("Period: " + report.range.label, left, doc.y, { size: 10 });
    doc.y += 15;
    doc.text("Generated " + stamp + (text(m.preparedBy) ? " by " + text(m.preparedBy) : "") + " from the Student Concerns Google Sheet.", left, doc.y, { size: 8, color: MiniPDF.GRAY });
    doc.y += 20;

    var c = report.counts;
    doc.cards([
      { label: "Resolved", value: c.resolved },
      { label: "On-Process", value: c.onProcess },
      { label: "Needs proof", value: c.needsInfo },
      { label: "Pending", value: c.pending },
      { label: "Total", value: c.total }
    ]);

    doc.heading("KPI per staff");
    var kpiRows = report.kpi.map(function (r) {
      return [r.name, r.resolved, r.complexity, r.urgency, r.indicator];
    });
    kpiRows.push(["Total", report.totals.resolved, report.totals.complexity, report.totals.urgency, report.totals.indicator]);
    doc.table({
      columns: [
        { title: "Staff", width: 233 },
        { title: "Demands", width: 66, align: "right" },
        { title: "Complexity pts", width: 78, align: "right" },
        { title: "Urgency pts", width: 66, align: "right" },
        { title: "KPI indicator", width: 72, align: "right" }
      ],
      rows: kpiRows,
      boldRows: [kpiRows.length - 1],
      zebra: true,
      fontSize: 8.5
    });
    methodLines(report).forEach(function (line) {
      doc.paragraph(line, left, doc.y, doc.pageWidth - left - doc.margin, { size: 7.5, color: MiniPDF.GRAY });
    });
    doc.y += 6;

    var urgencyCell = function (r) { return (r.urgencyMissing ? "No answer" : r.urgencyRaw) + " = " + r.urgencyPoints; };
    var complexityCell = function (r) { return r.complexity + " = " + r.complexityPoints; };

    doc.heading("Resolved concerns (" + c.resolved + ")");
    doc.table({
      columns: [
        { title: "Ticket", width: 66 },
        { title: "Resolved", width: 56 },
        { title: "Student", width: 80 },
        { title: "Concern category", width: 84 },
        { title: "Complexity", width: 50 },
        { title: "Urgency", width: 62 },
        { title: "Admin", width: 89 },
        { title: "Pts", width: 28, align: "right" }
      ],
      rows: report.groups.resolved.map(function (r) {
        return [r.ticketId, shortDate(r.resolvedAt, true), r.student, r.category, complexityCell(r), urgencyCell(r), r.resolvedBy || NOT_RECORDED, r.points];
      }),
      emptyText: "No concern was resolved in this period.",
      zebra: true,
      fontSize: 7.5,
      maxLines: 4
    });

    var openColumns = [
      { title: "Ticket", width: 70 },
      { title: "Submitted", width: 58 },
      { title: "Student", width: 108 },
      { title: "Concern category", width: 122 },
      { title: "Admin (can be handled by)", width: 157 }
    ];
    var openRows = function (rows) {
      return rows.map(function (r) {
        return [r.ticketId, shortDate(r.submitted, true), r.student, r.category, r.admin || "Not set"];
      });
    };
    var openSection = function (title, rows, emptyText) {
      doc.heading(title + " (" + rows.length + ")");
      doc.table({ columns: openColumns, rows: openRows(rows), emptyText: emptyText, zebra: true, fontSize: 7.5, maxLines: 4 });
    };
    openSection("On-Process concerns", report.groups.onProcess, "No on-process concern was submitted in this period.");
    openSection("Needs More Proof / Details", report.groups.needsInfo, "No concern is waiting for proof in this period.");
    openSection("Pending concerns", report.groups.pending, "No pending concern was submitted in this period.");
    if (c.otherOpen) openSection("Open concerns submitted outside this period", report.groups.otherOpen, "");

    return doc.output();
  }

  return {
    POINTS: POINTS,
    STATUS: STATUS,
    NOT_RECORDED: NOT_RECORDED,
    URGENCY_WORDS: URGENCY_WORDS,
    complexityLevel: complexityLevel,
    urgencyLevel: urgencyLevel,
    urgencyValue: urgencyValue,
    dateOf: dateOf,
    inRange: inRange,
    monthRange: monthRange,
    rangeLabel: rangeLabel,
    longDate: longDate,
    shortDate: shortDate,
    build: build,
    methodLines: methodLines,
    toPdf: toPdf
  };
})();

if (typeof module === "object" && module.exports) module.exports = ConcernsReport;
