"""Add ?v=<version> to the site's CSS/JS links so browsers fetch fresh copies
after each deploy, instead of mixing cached old files with new ones.

Run by the GitHub Pages workflow on the deploy copy only, so your source files
stay untouched:   python tools/stamp_version.py <version>
"""
import re
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VERSION = sys.argv[1][:12] if len(sys.argv) > 1 else str(int(time.time()))

# index.html: <link href="css/..."> and <script src="js/... | vendor/...">
html = ROOT / "index.html"
text = html.read_text(encoding="utf-8")
text = re.sub(r'((?:href|src)=")((?:css|js|vendor)/[^"?]+\.(?:css|js))"', rf'\1\2?v={VERSION}"', text)
html.write_text(text, encoding="utf-8")

# js/*.js: import ... from "./x.js"
for js in (ROOT / "js").glob("*.js"):
    src = js.read_text(encoding="utf-8")
    src = re.sub(r'(from\s+"\./[^"?]+\.js)"', rf'\1?v={VERSION}"', src)
    js.write_text(src, encoding="utf-8")

# manifest.json: record the build, so open pages can tell a newer version went live
import json
manifest = ROOT / "manifest.json"
if manifest.exists():
    data = json.loads(manifest.read_text(encoding="utf-8"))
    data["build"] = VERSION
    manifest.write_text(json.dumps(data, indent=1), encoding="utf-8")

print(f"stamped version {VERSION}")
