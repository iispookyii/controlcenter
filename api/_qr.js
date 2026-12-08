/* ==========================================================================
   CONTROL CENTER — Blogger Automation: the QR picture of a page address

   Pure Node, no dependency: js/qrcode.js (the same generator the browser
   uses) makes the matrix, this renders it as a greyscale PNG of the size
   that was asked for, with the quiet zone a scanner needs.
   ========================================================================== */

const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const DEFAULT_SIZE = 600;
const QUIET = 4;            // modules of white around the code

let encoder = null;

function generator() {
  if (encoder) return encoder;
  const source = fs.readFileSync(path.join(__dirname, "..", "js", "qrcode.js"), "utf8");
  encoder = new Function(`${source}; return QRCode;`)();
  return encoder;
}

/* text -> { moduleCount, modules } (modules[row][col] is 1 for a dark module) */
function matrix(text) {
  const value = String(text === null || text === undefined ? "" : text);
  if (!value) throw new Error("A QR picture needs the address of the page.");
  return generator().encode(value, { type: 4, ecLevel: 1 });
}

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

/* text -> { png, width, height, moduleCount, scale }: a square PNG of at most
   `size` pixels (every module is a whole number of pixels). */
function render(text, size) {
  const { moduleCount, modules } = matrix(text);
  const total = moduleCount + QUIET * 2;
  const wanted = Math.max(Number(size) || DEFAULT_SIZE, total);
  const scale = Math.max(1, Math.floor(wanted / total));
  const width = total * scale;
  const height = width;
  const stride = width + 1;                 // one filter byte (0) per row
  const raw = Buffer.alloc(stride * height, 255);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    raw[row] = 0;
    const my = Math.floor(y / scale) - QUIET;
    if (my < 0 || my >= moduleCount) continue;
    for (let x = 0; x < width; x++) {
      const mx = Math.floor(x / scale) - QUIET;
      if (mx < 0 || mx >= moduleCount) continue;
      if (modules[my][mx]) raw[row + 1 + x] = 0;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;                            // 8 bits per pixel
  header[9] = 0;                            // greyscale
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0))
  ]);
  return { png, width, height, moduleCount, scale };
}

/* The width and height of a PNG (null when the bytes are not a PNG). */
function pngSize(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 24) return null;
  if (buffer.readUInt32BE(0) !== 0x89504e47) return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

module.exports = { DEFAULT_SIZE, QUIET, matrix, render, pngSize };
