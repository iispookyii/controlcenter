/* ==========================================================================
   Minimal PDF writer (pure JavaScript, no dependencies)
   Writes a PDF 1.4 file with the built-in Helvetica fonts: headings, text
   paragraphs, summary cards and tables that break across pages.

   var doc = new MiniPDF({ width: 841.89, height: 595.28, margin: 36 });
   doc.text("Title", doc.margin, doc.y, { size: 16, bold: true });
   doc.table({ columns: [{ title: "Ticket", width: 80 }], rows: [["TKT-1"]] });
   var bytes = doc.output();   // Uint8Array, ready for a Blob

   Coordinates are points, measured from the TOP-left corner of the page.
   Text is WinAnsi (Latin-1 plus the usual typographic characters); anything
   else becomes "?" or a plain equivalent ("₱" -> "PHP ").
   ========================================================================== */

var MiniPDF = (function () {
  "use strict";

  /* Helvetica and Helvetica-Bold: glyph widths in 1/1000 em for the WinAnsi
     codes 32 to 255 (Adobe Core 14 AFM). Index = code - 32. */
  var WIDTHS_REGULAR = [
    278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,
    556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,
    1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,
    667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,
    333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,
    556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,0,
    556,0,222,556,333,1000,556,556,333,1000,667,333,1000,0,611,0,
    0,222,222,333,333,350,556,1000,333,1000,500,333,944,0,500,667,
    278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,
    400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,
    667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,
    722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,
    556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,
    556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500
  ];
  var WIDTHS_BOLD = [
    278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,
    556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,
    975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,
    667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,
    333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,
    611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,0,
    556,0,278,556,500,1000,556,556,333,1000,667,333,1000,0,611,0,
    0,278,278,500,500,350,556,1000,333,1000,556,333,944,0,500,667,
    278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,
    400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,
    722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,
    722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,
    556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,
    611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556
  ];

  /* Unicode -> WinAnsi for the characters that Latin-1 does not have */
  var HIGH = {
    0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87,
    0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91,
    0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02DC: 0x98,
    0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F
  };
  /* Characters the fonts cannot show, as plain text */
  var PLAIN = {
    0x20B1: "PHP ", 0x2713: "Yes", 0x2714: "Yes", 0x2717: "No", 0x2718: "No", 0x2192: "->", 0x2190: "<-",
    0x2265: ">=", 0x2264: "<=", 0x2260: "!=", 0x2248: "~", 0x2212: "-", 0x00A0: " ", 0x2007: " ", 0x202F: " "
  };

  var INK = [0.12, 0.16, 0.23];
  var GRAY = [0.42, 0.47, 0.53];
  var LINE = [0.85, 0.88, 0.9];

  /* ---------- text ---------- */

  /* A string as WinAnsi bytes. "\n" stays as 10 so that wrap() can see it. */
  function toBytes(value) {
    var s = String(value === null || value === undefined ? "" : value).replace(/\r\n?/g, "\n");
    var out = [];
    for (var i = 0; i < s.length; i++) {
      var cp = s.codePointAt(i);
      if (cp > 0xFFFF) i++;
      if (cp === 0x0A) { out.push(10); continue; }
      if (cp === 0x09 || cp === 0xA0) { out.push(32); continue; }
      if (cp < 0x20 || cp === 0x7F) continue;
      if (cp <= 0x7E || (cp >= 0xA1 && cp <= 0xFF)) { out.push(cp); continue; }
      if (HIGH[cp] !== undefined) { out.push(HIGH[cp]); continue; }
      if (PLAIN[cp] !== undefined) { for (var j = 0; j < PLAIN[cp].length; j++) out.push(PLAIN[cp].charCodeAt(j)); continue; }
      out.push(63); // "?"
    }
    return out;
  }

  function widthOf(bytes, size, bold) {
    var table = bold ? WIDTHS_BOLD : WIDTHS_REGULAR;
    var total = 0;
    for (var i = 0; i < bytes.length; i++) {
      var b = bytes[i];
      if (b >= 32 && b <= 255) total += table[b - 32];
    }
    return total * size / 1000;
  }

  /* A PDF string literal: ASCII only, everything else in octal */
  function literal(bytes) {
    var out = "(";
    for (var i = 0; i < bytes.length; i++) {
      var b = bytes[i];
      if (b === 0x5C) out += "\\\\";
      else if (b === 0x28) out += "\\(";
      else if (b === 0x29) out += "\\)";
      else if (b < 0x20 || b > 0x7E) out += "\\" + ("000" + b.toString(8)).slice(-3);
      else out += String.fromCharCode(b);
    }
    return out + ")";
  }

  function n2(value) { return (Math.round(value * 100) / 100).toFixed(2); }
  function n3(value) { return (Math.round(value * 1000) / 1000).toFixed(3); }
  function rgb(color) { return n3(color[0]) + " " + n3(color[1]) + " " + n3(color[2]); }
  function pad(n, width) { var s = String(n); while (s.length < width) s = "0" + s; return s; }

  /* ---------- the document ---------- */

  function MiniPDF(options) {
    var o = options || {};
    this.pageWidth = o.width || 595.28;    // A4 portrait
    this.pageHeight = o.height || 841.89;
    this.margin = o.margin === undefined ? 40 : o.margin;
    this.footerHeight = 18;
    this.title = o.title || "";
    this.author = o.author || "";
    this.subject = o.subject || "";
    this.runningHeader = "";
    this.footerText = "";
    this.pages = [];
    this.y = this.margin;
    this.newPage();
  }

  /* The y where the content has to stop: above the footer */
  Object.defineProperty(MiniPDF.prototype, "limit", {
    get: function () { return this.pageHeight - this.margin - this.footerHeight; }
  });

  MiniPDF.prototype.newPage = function () {
    this.pages.push({ ops: [] });
    this.y = this.margin;
    if (this.pages.length > 1 && this.runningHeader) {
      this.text(this.runningHeader, this.margin, this.y, { size: 7, color: GRAY });
      this.line(this.margin, this.y + 11, this.pageWidth - this.margin, this.y + 11, { color: LINE, width: 0.4 });
      this.y += 18;
    }
    return this.y;
  };

  /* Starts a new page when `height` would not fit on this one */
  MiniPDF.prototype.ensure = function (height) {
    if (this.y + height > this.limit) this.newPage();
    return this.y;
  };

  MiniPDF.prototype.textWidth = function (str, size, bold) {
    return widthOf(toBytes(str), size, bold);
  };

  /* One line of text as a drawing instruction. y is the top of the line; the
     baseline sits at 0.9 * size. Returns "" when there is nothing to draw. */
  function textOp(str, x, y, pageHeight, opts) {
    var o = opts || {};
    var size = o.size || 9;
    var bold = !!o.bold;
    var bytes = toBytes(str).filter(function (b) { return b !== 10; });
    if (!bytes.length) return "";
    if (o.align === "right" || o.align === "center") {
      var w = widthOf(bytes, size, bold);
      var box = o.width === undefined ? 0 : o.width;
      if (o.align === "right") x += box - w;
      else x += (box - w) / 2;
    }
    return "BT /" + (bold ? "F2" : "F1") + " " + n2(size) + " Tf " + rgb(o.color || INK) + " rg 1 0 0 1 " +
      n2(x) + " " + n2(pageHeight - y - size * 0.9) + " Tm " + literal(bytes) + " Tj ET";
  }

  MiniPDF.prototype.text = function (str, x, y, opts) {
    var op = textOp(str, x, y, this.pageHeight, opts);
    if (op) this.pages[this.pages.length - 1].ops.push(op);
  };

  /* The lines of `str` that fit in `width`: words are kept whole, a word
     longer than the line is broken, and "\n" starts a new line. With maxLines
     the text is cut after that many lines and the last one ends in an ellipsis. */
  MiniPDF.prototype.wrap = function (str, width, size, bold, maxLines) {
    var self = this;
    var out = [];
    String(str === null || str === undefined ? "" : str).replace(/\r\n?/g, "\n").split("\n").forEach(function (para) {
      var words = para.split(/\s+/).filter(Boolean);
      if (!words.length) { out.push(""); return; }
      var line = "";
      // a word wider than the line is broken by characters
      var breakWord = function (word) {
        var chunk = "";
        Array.from(word).forEach(function (ch) {
          if (chunk && self.textWidth(chunk + ch, size, bold) > width) { out.push(chunk); chunk = ""; }
          chunk += ch;
        });
        return chunk;
      };
      words.forEach(function (word) {
        var candidate = line ? line + " " + word : word;
        if (self.textWidth(candidate, size, bold) <= width) { line = candidate; return; }
        if (line) out.push(line);
        line = breakWord(word);
      });
      out.push(line);
    });
    if (maxLines && out.length > maxLines) {
      out = out.slice(0, maxLines);
      var last = out[maxLines - 1];
      while (last.length && self.textWidth(last + "…", size, bold) > width) last = last.slice(0, -1).replace(/\s+$/, "");
      out[maxLines - 1] = last + "…";
    }
    return out;
  };

  /* Wrapped text from y downwards; moves the cursor and returns the new y */
  MiniPDF.prototype.paragraph = function (str, x, y, width, opts) {
    var o = opts || {};
    var size = o.size || 9;
    var lh = size * (o.lineHeight || 1.35);
    var cy = y === undefined ? this.y : y;
    var self = this;
    this.wrap(str, width, size, !!o.bold).forEach(function (ln) {
      if (cy + lh > self.limit) { self.newPage(); cy = self.y; }
      self.text(ln, x, cy, { size: size, bold: o.bold, color: o.color });
      cy += lh;
    });
    this.y = cy;
    return cy;
  };

  MiniPDF.prototype.rect = function (x, y, w, h, opts) {
    var o = opts || {};
    var op = "";
    if (o.fill) op += rgb(o.fill) + " rg ";
    if (o.stroke) op += rgb(o.stroke) + " RG " + n2(o.width || 0.5) + " w ";
    if (!op) return;
    op += n2(x) + " " + n2(this.pageHeight - y - h) + " " + n2(w) + " " + n2(h) + " re ";
    op += o.fill && o.stroke ? "B" : o.fill ? "f" : "S";
    this.pages[this.pages.length - 1].ops.push(op);
  };

  MiniPDF.prototype.line = function (x1, y1, x2, y2, opts) {
    var o = opts || {};
    this.pages[this.pages.length - 1].ops.push(
      rgb(o.color || LINE) + " RG " + n2(o.width || 0.5) + " w " +
      n2(x1) + " " + n2(this.pageHeight - y1) + " m " + n2(x2) + " " + n2(this.pageHeight - y2) + " l S"
    );
  };

  /* A bold line with some air above it. keep: space that must follow it on
     the same page (the start of a table), so a heading is never left alone. */
  MiniPDF.prototype.heading = function (str, opts) {
    var o = opts || {};
    var size = o.size || 10;
    this.ensure((o.keep === undefined ? 46 : o.keep) + size * 1.3);
    this.y += o.spaceBefore === undefined ? 8 : o.spaceBefore;
    this.text(str, o.x === undefined ? this.margin : o.x, this.y, { size: size, bold: true, color: o.color || INK });
    this.y += size * 1.3 + 3;
    return this.y;
  };

  /* A row of boxes: a small label over a large value.
     items: [{ label, value, color }] */
  MiniPDF.prototype.cards = function (items, opts) {
    var o = opts || {};
    var x = o.x === undefined ? this.margin : o.x;
    var total = o.width === undefined ? this.pageWidth - x - this.margin : o.width;
    var gap = o.gap === undefined ? 8 : o.gap;
    var h = o.height || 44;
    var w = (total - gap * (items.length - 1)) / items.length;
    this.ensure(h + 8);
    var self = this;
    items.forEach(function (item, i) {
      var cx = x + i * (w + gap);
      self.rect(cx, self.y, w, h, { fill: o.fill || [0.955, 0.975, 0.98], stroke: o.stroke || [0.86, 0.91, 0.93], width: 0.5 });
      self.text(String(item.label).toUpperCase(), cx + 8, self.y + 7, { size: 6.5, color: GRAY, width: w - 16 });
      self.text(String(item.value), cx + 8, self.y + 17, { size: 15, bold: true, color: item.color || INK, width: w - 16 });
    });
    this.y += h + 8;
    return this.y;
  };

  /* A table with a header row that repeats on every page.
     columns: [{ title, width, align }]  (width in points; without width the
     rest of the table width is shared equally)
     rows:    [[cell, ...]]
     boldRows: indexes of rows drawn in bold (a totals row)
     Returns the y below the table. */
  MiniPDF.prototype.table = function (spec) {
    var self = this;
    var cols = spec.columns || [];
    var x = spec.x === undefined ? this.margin : spec.x;
    var fontSize = spec.fontSize || 8;
    var headerSize = spec.headerSize || fontSize;
    var pad = spec.padding === undefined ? 4 : spec.padding;
    var leading = spec.lineHeight || 1.3;
    var maxLines = spec.maxLines || 3;
    var lineH = fontSize * leading;
    var headH = headerSize * leading;
    var border = spec.borderColor || LINE;

    // column widths
    var widths = [];
    var fixed = 0;
    var flexible = 0;
    cols.forEach(function (c) { if (c.width) { fixed += c.width; } else { flexible++; } });
    var total = spec.width || Math.max(fixed + flexible * 40, this.pageWidth - x - this.margin);
    var each = flexible ? (total - fixed) / flexible : 0;
    var used = 0;
    cols.forEach(function (c, i) {
      widths[i] = c.width || each;
      used += widths[i];
    });
    total = used;

    var cellText = function (value) { return value === null || value === undefined ? "" : String(value); };

    var drawHeader = function () {
      var lines = cols.map(function (c, i) { return self.wrap(c.title, widths[i] - pad * 2, headerSize, true); });
      var rows = lines.reduce(function (n, l) { return Math.max(n, l.length); }, 1);
      var h = rows * headH + pad * 2;
      self.rect(x, self.y, total, h, { fill: spec.headerFill || [0.94, 0.96, 0.97] });
      lines.forEach(function (l, i) {
        l.forEach(function (ln, li) {
          self.text(ln, x + widths.slice(0, i).reduce(function (a, b) { return a + b; }, 0) + pad, self.y + pad + li * headH,
            { size: headerSize, bold: true, color: GRAY, align: cols[i].align, width: widths[i] - pad * 2 });
        });
      });
      self.line(x, self.y + h, x + total, self.y + h, { color: border, width: 0.6 });
      self.y += h;
    };

    var rows = spec.rows || [];
    if (!rows.length) {
      this.text(spec.emptyText || "None", x, this.y, { size: fontSize, color: GRAY });
      this.y += lineH + 6;
      return this.y;
    }
    drawHeader();
    rows.forEach(function (row, ri) {
      var bold = !!(spec.boldRows && spec.boldRows.indexOf(ri) !== -1);
      var cells = cols.map(function (c, i) { return self.wrap(cellText(row[i]), widths[i] - pad * 2, fontSize, bold, maxLines); });
      var h = cells.reduce(function (n, l) { return Math.max(n, l.length); }, 1) * lineH + pad * 2;
      if (self.y + h > self.limit) { self.newPage(); drawHeader(); }
      if (spec.zebra && ri % 2 === 1) self.rect(x, self.y, total, h, { fill: [0.985, 0.99, 0.992] });
      var left = x;
      cells.forEach(function (lines, i) {
        lines.forEach(function (ln, li) {
          self.text(ln, left + pad, self.y + pad + li * lineH, { size: fontSize, bold: bold, color: INK, align: cols[i].align, width: widths[i] - pad * 2 });
        });
        left += widths[i];
      });
      self.line(x, self.y + h, x + total, self.y + h, { color: border, width: 0.3 });
      self.y += h;
    });
    this.y += 6;
    return this.y;
  };

  /* The footer of every page; called by output() */
  MiniPDF.prototype.finish = function () {
    var count = this.pages.length;
    var y = this.pageHeight - this.margin + 4;
    var pageHeight = this.pageHeight;
    this.pages.forEach(function (page, i) {
      if (page.footer) return; // output() was already called for this page
      page.footer = true;
      if (this.footerText) {
        page.ops.push(textOp(this.footerText, this.margin, y, pageHeight, { size: 7, color: GRAY }));
      }
      page.ops.push(textOp("Page " + (i + 1) + " of " + count, this.margin, y, pageHeight,
        { size: 7, color: GRAY, align: "right", width: this.pageWidth - this.margin * 2 }));
      page.ops = page.ops.filter(Boolean);
    }, this);
  };

  /* The PDF file as bytes */
  MiniPDF.prototype.output = function () {
    this.finish();
    var W = this.pageWidth;
    var H = this.pageHeight;
    var objects = [];
    objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
    objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
    objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
    var now = new Date();
    var stamp = now.getUTCFullYear() + pad(now.getUTCMonth() + 1, 2) + pad(now.getUTCDate(), 2) +
      pad(now.getUTCHours(), 2) + pad(now.getUTCMinutes(), 2) + pad(now.getUTCSeconds(), 2);
    objects[5] = "<< /Title " + literal(toBytes(this.title)) + " /Author " + literal(toBytes(this.author)) +
      " /Subject " + literal(toBytes(this.subject)) + " /Creator (ACTI Control Center) " +
      "/Producer (ACTI Control Center - MiniPDF) /CreationDate (D:" + stamp + "Z) >>";

    var kids = [];
    this.pages.forEach(function (page) {
      var contentId = objects.length;
      var pageId = contentId + 1;
      var stream = page.ops.join("\n");
      objects[contentId] = "<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream";
      objects[pageId] = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + n2(W) + " " + n2(H) + "] " +
        "/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents " + contentId + " 0 R >>";
      kids.push(pageId + " 0 R");
    });
    objects[2] = "<< /Type /Pages /Kids [" + kids.join(" ") + "] /Count " + kids.length + " >>";

    var out = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
    var offsets = [];
    for (var i = 1; i < objects.length; i++) {
      offsets[i] = out.length;
      out += i + " 0 obj\n" + objects[i] + "\nendobj\n";
    }
    var xrefAt = out.length;
    out += "xref\n0 " + objects.length + "\n0000000000 65535 f \n";
    for (i = 1; i < objects.length; i++) out += pad(offsets[i], 10) + " 00000 n \n";
    out += "trailer\n<< /Size " + objects.length + " /Root 1 0 R /Info 5 0 R >>\nstartxref\n" + xrefAt + "\n%%EOF\n";

    var bytes = new Uint8Array(out.length);
    for (i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xFF;
    return bytes;
  };

  MiniPDF.toBytes = toBytes;
  MiniPDF.widthOf = widthOf;
  MiniPDF.INK = INK;
  MiniPDF.GRAY = GRAY;
  MiniPDF.LINE = LINE;
  return MiniPDF;
})();

if (typeof module === "object" && module.exports) module.exports = MiniPDF;
