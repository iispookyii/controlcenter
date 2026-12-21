// ======================================================================
// 03. BLOGGER API v3 (`UrlFetchApp` gamit ang OAuth token ng deployer — `blogger` scope)
//     AT PAGE HTML HELPERS (safe sa logo, safe sa URL slug, non-distorting photo)
// ======================================================================

function blogIdString(m) {
  var s = m || settingsMap(), id = text(sVal(s, "BLOG_ID", CFG.BLOG_ID_DEFAULT));
  if (!/^[1-9]\d*$/.test(id)) throw new Error('Invalid `BLOG_ID` in SETTINGS: "' + id + '" (must be the numeric Blog ID, not a Page ID).');
  return id;
}

// Laging bumabalik ng object na `{ ok, status, data, message, quota, disabled }` — hindi nagpapasabog ng raw stack!
function bloggerApi(method, path, bodyObj) {
  var url = CFG.BLOGGER_API + path, opts = {
    method: String(method || "get").toLowerCase(),
    headers: { "Authorization": "Bearer " + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
    redirect: "follow"
  };
  if (bodyObj !== undefined && bodyObj !== null) { opts.contentType = "application/json"; opts.payload = JSON.stringify(bodyObj); }
  var resp;
  try { resp = UrlFetchApp.fetch(url, opts); }
  catch (e) { return { ok: false, status: 0, data: null, message: "Network/timeout on Blogger API call: " + String(e && e.message ? e.message : e), quota: false, disabled: false }; }
  var code = resp.getResponseCode(), txt = resp.getContentText() || "", data = null;
  try { data = txt.trim() ? JSON.parse(txt) : null; } catch (x) {}
  var msg = (data && data.error && data.error.message) ? String(data.error.message) : String(txt).replace(/\s+/g, " ").slice(0, 200);
  if (!msg) msg = "HTTP " + code;
  var low = txt.toLowerCase();
  var dis = /service_disabled|accessnotconfigured|has not been used in project|blogger api.*disabled|it is disabled/.test(low);
  var q = code === 429 || (code === 403 && /ratelimitexceeded|userratelimitexceeded|quotaexceeded|dailylimitexceeded|resource_exhausted/.test(low));
  if (dis) msg += " [Blogger API v3 is NOT enabled in the Google Cloud project of this Apps Script yet! Open https://console.cloud.google.com/apis/library/blogger.googleapis.com -> select the script's Cloud project -> click ENABLE.]";
  return { ok: code >= 200 && code < 300, status: code, data: data, message: msg, quota: q, disabled: dis };
}
function bPath(m) { return "/blogs/" + encodeURIComponent(blogIdString(m)); }

function bGetBlog(m) { return bloggerApi("get", bPath(m), null); }
function bGetAdminProbe(m) { // `GET` sa admin list kung kaya ng account niya ang drafts (`view=ADMIN`):
  return bloggerApi("get", bPath(m) + "/pages?view=ADMIN&status=DRAFT&status=LIVE&fetchBodies=false&maxResults=1&fields=" + encodeURIComponent("items(id),nextPageToken"), null);
}
function bGetPage(pageId, m) {
  var id = cleanIdDigits(pageId);
  if (!id) return { ok: false, status: 400, data: null, message: "Invalid PAGE ID" };
  return bloggerApi("get", bPath(m) + "/pages/" + encodeURIComponent(id), null);
}
// 1 batch ng `pages.list` (500 pages max — hindi kasama ang HTML `content` sa listahan, kaya magaan!):
function bListPagesOnePage(pageToken, m) {
  var q = "?view=ADMIN&status=LIVE&status=DRAFT&fetchBodies=false&maxResults=500&fields=" + encodeURIComponent("nextPageToken,items(id,title,url,status)");
  if (pageToken) q += "&pageToken=" + encodeURIComponent(String(pageToken));
  var r = bloggerApi("get", bPath(m) + "/pages" + q, null);
  if (!r.ok) return { ok: false, status: r.status, message: r.message, items: [], nextPageToken: "" };
  var items = ((r.data && r.data.items) || []).map(function (p) { return { id: String(p.id || ""), title: text(p.title), url: text(p.url), status: up(p.status) || "LIVE" }; });
  return { ok: true, items: items, nextPageToken: (r.data && r.data.nextPageToken) ? String(r.data.nextPageToken) : "" };
}
// Pag-gawa ng bagong page (`POST ?isDraft=true` para DRAFT o `?isDraft=false` para LIVE — body `{title, content}` LANG):
function bInsertPage(title, html, asDraft, m) {
  return bloggerApi("post", bPath(m) + "/pages?isDraft=" + (asDraft ? "true" : "false"), { title: text(title), content: String(html || "") });
}
// Pag-update (`PUT ?publish=false` — body `{title, content}` LANG! Walang `url`/`status`/`etag` sa body!):
function bUpdatePage(pageId, title, html, publishFlag, m) {
  return bloggerApi("put", bPath(m) + "/pages/" + encodeURIComponent(cleanIdDigits(pageId)) + "?publish=" + (publishFlag ? "true" : "false"), { title: text(title), content: String(html || "") });
}
// Blogger Trash — `useTrash=true` ay gumagana LANG sa mga LIVE pages ayon sa Blogger docs (~30 days recoverable):
function bTrashLive(pageId, m) {
  return bloggerApi("delete", bPath(m) + "/pages/" + encodeURIComponent(cleanIdDigits(pageId)) + "?useTrash=true", null);
}
// Permanent delete sa DRAFT — tinatawag LAMANG kapag `allowDrafts` ay explicit na true mula sa Phase 5 preview lock:
function bDeletePermanentDraft(pageId, m) {
  return bloggerApi("delete", bPath(m) + "/pages/" + encodeURIComponent(cleanIdDigits(pageId)) + "?useTrash=false", null);
}

// ---------- HTML helpers (`student-image` non-distorting, logo untouched when LOGO_URL blank, table cell safe) ----------

var STU_IMG_RE = /<img\b[^>]*\bclass\s*=\s*["'][^"']*\bstudent-image\b[^"']*["'][^>]*>/i;
var STU_IMG_ALT_RE = /<img\b[^>]*\balt\s*=\s*["']\s*Student Image\s*["'][^>]*>/i;
var LOGO_IMG_RE = /<img\b[^>]*\bid\s*=\s*["']certificationLogo["'][^>]*>/i;
var STU_IMG_STYLE = {
  "width": "100% !important", "height": "auto !important", "max-width": "240px !important",
  "max-height": "none !important", "display": "block !important", "margin": "0 auto !important"
};
var LOGO_PROPS = ["width", "height", "max-width", "max-height", "object-fit", "object-position", "aspect-ratio"];
var BLANK_PIXEL = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

function htmlEsc(s) { return text(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
function getTagAttr(tag, name) {
  var m = String(tag || "").match(new RegExp("\\s" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i"));
  if (!m) return "";
  return m[1] !== undefined ? m[1] : (m[2] !== undefined ? m[2] : (m[3] || ""));
}
function setTagAttr(tag, name, val) {
  var re = new RegExp("\\s" + name + "\\s*=\\s*(?:\"[^\"]*\"|'[^']*'|[^\\s>]+)", "i");
  var repl = " " + name + '="' + String(val).replace(/"/g, "&quot;") + '"';
  var s = String(tag);
  if (re.test(s)) return s.replace(re, function () { return repl; });
  return s.replace(/(\s*\/?>)$/, function (_, e) { return repl + e; });
}
function remAttr(tag, name) { return String(tag || "").replace(new RegExp("\\s" + name + "\\s*=\\s*(?:\"[^\"]*\"|'[^']*'|[^\\s>]+)", "gi"), ""); }
function setTagStyle(tag, decls) {
  var sm = String(tag).match(/\sstyle\s*=\s*(["'])([\s\S]*?)\1/i), st = sm ? sm[2] : "";
  Object.keys(decls).forEach(function (k) { st = st.replace(new RegExp("(^|;)\\s*" + escapeRe(k) + "\\s*:[^;]*", "gi"), "$1"); });
  st = st.replace(/;+/g, ";").replace(/^\s*;|\s*;$/g, "").trim();
  var p = [];
  if (st) p.push(st.replace(/;?\s*$/, ";"));
  Object.keys(decls).forEach(function (k) { p.push(k + ": " + decls[k] + ";"); });
  return setTagAttr(tag, "style", p.join(" "));
}
function removeTagStyle(tag, props) {
  var sm = String(tag).match(/\sstyle\s*=\s*(["'])([\s\S]*?)\1/i);
  if (!sm) return tag;
  var st = sm[2];
  props.forEach(function (k) { st = st.replace(new RegExp("(^|;)\\s*" + escapeRe(k) + "\\s*:[^;]*", "gi"), "$1"); });
  st = st.replace(/;+/g, ";").replace(/^\s*;|\s*;$/g, "").trim();
  if (!st) return remAttr(tag, "style");
  if (!/;\s*$/.test(st)) st += ";";
  return setTagAttr(tag, "style", st);
}

function driveFileId(v) {
  var raw = text(v);
  if (!raw) return "";
  if (/^[A-Za-z0-9_-]{15,}$/.test(raw)) return raw;
  var m = /(?:lh3\.googleusercontent\.com\/d\/|\/file\/d\/|[?&]id=)([A-Za-z0-9_-]{10,})/i.exec(raw);
  return m ? m[1] : "";
}
function normalizePhoto(v, width) {
  var raw = text(v), id = driveFileId(raw);
  if (id) { var w = Number(width) > 0 ? Math.round(width) : 1200; return { kind: "drive", fileId: id, url: "https://lh3.googleusercontent.com/d/" + id + "=w" + w }; }
  if (/^https?:\/\//i.test(raw)) return { kind: "other", fileId: "", url: raw };
  return { kind: "none", fileId: "", url: "" };
}
function samePhoto(a, b) {
  if (!text(a) || !text(b)) return false;
  if (text(a) === text(b)) return true;
  var ia = driveFileId(a);
  return !!ia && ia === driveFileId(b);
}

// Photo sa `.student-image` LANG — CSS `height:auto` (hindi tinatamaan ng 1200×630 television box na pumipipiit ng portrait):
function applyStudentPicture(html, srcUrl) {
  var c = String(html || ""), target = STU_IMG_RE.test(c) ? STU_IMG_RE : STU_IMG_ALT_RE;
  if (!target.test(c)) return { content: c, found: false, changed: false };
  var changed = false;
  var out = c.replace(target, function (tag) {
    var n = tag;
    if (srcUrl && getTagAttr(n, "src") !== srcUrl) { n = setTagAttr(n, "src", srcUrl); changed = true; }
    var bef = n;
    n = removeTagStyle(n, ["aspect-ratio", "object-fit"]);
    n = setTagStyle(n, STU_IMG_STYLE);
    n = setTagAttr(n, "width", "1200");
    n = remAttr(n, "height");
    if (n !== bef) changed = true;
    return n;
  });
  return { content: out, found: true, changed: changed };
}

// Logo rule: kapag `logoUrl` blank → `src` ng `#certificationLogo` ay HINDI GINAGALAWAN (mananatiling `5L3LOXc.png`!):
function applyLogoSafe(html, logoUrl, photoUrl) {
  var h = String(html || "");
  if (!LOGO_IMG_RE.test(h)) return { content: h, found: false, changed: false, overwritten: false };
  var changed = false, over = false;
  var out = h.replace(LOGO_IMG_RE, function (tag) {
    var n = tag, cur = getTagAttr(n, "src");
    if (photoUrl && samePhoto(cur, photoUrl)) {
      over = true;
      if (logoUrl) { n = setTagAttr(n, "src", logoUrl); changed = true; }
    } else if (logoUrl && cur !== logoUrl) { n = setTagAttr(n, "src", logoUrl); changed = true; }
    var bef = n;
    n = removeTagStyle(remAttr(remAttr(n, "width"), "height"), LOGO_PROPS);
    if (n !== bef) changed = true;
    return n;
  });
  return { content: out, found: true, changed: changed, overwritten: over };
}

// `<tr>` / `<td>` cells reader at writer — reliable kahit may attributes ang `<td>` at tags sa loob (`<b>`):
function trCells(html, trStart) {
  var re = /<td\b[^>]*>[\s\S]*?<\/td\s*>/gi, out = [], m;
  while ((m = re.exec(html)) !== null) {
    var w = m[0], o = w.indexOf(">"), cl = w.toLowerCase().lastIndexOf("</td");
    if (o < 0 || cl < o) continue;
    out.push({ inner: w.slice(o + 1, cl), start: trStart + m.index + o + 1, end: trStart + m.index + cl });
  }
  return out;
}
function labelCells(html, labelUpper) {
  var s = String(html || ""), re = /<tr\b[^>]*>[\s\S]*?<\/tr\s*>/gi, m, found = [];
  while ((m = re.exec(s)) !== null) {
    var cs = trCells(m[0], m.index);
    if (cs.length < 2) continue;
    var lbl = unescHtml(cs[0].inner).replace(/\s*:\s*$/, "").replace(/\s+/g, " ").toUpperCase();
    if (lbl === labelUpper) found.push(cs[1]);
  }
  return found;
}
function readCellVal(html, label) { var c = labelCells(html, String(label).toUpperCase()); return c.length ? text(unescHtml(c[0].inner)) : ""; }
function setCellVal(html, label, value) {
  var cells = labelCells(html, String(label).toUpperCase()), out = String(html || ""), changed = false, want = htmlEsc(value);
  for (var i = cells.length - 1; i >= 0; i--) {
    var c = cells[i], wrap = /^(\s*<(b|strong|span)\b[^>]*>)([\s\S]*?)(<\/\2\s*>\s*)$/i.exec(c.inner);
    var inner = wrap ? wrap[1] + want + wrap[4] : want;
    if (out.slice(c.start, c.end) !== inner) { out = out.slice(0, c.start) + inner + out.slice(c.end); changed = true; }
  }
  return { content: out, found: cells.length > 0, changed: changed };
}
function readPageFields(html) {
  var s = String(html || ""), im = (s.match(STU_IMG_RE) || s.match(STU_IMG_ALT_RE) || [""])[0], lg = (s.match(LOGO_IMG_RE) || [""])[0];
  var pw = /correctPassword\s*=\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)')/.exec(s);
  return {
    photo: getTagAttr(im, "src"), logo: getTagAttr(lg, "src"), name: readCellVal(s, "NAME"),
    program: readCellVal(s, "CERTIFICATION PROGRAM"), membershipNo: readCellVal(s, "MEMBERSHIP NUMBER"),
    since: readCellVal(s, "SINCE"), validUntil: readCellVal(s, "VALID UNTIL"), dateOfMembership: readCellVal(s, "DATE OF MEMBERSHIP"),
    finalGrade: readCellVal(s, "FINAL GRADE"), password: pw ? (pw[1] !== undefined ? pw[1] : pw[2]) : ""
  };
}
function sanitizePassword(v) { return text(v).replace(/[^A-Za-z0-9._-]/g, "").slice(0, 40); }
function generatePassword(lastName, certNo) {
  var nm = text(lastName), cn = text(certNo);
  if (!nm || !cn) return "";
  var letters = nm.normalize("NFC").replace(/[^\p{L}]/gu, "");
  if (!letters) return "";
  return (letters.charAt(0).toUpperCase() + letters.slice(1, 3).toLowerCase()) + cn.slice(-3);
}
function formatGrade(value, scale) {
  if (value === null || value === undefined) return "";
  var raw = text(value);
  if (!raw) return "";
  if (/%$/.test(raw)) return raw; // `93.53%` stays `93.53%`!
  var n = Number(raw.replace(/,/g, ""));
  if (!isFinite(n)) return raw;
  var outOf = Number(scale) > 0 ? Number(scale) : 100;
  if (outOf !== 100) return ((n / outOf) * 100).toFixed(2) + "%";
  if (n >= 0 && n <= 1) return (n * 100).toFixed(2) + "%";
  if (n > 1 && n <= 100) return n.toFixed(2) + "%"; // `92.6` → `92.60%` (HINDI `9260%`!)
  return raw;
}
function gradePctNum(v, scale) { var m = /^(\d+(?:\.\d+)?)%$/.exec(formatGrade(v, scale)); return m ? Number(m[1]) : NaN; }

// Phase 4 details updates — HINDI kasama ang `SINCE`/`DATE OF MEMBERSHIP`/`VALID UNTIL` (dates ay nasa separate menu):
function replaceDetailsOnly(content, d, opts) {
  var o = d || opts || {}, out = String(content || ""), origOut = out, fields = [], notes = [];
  if (o.photoSrc) {
    var p = applyStudentPicture(out, o.photoSrc); out = p.content;
    if (!p.found) notes.push("no student-image tag on page"); else if (p.changed) fields.push("photo");
  }
  if (text(o.membershipNo)) {
    var r1 = setCellVal(out, "MEMBERSHIP NUMBER", o.membershipNo); out = r1.content;
    if (!r1.found) notes.push("no MEMBERSHIP NUMBER cell"); else if (r1.changed) fields.push("membership number");
  }
  if (text(o.finalGrade)) {
    var r2 = setCellVal(out, "FINAL GRADE", o.finalGrade); out = r2.content;
    if (!r2.found) notes.push("no FINAL GRADE cell"); else if (r2.changed) fields.push("final grade");
  }
  if (text(o.password)) {
    var safe = sanitizePassword(o.password);
    var re = /correctPassword\s*=\s*(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/;
    if (!re.test(out)) notes.push("no correctPassword on page");
    else {
      var want = "correctPassword = " + JSON.stringify(safe), beforePw = out;
      out = out.replace(re, function () { return want; });
      if (out !== beforePw) fields.push("password");
    }
  }
  if (text(o.cleanInnerName)) {
    var r3 = setCellVal(out, "NAME", o.cleanInnerName); out = r3.content;
    if (!r3.found) notes.push("no NAME cell"); else if (r3.changed) fields.push("clean inner NAME:");
  }
  var lg = applyLogoSafe(out, text(o.logoUrl), o.photoSrc); out = lg.content;
  if (lg.changed) fields.push("logo style");
  if (lg.overwritten && !text(o.logoUrl)) notes.push("Logo on page is showing student photo — `LOGO_URL` in SETTINGS is blank, so I did not change the `src`!");
  return { content: out, fields: fields, notes: notes, changed: out !== String(content || "") };
}

function replaceDatesOnly(content, sinceText, untilText) {
  var out = String(content || ""), fields = [], list = [["SINCE", sinceText], ["DATE OF MEMBERSHIP", sinceText], ["VALID UNTIL", untilText]];
  list.forEach(function (p) {
    if (!text(p[1])) return;
    var r = setCellVal(out, p[0], p[1]); out = r.content;
    if (r.changed) fields.push(p[0]);
  });
  return { content: out, fields: fields, changed: out !== String(content || "") };
}

// Bagong pages (`Create Pages` sa Phase 2A lang) — dates mula sa `BLOG DATES` o `SETTINGS` initial (pinapakita muna sa Preview):
function newPageContentHtml(o) {
  var out = text(o.templateHtml) || PAGE_TEMPLATE, notes = [];
  out = applyStudentPicture(out, text(o.photoUrl) || BLANK_PIXEL).content;
  var cells = [
    ["NAME", o.name], ["CERTIFICATION PROGRAM", o.programName], ["MEMBERSHIP NUMBER", o.membershipNo],
    ["FINAL GRADE", o.finalGrade], ["SINCE", o.since], ["VALID UNTIL", o.until], ["DATE OF MEMBERSHIP", o.since]
  ];
  cells.forEach(function (c) {
    if (!text(c[1])) return;
    var r = setCellVal(out, c[0], c[1]); out = r.content;
    if (!r.found) notes.push("no " + c[0] + " on template");
  });
  if (text(o.password)) {
    var re = /correctPassword\s*=\s*(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/;
    if (re.test(out)) out = out.replace(re, function () { return "correctPassword = " + JSON.stringify(sanitizePassword(o.password)); });
  }
  // Sa BAGONG pages lang: gamitin ang `NEW_PAGE_LOGO_URL` (`https://i.imgur.com/5L3LOXc.png` default ng CSA logo):
  out = applyLogoSafe(out, text(o.logoUrl), text(o.photoUrl)).content;
  return { content: out, notes: notes };
}
