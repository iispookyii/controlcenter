/* ==========================================================================
   Student Concerns — summary report (the numbers, then the PDF)

   Used by the "Report" tab of the Student Concern Dashboard:

     var report = ConcernsReport.build(tickets, staffNames, { from, to });
     var bytes  = ConcernsReport.toPdf(report, MiniPDF, { preparedBy });

   What the report shows
   - KPI per staff: every ticket resolved in the period adds its complexity
     points and its urgency points (Low = 1, Medium = 2, High = 3). The
     "KPI indicator" is the total; "Demands" is the number of tickets resolved.
     A ticket can name several resolvers ("Ten, Sarah"): each is counted, and
     the points of the ticket are divided equally among them.
   - The same numbers per concern category, so that the categories can be
     compared with each other.
   - Urgency is decided by the system, not by staff: words in what the student
     wrote ("urgent", "exam", "quiz", ...) make it High and "not urgent",
     "no rush", ... make it Low; otherwise the category's processing time does.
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

  /* ---------- urgency: the system decides, staff do not ---------- */

  /* Words in what the student wrote (the sub-categories ticked, the
     description, the other answers) that show time pressure or a blocker.
     One of these makes the concern High. */
  var URGENT_WORDS = [
    "urgent", "asap", "emergency", "emergencies", "immediately", "right now", "today", "tonight", "deadline", "due today",
    "exam", "quiz", "quizzes", "assessment", "board exam", "graduating",
    "cannot access", "cant access", "no access", "locked out", "account locked", "locked",
    "refund", "overpaid", "overpayment", "charged twice", "double charged", "double charge", "unauthorized", "scam", "fraud",
    "ngayon", "kailangan ko ngayon", "kailangan agad", "agad"
  ];
  /* Words that say there is no rush. One of these makes the concern Low. */
  var CALM_WORDS = [
    "not urgent", "no rush", "no hurry", "can wait", "whenever", "not an emergency", "no emergency",
    "just asking", "just a question", "question lang", "tanong lang", "inquiry", "feedback", "suggestion",
    "hindi urgent", "hindi naman urgent", "walang rush", "pwedeng hintayin"
  ];
  /* A word right after one of these does not count ("not urgent", "hindi urgent") */
  var NEGATIONS = ["not", "no", "never", "hindi", "walang", "none"];

  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function text(value) { return value === null || value === undefined ? "" : String(value).trim(); }

  /* One decimal, without a trailing ".0" on whole numbers */
  function round1(value) {
    var n = Math.round(Number(value) * 10) / 10;
    return isNaN(n) ? 0 : n;
  }

  /* "Ten, Sarah" / "Ten / Sarah" / "Ten and Sarah" -> ["Ten", "Sarah"].
     The same person written twice is kept once. */
  function resolverNames(value) {
    var out = [];
    text(value).split(/[\/,;|\n]+|\s+(?:and|&)\s+/i).forEach(function (part) {
      var name = text(part);
      if (!name) return;
      for (var i = 0; i < out.length; i++) if (out[i].toLowerCase() === name.toLowerCase()) return;
      out.push(name);
    });
    return out;
  }

  /* The categories that demand urgency and immediate action: their concerns
     are usually resolved by more than one staff. */
  var HIGH_YIELD = /\blms\b|learning\s*management|exam|enroll|certificate|\bids?\b|student\s*id/i;
  function isHighYield(category) { return HIGH_YIELD.test(text(category)); }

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

  /* "Can't access!" -> "cant access" */
  function words(value) {
    return text(value).toLowerCase().replace(/['’`]/g, "").replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
  }

  /* Everything the student wrote about the concern: the sub-categories, the
     description and the other answers. The category is left out on purpose:
     its processing time (below) already speaks for it, and the wording of a
     question ("Quiz number/Module/Video") says nothing about the concern. */
  function concernText(ticket) {
    var parts = [];
    var subs = ticket.subCategories;
    if (Array.isArray(subs)) parts.push(subs.join(" "));
    else if (subs) parts.push(String(subs));
    parts.push(text(ticket.description));
    var answers = Array.isArray(ticket.answers) ? ticket.answers : [];
    for (var i = 0; i < answers.length; i++) parts.push(text((answers[i] || {}).value));
    if (ticket.urgency !== undefined && ticket.urgency !== null) parts.push(String(ticket.urgency));
    return words(parts.join(" "));
  }

  /* The first word of the list that occurs as whole words in `hay`. A word
     right after a negation ("not urgent") does not count. "" when none is found. */
  function findWord(hay, list) {
    var padded = " " + hay + " ";
    for (var i = 0; i < list.length; i++) {
      var word = list[i];
      var forms = word.indexOf(" ") === -1 ? [word, word + "s", word + "es"] : [word];
      for (var f = 0; f < forms.length; f++) {
        var from = 0;
        for (;;) {
          var at = padded.indexOf(" " + forms[f] + " ", from);
          if (at < 0) break;
          var before = padded.slice(0, at).trim().split(" ").slice(-2);
          var negated = false;
          for (var b = 0; b < before.length; b++) if (NEGATIONS.indexOf(before[b]) !== -1) negated = true;
          if (!negated) return word;
          from = at + 1;
        }
      }
    }
    return "";
  }

  /* "within 24 hours" -> 1, "within 48 hours" -> 2, "2-3 days" -> 3, "3-6 weeks" -> 42 */
  function processingDays(value) {
    var raw = text(value).toLowerCase();
    if (!raw) return null;
    var m = /(\d+)\s*(?:-|–|to)?\s*(\d+)?\s*(hour|day|week|month)s?/.exec(raw);
    if (!m) return null;
    var amount = m[2] ? Number(m[2]) : Number(m[1]); // "2-3 days": the longer end
    var perDay = { hour: 1 / 24, day: 1, week: 7, month: 30 }[m[3]];
    return amount * perDay;
  }

  /* The processing time the system gave the category: a day or less is High,
     a week or more is Low, anything in between is Medium. */
  function urgencyFromDays(days) {
    if (days === null || isNaN(days)) return "";
    if (days <= 1.01) return "High";
    if (days >= 7) return "Low";
    return "Medium";
  }

  /* The urgency of a ticket, as the system decides it:
       1. an urgent word in the concern -> High; a calm word -> Low;
       2. otherwise the processing time of the category;
       3. nothing known -> Medium.
     why: "word" | "time" | "default" */
  function urgencyOf(ticket) {
    var t = ticket || {};
    var hay = concernText(t);
    var urgent = findWord(hay, URGENT_WORDS);
    var calm = urgent ? "" : findWord(hay, CALM_WORDS);
    var time = text(t.processingTime);
    var days = processingDays(time);
    var base = urgencyFromDays(days);
    var level = urgent ? "High" : calm ? "Low" : base || DEFAULT_LEVEL;
    var why = urgent || calm ? "word" : base ? "time" : "default";
    return {
      level: level,
      points: POINTS[level],
      why: why,
      word: urgent || calm,
      time: time,
      days: days,
      base: base,
      known: why !== "default"
    };
  }

  /* "High = 3" for the tables */
  function urgencyLabel(row) {
    return row.urgency + " = " + row.urgencyPoints;
  }

  /* Why the system chose that level, in a few words */
  function urgencyReason(row) {
    var why = row.urgencyWhy || row.why;
    if (why === "word") return "word \"" + (row.urgencyWord || row.word) + "\"";
    if (why === "time") return "processing time \"" + (row.urgencyTime || row.time) + "\"";
    return "no word, no processing time";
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
    var u = urgencyOf(ticket);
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
      urgencyPoints: u.points,
      urgencyWhy: u.why,
      urgencyWord: u.word,
      urgencyTime: u.time,
      urgencyKnown: u.known,
      points: c.points + u.points,
      onTime: ticket.onTime === null || ticket.onTime === undefined ? null : !!ticket.onTime,
      daysToResolve: ticket.daysToResolve === null || ticket.daysToResolve === undefined || ticket.daysToResolve === ""
        ? null : Number(ticket.daysToResolve)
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
    var notes = { assumedComplexity: 0, defaultUrgency: 0, noResolver: 0, resolvedWithoutDate: 0, datedByFallback: 0, shared: 0 };
    var urgencyLevels = { Low: 0, Medium: 0, High: 0 };
    var kpi = {};
    var categories = {};

    // "Charmaine Mallillin" and "CHARMAINE MALLILLIN" are one person
    var canonical = {};
    staff.forEach(function (name) { var key = name.toLowerCase(); if (canonical[key] === undefined) canonical[key] = name; });
    var rowFor = function (name) {
      var label = text(name) || NOT_RECORDED;
      var key = label.toLowerCase();
      if (!kpi[key]) {
        kpi[key] = { name: canonical[key] || label, resolved: 0, shared: 0, complexity: 0, urgency: 0, indicator: 0, levels: { Low: 0, Medium: 0, High: 0 } };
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
        // "Ten, Sarah": both resolved it, and both are credited
        row.resolvers = resolverNames(row.resolvedBy).map(staffName);
        if (row.resolvers.length) { row.resolvedBy = row.resolvers.join(", "); row.admin = row.resolvedBy; }
        groups.resolved.push(row);

        if (!row.complexityKnown) notes.assumedComplexity++;
        if (row.urgencyWhy === "default") notes.defaultUrgency++;
        if (!row.resolvers.length) notes.noResolver++;

        // shared work is shared credit: the points are divided equally
        var credited = row.resolvers.length ? row.resolvers : [""];
        var share = 1 / credited.length;
        if (credited.length > 1) notes.shared++;
        credited.forEach(function (name) {
          var k = rowFor(name);
          k.resolved++;
          if (credited.length > 1) k.shared++;
          k.complexity += row.complexityPoints * share;
          k.urgency += row.urgencyPoints * share;
          k.indicator += row.points * share;
          k.levels[row.complexity]++;
        });

        // the indicators of every category, so that categories can be compared
        var names = text(row.category).split(",").map(text).filter(Boolean);
        if (!names.length) names = [NOT_RECORDED];
        names.forEach(function (category) {
          var key = category.toLowerCase();
          var c = categories[key] || (categories[key] = {
            category: category, resolved: 0, points: 0, onTime: 0, days: 0, counted: 0, staff: {}, highYield: isHighYield(category)
          });
          c.resolved++;
          c.points += row.points;
          if (row.onTime === true) c.onTime++;
          if (row.daysToResolve !== null && !isNaN(row.daysToResolve)) { c.days += row.daysToResolve; c.counted++; }
          row.resolvers.forEach(function (name) { c.staff[name] = (c.staff[name] || 0) + 1; });
        });

        urgencyLevels[row.urgency]++;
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
    rows.forEach(function (r) {
      r.complexity = round1(r.complexity);
      r.urgency = round1(r.urgency);
      r.indicator = round1(r.indicator);
    });
    rows.sort(function (a, b) {
      if (b.indicator !== a.indicator) return b.indicator - a.indicator;
      if (b.resolved !== a.resolved) return b.resolved - a.resolved;
      return a.name.localeCompare(b.name);
    });
    // the ticket is counted once in the total, whoever resolved it
    var totals = groups.resolved.reduce(function (sum, r) {
      sum.complexity += r.complexityPoints;
      sum.urgency += r.urgencyPoints;
      sum.indicator += r.points;
      return sum;
    }, { resolved: groups.resolved.length, shared: notes.shared, complexity: 0, urgency: 0, indicator: 0 });

    var categoryRows = Object.keys(categories).map(function (key) {
      var c = categories[key];
      return {
        category: c.category,
        highYield: c.highYield,
        resolved: c.resolved,
        points: c.points,
        onTime: c.onTime,
        avgDays: c.counted ? Math.round((c.days / c.counted) * 10) / 10 : "",
        staff: Object.keys(c.staff).sort(function (a, b) {
          return c.staff[b] !== c.staff[a] ? c.staff[b] - c.staff[a] : a.localeCompare(b);
        }).map(function (name) { return c.staff[name] > 1 ? name + " x" + c.staff[name] : name; }).join(", ")
      };
    });
    categoryRows.sort(function (a, b) {
      if (b.resolved !== a.resolved) return b.resolved - a.resolved;
      if (b.points !== a.points) return b.points - a.points;
      return a.category.localeCompare(b.category);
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
      categories: categoryRows,
      groups: groups,
      urgencyLevels: urgencyLevels,
      notes: notes
    };
  }

  /* The lines that explain how the numbers were counted */
  function methodLines(report) {
    var lines = [
      "KPI indicator = complexity points + urgency points of every ticket resolved in the period. Low = 1, Medium = 2, High = 3. Demands = tickets resolved in the period.",
      "Urgency is set by the system, not by staff. Words in the concern (\"urgent\", \"exam\", \"quiz\", \"refund\", \"cannot access\", ...) make it High; \"not urgent\", \"no rush\", \"inquiry\", ... make it Low. Otherwise the processing time of the category decides: within 24 hours = High, 2-3 days = Medium, 3-6 weeks = Low."
    ];
    var levels = report.urgencyLevels || {};
    var counted = ["High", "Medium", "Low"].filter(function (level) { return levels[level]; });
    if (counted.length) {
      lines.push("Urgency levels counted: " + counted.map(function (level) {
        return level + " = " + POINTS[level] + " ×" + levels[level];
      }).join("; ") + ".");
    }
    var n = report.notes;
    if (n.shared) lines.push(n.shared + " resolved ticket(s) name more than one resolver: each of them is counted, and the points of the ticket are divided equally among them.");
    var listed = (report.categories || []).reduce(function (sum, c) { return sum + c.resolved; }, 0);
    if (listed !== report.counts.resolved) lines.push("A ticket with more than one category is listed under each of its categories.");
    if (n.assumedComplexity) lines.push(n.assumedComplexity + " resolved ticket(s) have no Complexity in the sheet and were counted as Medium.");
    if (n.defaultUrgency) lines.push(n.defaultUrgency + " resolved ticket(s) have no urgency word and no processing time and were counted as Medium.");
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
      return [r.name, r.resolved, r.shared, r.complexity, r.urgency, r.indicator];
    });
    kpiRows.push(["Total", report.totals.resolved, report.totals.shared, report.totals.complexity, report.totals.urgency, report.totals.indicator]);
    doc.table({
      columns: [
        { title: "Staff", width: 183 },
        { title: "Demands", width: 66, align: "right" },
        { title: "Shared", width: 50, align: "right" },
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

    // every category with its own numbers, so that categories can be compared
    var byCategory = report.categories || [];
    if (byCategory.length) {
      doc.heading("By concern category");
      doc.table({
        columns: [
          { title: "Concern category", width: 150 },
          { title: "Resolved", width: 52, align: "right" },
          { title: "On time", width: 48, align: "right" },
          { title: "Avg. days", width: 52, align: "right" },
          { title: "Pts", width: 38, align: "right" },
          { title: "High-yield", width: 55 },
          { title: "Resolved by", width: 120 }
        ],
        rows: byCategory.map(function (c) {
          return [c.category, c.resolved, c.onTime, c.avgDays === "" ? "-" : c.avgDays, c.points, c.highYield ? "Yes" : "-", c.staff || "-"];
        }),
        zebra: true,
        fontSize: 7.5,
        maxLines: 3
      });
      doc.paragraph("High-yield categories (LMS, exams, enrollment, certificate, IDs) are the ones that demand urgency and immediate action; they are usually resolved by more than one staff.", left, doc.y, doc.pageWidth - left - doc.margin, { size: 7.5, color: MiniPDF.GRAY });
      doc.y += 6;
    }

    var urgencyCell = function (r) { return urgencyLabel(r); };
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
    URGENT_WORDS: URGENT_WORDS,
    CALM_WORDS: CALM_WORDS,
    complexityLevel: complexityLevel,
    resolverNames: resolverNames,
    isHighYield: isHighYield,
    urgencyOf: urgencyOf,
    urgencyLabel: urgencyLabel,
    urgencyReason: urgencyReason,
    processingDays: processingDays,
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
