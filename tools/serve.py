"""Static dev server for the repo root. Game: http://localhost:8000/game/

Usage: python tools/serve.py [--port 8000] [--host 127.0.0.1]
localhost counts as a secure origin, so WebXR works over `adb reverse tcp:8000 tcp:8000`.
"""
import argparse
import functools
import http.server
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class Handler(http.server.SimpleHTTPRequestHandler):
    # Windows registry can map .js to text/plain, which breaks ES modules.
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        '.js': 'text/javascript',
        '.mjs': 'text/javascript',
        '.json': 'application/json',
        '.html': 'text/html; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.wasm': 'application/wasm',
    }

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')  # always serve fresh code while developing
        super().end_headers()

    def log_message(self, fmt, *args):
        if not args or str(args[1]) not in ('200', '304'):
            super().log_message(fmt, *args)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=8000)
    ap.add_argument('--host', default='127.0.0.1', help='use 0.0.0.0 to reach it from other devices on the LAN')
    a = ap.parse_args()
    handler = functools.partial(Handler, directory=str(ROOT))
    with http.server.ThreadingHTTPServer((a.host, a.port), handler) as srv:
        print('serving %s at http://localhost:%d/game/' % (ROOT, a.port), flush=True)
        try:
            srv.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()
