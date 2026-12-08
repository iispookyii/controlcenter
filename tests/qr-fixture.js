/* Reads the PNG of a QR picture back into pixels, and lets a QR reader
   (tests/vendor/jsQR.js) read it the way a phone camera would.
   Used by tests/qr.test.js and tests/blogger-route.test.js. */

const path = require("node:path");
const zlib = require("node:zlib");
const jsQR = require(path.join(__dirname, "vendor", "jsQR.js"));

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/* png (Buffer) -> { width, height, data (RGBA), grey(x, y) } */
function readPng(png) {
  if (!Buffer.isBuffer(png) || png.length < 8 || png.readUInt32BE(0) !== 0x89504e47) throw new Error("not a PNG");
  let offset = 8;
  let header = null;
  const parts = [];
  while (offset + 8 <= png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString("latin1", offset + 4, offset + 8);
    const data = png.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      header = { width: data.readUInt32BE(0), height: data.readUInt32BE(4), depth: data[8], colour: data[9], interlace: data[12] };
    } else if (type === "IDAT") {
      parts.push(data);
    } else if (type === "IEND") {
      break;
    }
    offset += 12 + length;
  }
  const channels = { 0: 1, 2: 3, 6: 4 }[header && header.colour];
  if (!channels || header.depth !== 8 || header.interlace) throw new Error("this reader takes 8-bit greyscale, RGB or RGBA PNGs");
  const stride = header.width * channels;
  const raw = zlib.inflateSync(Buffer.concat(parts));
  if (raw.length < (stride + 1) * header.height) throw new Error("the PNG data is cut short");
  const lines = Buffer.alloc(stride * header.height);
  for (let y = 0; y < header.height; y++) {
    const filter = raw[y * (stride + 1)];
    const from = y * (stride + 1) + 1;
    const to = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? lines[to + x - channels] : 0;
      const b = y ? lines[to - stride + x] : 0;
      const c = x >= channels && y ? lines[to - stride + x - channels] : 0;
      let value = raw[from + x];
      if (filter === 1) value += a;
      else if (filter === 2) value += b;
      else if (filter === 3) value += (a + b) >> 1;
      else if (filter === 4) value += paeth(a, b, c);
      else if (filter !== 0) throw new Error("unknown PNG filter " + filter);
      lines[to + x] = value & 255;
    }
  }
  const data = new Uint8ClampedArray(header.width * header.height * 4);
  for (let i = 0; i < header.width * header.height; i++) {
    const value = channels === 1 ? lines[i] : lines[i * channels];
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = value;
    data[i * 4 + 3] = 255;
  }
  return { width: header.width, height: header.height, data, grey: (x, y) => data[(y * header.width + x) * 4] };
}

/* png -> the text of the QR code in it, or null when no code is read */
function readQr(png) {
  const picture = readPng(png);
  const code = jsQR(picture.data, picture.width, picture.height);
  return code ? code.data : null;
}

module.exports = { readPng, readQr };
