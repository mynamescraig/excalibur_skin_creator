"""Local test server that never lets the browser cache files.

    python tools/serve.py          -> http://localhost:8000
    python tools/serve.py 8080     -> another port

Runs build_manifest.py first, so new art shows up on every restart.
(Plain `python -m http.server` lets the browser keep old CSS/JS around,
which can leave you looking at a mix of old and new files.)
"""
import http.server
import socketserver
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, must-revalidate")
        self.send_header("Expires", "0")
        super().end_headers()


if __name__ == "__main__":
    subprocess.run([sys.executable, str(ROOT / "tools" / "build_manifest.py")], check=False)
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("", PORT), NoCacheHandler) as httpd:
        print(f"Serving at http://localhost:{PORT}  (Ctrl+C to stop)")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass
