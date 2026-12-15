/* PNG decoding for QR ownership checks. The QR algorithm is vendored jsQR
   1.4.0 (Apache-2.0; see vendor/LICENSE-jsQR.txt). No external service is called. */
const zlib = require('node:zlib');
const jsQR = require('./vendor/_jsQR.js');
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_SIDE = 2048;
const MAX_PIXELS = 4 * 1024 * 1024;

function paeth(a, b, c) {
  const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}
function unfilter(raw, width, height, channels) {
  const stride = width * channels, bytes = channels === 4 ? 4 : channels;
  const out = Buffer.alloc(stride * height);
  if (raw.length < (stride + 1) * height) throw new Error('PNG data is incomplete');
  for (let y = 0; y < height; y++) {
    const at = y * (stride + 1), filter = raw[at], row = y * stride;
    if (filter > 4) throw new Error('Unsupported PNG filter');
    for (let x = 0; x < stride; x++) {
      const a = x >= bytes ? out[row + x - bytes] : 0;
      const b = y ? out[row - stride + x] : 0;
      const c = y && x >= bytes ? out[row - stride + x - bytes] : 0;
      const v = filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b : filter === 3 ? Math.floor((a + b) / 2) : paeth(a, b, c);
      out[row + x] = (raw[at + 1 + x] + v) & 255;
    }
  }
  return out;
}

function png(picture) {
  if (!Buffer.isBuffer(picture) || picture.length < 8 || picture.length > MAX_BYTES || picture.readUInt32BE(0) !== 0x89504e47 || picture.readUInt32BE(4) !== 0x0d0a1a0a) throw new Error('QR file is not a supported PNG (maximum 4 MB)');
  let header, palette = [], transparent = null, offset = 8;
  const parts = [];
  while (offset + 12 <= picture.length) {
    const size = picture.readUInt32BE(offset), type = picture.toString('ascii', offset + 4, offset + 8);
    if (offset + size + 12 > picture.length) throw new Error('PNG chunk is incomplete');
    const data = picture.subarray(offset + 8, offset + 8 + size);
    if (type === 'IHDR') {
      if (size !== 13) throw new Error('Invalid PNG header');
      header = {width:data.readUInt32BE(0), height:data.readUInt32BE(4), depth:data[8], colour:data[9], compression:data[10], filter:data[11], interlace:data[12]};
      if (!header.width || !header.height || header.width > MAX_SIDE || header.height > MAX_SIDE || header.width * header.height > MAX_PIXELS) throw new Error('QR PNG dimensions exceed the safe scan limit');
      if (header.compression || header.filter || header.interlace) throw new Error('Unsupported PNG compression or interlace');
    } else if (type === 'PLTE') {
      if (size % 3) throw new Error('Invalid PNG palette');
      for (let i = 0; i < size; i += 3) palette.push([data[i], data[i + 1], data[i + 2]]);
    } else if (type === 'tRNS') transparent = data;
    else if (type === 'IDAT') parts.push(data);
    else if (type === 'IEND') break;
    offset += size + 12;
  }
  if (!header || !parts.length) throw new Error('PNG data is missing');
  const channels = {0:1, 2:3, 3:1, 4:2, 6:4}[header.colour];
  if (!channels || ![8].includes(header.depth)) throw new Error('Only 8-bit QR PNGs are supported');
  const raw = zlib.inflateSync(Buffer.concat(parts), {maxOutputLength:MAX_PIXELS * 4 + MAX_SIDE * 8});
  const data = unfilter(raw, header.width, header.height, channels);
  const pixels = new Uint8ClampedArray(header.width * header.height * 4);
  for (let i = 0; i < header.width * header.height; i++) {
    const at = i * channels, out = i * 4;
    let r, g, b, a = 255;
    if (header.colour === 0) {
      r = g = b = data[at];
      if (transparent && transparent.length >= 2 && data[at] === transparent.readUInt16BE(0)) a = 0;
    } else if (header.colour === 2) {
      r = data[at]; g = data[at + 1]; b = data[at + 2];
      if (transparent && transparent.length >= 6 && transparent.readUInt16BE(0) === r && transparent.readUInt16BE(2) === g && transparent.readUInt16BE(4) === b) a = 0;
    } else if (header.colour === 3) {
      const color = palette[data[at]]; if (!color) throw new Error('Invalid PNG palette index');
      [r, g, b] = color; if (transparent && data[at] < transparent.length) a = transparent[data[at]];
    } else if (header.colour === 4) { r = g = b = data[at]; a = data[at + 1]; }
    else { r = data[at]; g = data[at + 1]; b = data[at + 2]; a = data[at + 3]; }
    // Composite transparency on white, as a QR scanner sees a printed code.
    const alpha = a / 255;
    pixels[out] = Math.round(r * alpha + 255 * (1 - alpha));
    pixels[out + 1] = Math.round(g * alpha + 255 * (1 - alpha));
    pixels[out + 2] = Math.round(b * alpha + 255 * (1 - alpha)); pixels[out + 3] = 255;
  }
  return {width:header.width, height:header.height, data:pixels};
}
function scanPng(bytes) {
  const image = png(bytes);
  const code = jsQR(image.data, image.width, image.height, {inversionAttempts:'attemptBoth'});
  return code ? code.data : '';
}
module.exports = {scanPng};
