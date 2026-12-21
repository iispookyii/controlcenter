import struct, zlib, sys
p = sys.argv[1] if len(sys.argv) > 1 else '/tmp/sample_acti_qr.png'
b = open(p, 'rb').read()
assert b[:8] == b'\x89PNG\r\n\x1a\n', 'bad sig'
pos, idat, wh = 8, b'', None
while pos < len(b):
    ln = struct.unpack('>I', b[pos:pos+4])[0]
    typ = b[pos+4:pos+8]; data = b[pos+8:pos+8+ln]
    crc = struct.unpack('>I', b[pos+8+ln:pos+12+ln])[0]
    assert (zlib.crc32(typ+data)&0xffffffff) == crc, 'CRC mismatch'
    if typ == b'IHDR':
        wh = struct.unpack('>II', data[:8])
        assert data[8] == 8 and data[9] == 0, 'not 8-bit greyscale'
    if typ == b'IDAT':
        idat += data
    pos += 12 + ln
raw = zlib.decompress(idat)
assert len(raw) == wh[1] * (wh[0] + 1), f'raw size mismatch {len(raw)} vs {wh[1]*(wh[0]+1)}'
# Also try decoding QR matrix back to URL? At least verify QR finder patterns exist in image:
w, h = wh
row_stride = w + 1
def px(x, y): return raw[y * row_stride + 1 + x]
# Scan for dark pixels bounding box:
dark = [(x, y) for y in range(h) for x in range(w) if px(x, y) < 128]
assert len(dark) > 1000, 'too few dark pixels in QR — looks blank!'
xs = [pt[0] for pt in dark]; ys = [pt[1] for pt in dark]
print(f'Python verified PNG OK: {w}x{h} greyscale, all chunk CRCs match, zlib stream valid, {len(dark)} dark pixels (bbox x={min(xs)}..{max(xs)}, y={min(ys)}..{max(ys)})')
