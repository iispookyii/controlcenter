#!/usr/bin/env python3
"""
Assembles the single-file Apps Script engine `apps_script_v2/Code.gs` for
Control Center's `Blogger Auto V2` menu (front-end in Control Center, engine in GAS).

Run:  python3 apps_script_v2/build.py
"""
import json
import os
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent

src_dir = HERE / "src"
order = [
    "00_config.js",
    "01_util_sheets.js",
    "02_names_ref.js",
    "03_blogger_api_html.js",
    "04_setup_sources.js",
    "05_poster.js",
    "06_students_phase2a.js",
    "07_create_qr.js",
    "08_results.js",
    "09_email.js",
    "10_blogger_updates_dates.js",
    "11_dates_phase5.js",
    "12_phase6_misc.js",
    "13_doPost_routing.js",
]

tab_specs = json.loads((HERE / "tab_specs.json").read_text(encoding="utf-8"))
seeds = json.loads((HERE / "seeds.json").read_text(encoding="utf-8"))
page_template = json.loads((HERE / "page_template.json").read_text(encoding="utf-8"))
assert len(tab_specs) == 23, len(tab_specs)
assert len(seeds["SCHOOLS"]) == 136, len(seeds["SCHOOLS"])
assert len(seeds["COURSES"]) == 127, len(seeds["COURSES"])

# Embed QR library from repo `js/qrcode.js` (both `qrcode` matrix lib + `QRCode.encode` wrapper
# inside ONE private IIFE so `qrcode.stringToBytesFuncs["UTF-8"]` is set and `BV2_QRLIB.encode` returns
# `{ moduleCount, modules }` — preserve MIT license header verbatim):
q_src = (ROOT / "js/qrcode.js").read_text(encoding="utf-8")
q_start = q_src.index("var qrcode = function()")
q_license = q_src[:q_start].rstrip()
q_end_marker = "if (typeof module !== \"undefined\" && module.exports)"
q_end = q_src.index(q_end_marker, q_start)
q_block = q_src[q_start:q_end].rstrip()
qr_lib_js = (
    q_license + "\n"
    "var BV2_QRLIB = (function () {\n" + q_block + "\nreturn QRCode;\n})();"
)

# Embed Space Grotesk Bold outlines from `api/_qrfont.js` (keep SIL OFL license notice!):
f_src = (ROOT / "api/_qrfont.js").read_text(encoding="utf-8")
license_part = f_src[:f_src.index("module.exports")]
license_clean = re.sub(r"/\*=+", "/*", license_part.split("\n*/")[0] + " */") if "*/" in license_part else ""
# Simpler: preserve header comment verbatim (up to `module.exports`):
f_prefix = f_src[:f_src.index("module.exports")].strip()
mexp = re.search(r"module\.exports\s*=\s*", f_src)
f_obj_start = mexp.end()
# balance braces to find the closing `}` of the object literal:
i = f_obj_start
depth = 0
in_str = False
while i < len(f_src):
    ch = f_src[i]
    if in_str:
        if ch == "\\":
            i += 2
            continue
        if ch == '"':
            in_str = False
    else:
        if ch == '"':
            in_str = True
        elif ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                break
    i += 1
f_obj = f_src[f_obj_start:i + 1]

qr_font_js = f_prefix + "\nvar BV2_QRFONT = " + f_obj + ";"

chunks = [
    "// ============================================================================\n"
    "// GENERATED FILE — do not hand-edit line numbers; source modules live in `apps_script_v2/src/`.\n"
    "// Rebuild: `python3 apps_script_v2/build.py` (or download the built `Code.gs` directly).\n"
    "// Architecture chosen by user:\n"
    "//   • CONTROL CENTER WEBSITE (`#/blogger-v2` menu `Blogger Auto V2`) = FRONT-END ONLY (buttons, previews, modals).\n"
    "//   • THIS APPS SCRIPT (`Code.gs` sa `ACTI BLOGGER V2` Google Sheet) = ENGINE (Sheets V2, Blogger v3, Drive QR/.xlsx, MailApp, QR PNG).\n"
    "// Connected via Web App `doPost` + `BV2_API_SECRET` (Vercel env `BLOGGER_V2_GAS_URL` & `BLOGGER_V2_GAS_TOKEN`).\n"
    "// ============================================================================\n"
]

for fn in order:
    p = src_dir / fn
    text_body = p.read_text(encoding="utf-8")
    if fn == "00_config.js":
        text_body = text_body.replace("__TAB_SPECS__", json.dumps(tab_specs, ensure_ascii=False))
        text_body = text_body.replace("__SEED_SCHOOLS__", json.dumps(seeds["SCHOOLS"], ensure_ascii=False))
        text_body = text_body.replace("__SEED_COURSES__", json.dumps(seeds["COURSES"], ensure_ascii=False))
        text_body = text_body.replace("__PAGE_TEMPLATE__", json.dumps(page_template, ensure_ascii=False))
    chunks.append(f"\n// ===================== FILE: {fn} =====================\n")
    chunks.append(text_body)
    chunks.append("\n")

# Insert pure-JS QR lib and font definitions before 07 (or right after 03 so everything top-level order is clean).
insert_at = 1  # after header block at index 0 — place right before `src` bodies cleanly below after config
full = "".join(chunks)
# Put QR libs & font right after `00_config.js` chunk (so global vars exist before 07 runs; function hoisting makes order mostly irrelevant anyway):
marker_after_00 = "// ===================== FILE: 01_util_sheets.js ====================="
full = full.replace(
    marker_after_00,
    "// ===================== EMBEDDED QR MATRIX LIB (from repo js/qrcode.js) =====================\n"
    + qr_lib_js
    + "\n\n// ===================== EMBEDDED CAPTION FONT OUTLINES (from repo api/_qrfont.js — SIL OFL 1.1) =====================\n"
    + qr_font_js
    + "\n\n" + marker_after_00,
    1,
)

out_path = HERE / "Code.gs"
out_path.write_text(full, encoding="utf-8")
print(f"Built {out_path}: {len(full.encode('utf-8'))} bytes, {full.count(chr(10))+1} lines")
