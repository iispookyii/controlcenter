/* ==========================================================================
   CONTROL CENTER — Blogger Automation: the QR picture of a page address

   Pure Node, no dependency. js/qrcode.js makes the matrix; this draws it the
   way the 2x2 QR badge tool does — round dots, rounded finder squares and the
   name and program under the code — as a greyscale PNG.

   The code keeps the quiet zone a scanner needs: at least four modules of
   white on every side, also between the code and the caption.
   ========================================================================== */

const zlib = require("node:zlib");
const font = require("./_qrfont.js");
const generator = require("../js/qrcode.js");

const DEFAULT_SIZE = 600;
const QUIET = 4;                    // modules of white around the code
const CODE_WIDTH = 420 / 600;       // the code is 420 of 600 pixels
const CODE_TOP = 56 / 600;          // and starts 56 down: more than four modules of white above it
const DOT_RADIUS = 0.38;            // of a module: a dot of about 10 pixels on 600
const FINDER_OUTER = 0.9;           // corner radii of the finder squares, in modules
const FINDER_HOLE = 0.7;
const FINDER_INNER = 0.45;
const ALIGN_RADIUS = 1.0;           // the same for the small alignment square
const ALIGN_CENTRE = 0.25;          // its centre is a whole module, not a dot
const CAPTION_SIZE = 26.5 / 600;    // Space Grotesk Bold: capitals 18.5 high on 600
const CAPTION_BASELINE = 553 / 600;
const CAPTION_MARGIN = 20 / 600;    // the caption never comes closer to the edge
const SUPERSAMPLE = 4;              // samples per pixel when a letter is filled

/* js/qrcode.js is the same file the browser loads; required here so that the
   serverless function carries it along. */
/* text -> { moduleCount, modules } (modules[row][col] is 1 for a dark module) */
function matrix(text) {
  const value = String(text === null || text === undefined ? "" : text);
  if (!value) throw new Error("A QR picture needs the address of the page.");
  return generator.encode(value, { ecLevel: "M" });
}

/* ---------- ink: a Float32Array of coverage, 0 = white, 1 = black ---------- */

function paintDisc(ink, width, height, cx, cy, radius) {
  const x0 = Math.max(0, Math.floor(cx - radius - 1));
  const x1 = Math.min(width - 1, Math.ceil(cx + radius + 1));
  const y0 = Math.max(0, Math.floor(cy - radius - 1));
  const y1 = Math.min(height - 1, Math.ceil(cy + radius + 1));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      const a = Math.min(1, radius - d + 0.5);
      if (a <= 0) continue;
      const i = y * width + x;
      ink[i] = ink[i] + a * (1 - ink[i]);
    }
  }
}

/* A square with rounded corners. dark = true paints, dark = false erases. */
function paintRoundRect(ink, width, height, left, top, w, h, radius, dark) {
  const cx = left + w / 2;
  const cy = top + h / 2;
  const hx = w / 2;
  const hy = h / 2;
  const r = Math.max(0, Math.min(radius, hx, hy));
  const x0 = Math.max(0, Math.floor(left - 1));
  const x1 = Math.min(width - 1, Math.ceil(left + w + 1));
  const y0 = Math.max(0, Math.floor(top - 1));
  const y1 = Math.min(height - 1, Math.ceil(top + h + 1));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const qx = Math.abs(x + 0.5 - cx) - (hx - r);
      const qy = Math.abs(y + 0.5 - cy) - (hy - r);
      const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
      const a = Math.min(1, Math.max(0, 0.5 - d));
      if (a <= 0) continue;
      const i = y * width + x;
      ink[i] = dark ? ink[i] + a * (1 - ink[i]) : ink[i] * (1 - a);
    }
  }
}

/* ---------- the letters of the caption ---------- */

const GLYPHS = new Map();

/* One glyph: its advance and its outline as closed contours of points, in
   font units. A letter the font does not have is drawn as its capital. */
function glyphOf(character) {
  if (GLYPHS.has(character)) return GLYPHS.get(character);
  const found = font.glyphs[character] ? character
    : font.glyphs[character.toUpperCase()] ? character.toUpperCase()
      : "?";
  const [advance, data] = font.glyphs[found];
  const contours = [];
  let current = null;
  let x = 0;
  let y = 0;
  const tokens = data.match(/[MLQCZ]|-?\d+(?:\.\d+)?/g) || [];
  for (let i = 0; i < tokens.length;) {
    const type = tokens[i++];
    if (type === "M" || type === "L") {
      x = Number(tokens[i++]); y = Number(tokens[i++]);
      if (type === "M") { if (current && current.length > 2) contours.push(current); current = [[x, y]]; }
      else current.push([x, y]);
    } else if (type === "Q" || type === "C") {
      const steps = type === "Q" ? 6 : 8;
      const points = [];
      for (let k = 0; k < (type === "Q" ? 2 : 3); k++) points.push([Number(tokens[i++]), Number(tokens[i++])]);
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const u = 1 - t;
        if (type === "Q") current.push([u * u * x + 2 * u * t * points[0][0] + t * t * points[1][0], u * u * y + 2 * u * t * points[0][1] + t * t * points[1][1]]);
        else current.push([
          u * u * u * x + 3 * u * u * t * points[0][0] + 3 * u * t * t * points[1][0] + t * t * t * points[2][0],
          u * u * u * y + 3 * u * u * t * points[0][1] + 3 * u * t * t * points[1][1] + t * t * t * points[2][1]
        ]);
      }
      x = points[points.length - 1][0]; y = points[points.length - 1][1];
    } else if (type === "Z") {
      if (current && current.length > 2) contours.push(current);
      current = null;
    }
  }
  if (current && current.length > 2) contours.push(current);
  const glyph = { char: found, advance, contours };
  GLYPHS.set(character, glyph);
  return glyph;
}

/* Where every letter goes: x in pixels from the start of the text. Kerning is
   applied the way a browser canvas does it. */
function layoutText(text, size) {
  const scale = size / font.unitsPerEm;
  const glyphs = [];
  let x = 0;
  let previous = "";
  for (const character of String(text)) {
    const glyph = glyphOf(character);
    if (previous) x += (font.kerning[previous + glyph.char] || 0) * scale;
    glyphs.push({ glyph, x });
    x += glyph.advance * scale;
    previous = glyph.char;
  }
  return { glyphs, width: x };
}

/* Fills closed contours (non-zero winding) into the ink. */
function paintContours(ink, width, height, contours) {
  const edges = [];
  let top = Infinity;
  let bottom = -Infinity;
  for (const contour of contours) {
    for (let i = 0; i < contour.length; i++) {
      const a = contour[i];
      const b = contour[(i + 1) % contour.length];
      if (a[1] === b[1]) continue;
      edges.push([a[0], a[1], b[0], b[1]]);
      if (a[1] < top) top = a[1];
      if (a[1] > bottom) bottom = a[1];
    }
  }
  if (!edges.length) return;
  const y0 = Math.max(0, Math.floor(top));
  const y1 = Math.min(height - 1, Math.ceil(bottom));
  const crossings = [];
  for (let py = y0; py <= y1; py++) {
    const row = new Float32Array(width);
    let touched = false;
    for (let s = 0; s < SUPERSAMPLE; s++) {
      const sy = py + (s + 0.5) / SUPERSAMPLE;
      crossings.length = 0;
      for (const e of edges) {
        if ((sy >= e[1] && sy < e[3]) || (sy >= e[3] && sy < e[1])) {
          const t = (sy - e[1]) / (e[3] - e[1]);
          crossings.push([e[0] + t * (e[2] - e[0]), e[3] > e[1] ? 1 : -1]);
        }
      }
      if (crossings.length < 2) continue;
      crossings.sort((p, q) => p[0] - q[0]);
      let winding = 0;
      for (let i = 0; i < crossings.length - 1; i++) {
        winding += crossings[i][1];
        if (winding === 0) continue;
        const from = crossings[i][0];
        const to = crossings[i + 1][0];
        const first = Math.max(0, Math.floor(from));
        const last = Math.min(width - 1, Math.ceil(to) - 1);
        for (let px = first; px <= last; px++) {
          const left = Math.max(from, px);
          const right = Math.min(to, px + 1);
          if (right > left) { row[px] += (right - left) / SUPERSAMPLE; touched = true; }
        }
      }
    }
    if (!touched) continue;
    for (let px = 0; px < width; px++) {
      if (row[px] <= 0) continue;
      const i = py * width + px;
      const a = Math.min(1, row[px]);
      ink[i] = ink[i] + a * (1 - ink[i]);
    }
  }
}

/* The caption, centred under the code. A caption that would not fit is made
   smaller; it is never cut. */
function paintCaption(ink, width, height, text, size, baseline) {
  let fontSize = size;
  let layout = layoutText(text, fontSize);
  const room = width - 2 * Math.round(CAPTION_MARGIN * width);
  if (layout.width > room) {
    fontSize = Math.max(6, fontSize * room / layout.width);
    layout = layoutText(text, fontSize);
  }
  const scale = fontSize / font.unitsPerEm;
  const start = (width - layout.width) / 2;
  for (const { glyph, x } of layout.glyphs) {
    if (!glyph.contours.length) continue;
    const contours = glyph.contours.map(contour => contour.map(([px, py]) => [start + x + px * scale, baseline - py * scale]));
    paintContours(ink, width, height, contours);
  }
  return { fontSize, width: layout.width, left: start };
}

/* ---------- PNG ---------- */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function png(ink, width, height) {
  const stride = width + 1;                 // one filter byte (0) per row
  const raw = Buffer.alloc(stride * height, 255);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    raw[row] = 0;
    for (let x = 0; x < width; x++) raw[row + 1 + x] = Math.round(255 * (1 - Math.min(1, ink[y * width + x])));
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;                            // 8 bits per pixel
  header[9] = 0;                            // greyscale
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0))
  ]);
}

/* Where things go on a picture of `size` pixels. */
function layout(size, caption) {
  const width = Math.max(1, Math.round(Number(size) || DEFAULT_SIZE));
  const code = Math.round(width * CODE_WIDTH);
  const left = Math.round((width - code) / 2);
  const top = caption ? Math.round(width * CODE_TOP) : Math.round((width - code) / 2);
  return {
    width, height: width, code, left, top,
    captionSize: width * CAPTION_SIZE,
    captionBaseline: Math.round(width * CAPTION_BASELINE)
  };
}

/* The centres (row, column) of the small alignment squares of a code. */
function alignmentCentres(moduleCount) {
  const version = (moduleCount - 17) / 4;
  if (version < 2) return [];
  const count = Math.floor(version / 7) + 2;
  const step = version === 32 ? 26 : Math.ceil((moduleCount - 13) / (count - 1) / 2) * 2;
  const positions = [6];
  for (let i = 0; i < count - 1; i++) positions.push(moduleCount - 7 - i * step);
  positions.reverse();
  const last = moduleCount - 7;
  const centres = [];
  for (const r of positions) {
    for (const c of positions) {
      if ((r === 6 && c === 6) || (r === 6 && c === last) || (r === last && c === 6)) continue;
      centres.push([r, c]);
    }
  }
  return centres;
}

/* text -> { png, width, height, moduleCount, scale, box }: a square PNG of
   `size` pixels. options.caption is written under the code. */
function render(text, size, options) {
  const { moduleCount, modules } = matrix(text);
  const caption = String((options && options.caption) || "").replace(/\s+/g, " ").trim();
  const place = layout(size, caption);
  const { width, height } = place;
  const scale = place.code / moduleCount;       // pixels per module
  const ink = new Float32Array(width * height);
  const centres = alignmentCentres(moduleCount);

  const inFinder = (r, c) => (r < 7 && c < 7) || (r < 7 && c >= moduleCount - 7) || (r >= moduleCount - 7 && c < 7);
  const inAlignment = (r, c) => centres.some(([a, b]) => Math.abs(r - a) <= 2 && Math.abs(c - b) <= 2);
  for (let r = 0; r < moduleCount; r++) {
    for (let c = 0; c < moduleCount; c++) {
      if (!modules[r][c] || inFinder(r, c) || inAlignment(r, c)) continue;
      paintDisc(ink, width, height, place.left + (c + 0.5) * scale, place.top + (r + 0.5) * scale, DOT_RADIUS * scale);
    }
  }
  for (const [r, c] of [[0, 0], [0, moduleCount - 7], [moduleCount - 7, 0]]) {
    const x = place.left + c * scale;
    const y = place.top + r * scale;
    paintRoundRect(ink, width, height, x, y, 7 * scale, 7 * scale, FINDER_OUTER * scale, true);
    paintRoundRect(ink, width, height, x + scale, y + scale, 5 * scale, 5 * scale, FINDER_HOLE * scale, false);
    paintRoundRect(ink, width, height, x + 2 * scale, y + 2 * scale, 3 * scale, 3 * scale, FINDER_INNER * scale, true);
  }
  /* The alignment square is drawn solid — a ring with a whole module in the
     middle — because scanners look for it by its 1:1:1 runs. */
  for (const [r, c] of centres) {
    const x = place.left + (c - 2) * scale;
    const y = place.top + (r - 2) * scale;
    paintRoundRect(ink, width, height, x, y, 5 * scale, 5 * scale, ALIGN_RADIUS * scale, true);
    paintRoundRect(ink, width, height, x + scale, y + scale, 3 * scale, 3 * scale, ALIGN_RADIUS * scale, false);
    paintRoundRect(ink, width, height, x + 2 * scale, y + 2 * scale, scale, scale, ALIGN_CENTRE * scale, true);
  }
  if (caption) paintCaption(ink, width, height, caption, place.captionSize, place.captionBaseline);

  return {
    png: png(ink, width, height),
    width, height, moduleCount, scale,
    box: { left: place.left, top: place.top, size: place.code, module: scale, caption: place.captionBaseline }
  };
}

/* The width and height of a PNG (null when the bytes are not a PNG). */
function pngSize(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 24) return null;
  if (buffer.readUInt32BE(0) !== 0x89504e47) return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

module.exports = { DEFAULT_SIZE, QUIET, matrix, render, pngSize };
