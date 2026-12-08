/* The QR pictures of api/_qr.js: a PNG that any phone camera reads.
   Run with:  node --test tests/*.test.js */

const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const qr = require(path.join(__dirname, "..", "api/_qr.js"));
const { readPng, readQr } = require("./qr-fixture.js");

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const URL = "https://www.acti-passers.com/p/liny-o-ysita-ncb.html";
const CAPTION = "LINY O. YSITA, NCB";

/* The picture, and a way to look at a place of the code in modules. */
function picture(text, size, caption) {
  const out = qr.render(text, size, caption === undefined ? {} : { caption });
  const png = readPng(out.png);
  const { left, top, module } = out.box;
  return {
    out, png,
    at: (row, col) => png.grey(Math.floor(left + col * module), Math.floor(top + row * module)),
    dark: (row, col) => png.grey(Math.floor(left + col * module), Math.floor(top + row * module)) < 128
  };
}

test("a QR picture is a greyscale PNG of the size that was asked for", () => {
  const out = qr.render(URL, 600, { caption: CAPTION });
  assert.equal(out.png.slice(0, 8).toString("hex"), PNG.toString("hex"));
  assert.equal(out.width, 600);
  assert.equal(out.height, 600);
  assert.deepEqual(qr.pngSize(out.png), { width: 600, height: 600 });
  assert.equal(out.png[24], 8, "8 bits per pixel");
  assert.equal(out.png[25], 0, "greyscale");
  assert.equal(out.moduleCount, 33);
  assert.equal(out.box.left, 90);
  assert.equal(out.box.top, 56);
  assert.equal(out.box.size, 420);
  assert.equal(out.scale, 420 / 33);
  assert.ok(out.png.length > 2000 && out.png.length < 60000, "a small picture: " + out.png.length + " bytes");
});

test("a phone camera reads the address back, with or without a caption", () => {
  const urls = [
    URL,
    "https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html",
    "https://www.acti-passers.com/p/aiver-grace-b-buyan-ncb_01674214892.html",
    "https://www.acti-passers.com/p/bianca-fatima-may-soliva-n-soliva-ncb.html",
    "https://www.acti-passers.com/p/joan-mae-nuñez-ncb.html",
    "https://www.acti-passers.com/p/" + "a".repeat(200) + ".html"
  ];
  for (const url of urls) {
    /* a code of 61 modules is too dense for a picture of 200 pixels */
    const sizes = url.length > 100 ? [300, 600, 1200] : [200, 300, 600, 1200];
    for (const size of sizes) {
      for (const caption of ["", "PRECIOUS ADRIANNA MARIE C. RAVAL, NCB"]) {
        const out = qr.render(url, size, { caption });
        assert.equal(readQr(out.png), url, `${url} at ${size} px, caption "${caption}"`);
        assert.equal(out.width, size);
      }
    }
  }
});

test("every module of the picture is where the matrix says", () => {
  for (const url of [URL, "https://www.acti-passers.com/p/aiver-grace-b-buyan-ncb_01674214892.html", "x"]) {
    const { moduleCount, modules } = qr.matrix(url);
    const pic = picture(url, 600, "A B. C, NCB");
    assert.equal(pic.out.moduleCount, moduleCount);
    let wrong = 0;
    for (let r = 0; r < moduleCount; r++) {
      for (let c = 0; c < moduleCount; c++) {
        if (pic.dark(r + 0.5, c + 0.5) !== !!modules[r][c]) wrong++;
      }
    }
    assert.equal(wrong, 0, "modules that do not match the matrix");
  }
  const { moduleCount, modules } = qr.matrix(URL);
  assert.equal(moduleCount, 33);
  const finder = (r, c) => modules[r][c] === 1;
  assert.ok(finder(0, 0) && finder(0, 6) && finder(6, 0) && finder(6, 6) && finder(3, 3), "the top left finder square");
  assert.ok(!finder(1, 1) && !finder(3, 1) && !finder(1, 3), "with a white ring in it");
  assert.ok(finder(0, moduleCount - 1) && finder(moduleCount - 7, 0), "and one in the other two corners");
  assert.throws(() => qr.matrix(""), /address/, "an empty address is refused");
});

test("the look of the 2x2 QR badge tool: round dots and rounded finder squares", () => {
  const { moduleCount: n, modules } = qr.matrix(URL);
  const pic = picture(URL, 600, CAPTION);
  const m = pic.out.box.module;

  for (const [r, c] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    assert.equal(pic.at(r + 0.08, c + 0.08), 255, "the corner of the finder square is rounded off");
    assert.equal(pic.at(r + 1.08, c + 1.08), 0, "its ring is black");
    assert.equal(pic.at(r + 2.08, c + 2.08), 255, "the corner of the white ring is rounded too");
    assert.equal(pic.at(r + 2.5, c + 2.5), 0, "the square in the middle is black");
    assert.equal(pic.at(r + 0.5, c + 3.5), 0, "seven modules across");
    assert.equal(pic.at(r + 3.5, c + 6.5), 0);
    assert.equal(pic.at(r + 1.5, c + 3.5), 255, "one module of white");
    assert.equal(pic.at(r + 3.5, c + 3.5), 0, "three modules of black");
  }

  let dot = null;
  for (let r = 8; r <= 20 && !dot; r++) {
    for (let c = 8; c <= 20; c++) {
      if (modules[r][c] && !modules[r - 1][c] && !modules[r + 1][c] && !modules[r][c - 1] && !modules[r][c + 1]) { dot = [r, c]; break; }
    }
  }
  assert.ok(dot, "the code has a module without a dark neighbour");
  const [r, c] = dot;
  assert.equal(pic.at(r + 0.5, c + 0.5), 0, "the dot is black in the middle");
  assert.equal(pic.at(r + 0.08, c + 0.08), 255, "and round: its corner is white");
  const y = Math.floor(pic.out.box.top + (r + 0.5) * m);
  let across = 0;
  for (let x = Math.floor(pic.out.box.left + c * m); x < Math.ceil(pic.out.box.left + (c + 1) * m); x++) {
    if (pic.png.grey(x, y) < 128) across++;
  }
  assert.ok(Math.abs(across - 0.76 * m) <= 1, `the dot is about 0.76 of a module wide (${across} px)`);
  assert.equal(pic.at(r + 0.5, c + 1), 255, "with white between it and the next module");
});

test("the alignment square is drawn solid, so scanners find it", () => {
  const { moduleCount: n } = qr.matrix(URL);
  const pic = picture(URL, 600, CAPTION);
  const r = n - 7;
  const c = n - 7;
  assert.equal(pic.at(r - 2 + 0.5, c + 0.5), 0, "the ring is black");
  assert.equal(pic.at(r + 0.5, c - 2 + 0.5), 0);
  assert.equal(pic.at(r + 0.5, c + 2 + 0.5), 0);
  assert.equal(pic.at(r + 2 + 0.5, c + 0.5), 0);
  assert.equal(pic.at(r - 1 + 0.5, c + 0.5), 255, "the white ring");
  assert.equal(pic.at(r + 0.5, c - 1 + 0.5), 255);
  for (const [dr, dc] of [[0.5, 0.1], [0.5, 0.5], [0.5, 0.9], [0.1, 0.5], [0.9, 0.5]]) {
    assert.equal(pic.at(r + dr, c + dc), 0, "the middle is a whole black module, not a dot");
  }
});

test("the caption is centred under the code, and the quiet zone stays white", () => {
  const pic = picture(URL, 600, CAPTION);
  const { left, top, size, module, caption } = pic.out.box;
  const W = pic.out.width;
  const bottom = top + size;
  let x0 = W;
  let x1 = -1;
  let y0 = W;
  let y1 = -1;
  for (let y = bottom; y < W; y++) {
    for (let x = 0; x < W; x++) {
      if (pic.png.grey(x, y) < 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    }
  }
  assert.ok(x1 > x0, "there is writing under the code");
  assert.ok(Math.abs((x0 + x1 + 1) / 2 - W / 2) <= 1, "it is centred");
  assert.ok(Math.abs(x1 - x0 + 1 - 224) <= 3, `224 pixels wide, like the tool (${x1 - x0 + 1})`);
  assert.equal(y1, caption + 3, "the baseline is at 553 and the comma hangs below it");
  assert.ok(y0 - bottom >= 4 * module, `four modules of white between the code and the caption (${((y0 - bottom) / module).toFixed(2)})`);
  assert.ok(left >= 4 * module && top >= 4 * module && W - left - size >= 4 * module, "and around the code");

  let stray = 0;
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      const inCode = x >= left && x < left + size && y >= top && y < bottom;
      const inCaption = x >= x0 - 1 && x <= x1 + 1 && y >= y0 - 1 && y <= y1 + 1;
      if (!inCode && !inCaption && pic.png.grey(x, y) !== 255) stray++;
    }
  }
  assert.equal(stray, 0, "nothing but the code and the caption is on the picture");

  const bare = picture(URL, 600, "");
  assert.equal(bare.out.box.top, (600 - 420) / 2, "without a caption the code is centred");
  assert.equal(readQr(bare.out.png), URL);
});

test("the size that is asked for is the size that comes out, and a long address still fits", () => {
  const short = qr.render("https://www.acti-passers.com/p/a-b-c.html", 300);
  assert.equal(short.width, 300);
  assert.equal(short.height, 300);
  const long = qr.render("https://www.acti-passers.com/p/" + "a".repeat(220) + ".html", 600);
  assert.equal(long.width, 600);
  assert.ok(long.moduleCount > 33, "a longer address is a denser code");
  assert.equal(readQr(long.png), "https://www.acti-passers.com/p/" + "a".repeat(220) + ".html");
  assert.equal(qr.render("x", 0).width, 600, "a size that makes no sense falls back on the default");
  assert.equal(qr.pngSize(Buffer.from("not a png")), null);
  assert.equal(qr.DEFAULT_SIZE, 600);
  assert.equal(qr.QUIET, 4);
});
