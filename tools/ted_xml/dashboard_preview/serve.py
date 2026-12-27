"""Loopback-only preview. Explicit file allowlist; no project directory exposure."""
import argparse
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]
def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("feed",type=Path);parser.add_argument("--port",default=8765,type=int)
    args=parser.parse_args()
    routes={"/":(HERE/"index.html","text/html; charset=utf-8"),
        "/preview.css":(HERE/"preview.css","text/css; charset=utf-8"),
        "/preview.mjs":(HERE/"preview.mjs","text/javascript; charset=utf-8"),
        "/review-feed.mjs":(HERE/"review-feed.mjs","text/javascript; charset=utf-8"),
        "/data.js":(ROOT/"data.js","text/javascript; charset=utf-8"),
        "/review-feed.json":(args.feed.resolve(),"application/json; charset=utf-8")}
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.headers.get("Host") not in (f"127.0.0.1:{args.port}", f"localhost:{args.port}"):
                self.send_error(403);return
            entry=routes.get(urlsplit(self.path).path)
            if not entry:
                self.send_error(404);return
            path,mime=entry
            try: data=path.read_bytes()
            except OSError: self.send_error(404);return
            self.send_response(200);self.send_header("Content-Type",mime);self.send_header("Content-Length",str(len(data)))
            self.send_header("Cache-Control","no-store");self.send_header("X-Robots-Tag","noindex, nofollow")
            self.send_header("Content-Security-Policy","default-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
            self.send_header("X-Content-Type-Options","nosniff");self.end_headers();self.wfile.write(data)
    ThreadingHTTPServer(("127.0.0.1",args.port),Handler).serve_forever()
if __name__=="__main__":main()
