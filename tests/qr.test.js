/* The QR pictures of api/_qr.js: a PNG that any phone camera reads.
   Run with:  node --test tests/*.test.js */

const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const qr = require(path.join(__dirname, "..", "api/_qr.js"));

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

test("a QR picture is a PNG of whole modules with a quiet zone", () => {
  const url = "https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html";
  const out = qr.render(url);
  assert.equal(out.png.slice(0, 8).toString("hex"), PNG.toString("hex"));
  assert.equal(out.width, out.height);
  assert.equal(out.width, (out.moduleCount + 2 * qr.QUIET) * out.scale);
  assert.equal(out.scale, Math.floor(600 / (out.moduleCount + 2 * qr.QUIET)));
  assert.equal(out.width % out.scale, 0, "every module is a whole number of pixels");
  assert.deepEqual(qr.pngSize(out.png), { width: out.width, height: out.height });
  assert.ok(out.png.length > 300 && out.png.length < 20000, "a small picture: " + out.png.length + " bytes");
  assert.ok(out.moduleCount >= 21 && out.moduleCount <= 57);
});

test("the size that is asked for is the size that comes out, and a long address still fits", () => {
  const short = qr.render("https://www.acti-passers.com/p/a-b-c.html", 300);
  assert.ok(short.width <= 300 && short.width > 200);
  assert.equal(short.width % short.scale, 0);
  const long = qr.render("https://www.acti-passers.com/p/" + "a".repeat(220) + ".html", 600);
  assert.ok(long.width <= 600);
  assert.equal(qr.render("x", 0).width > 0, true, "a size that makes no sense falls back on the default");
  assert.equal(qr.pngSize(Buffer.from("not a png")), null);
  assert.equal(qr.DEFAULT_SIZE, 600);
  assert.equal(qr.QUIET, 4);
});
