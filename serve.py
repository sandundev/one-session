#!/usr/bin/env python3
"""Serve One Session on a local-only port."""
import argparse
import functools
import subprocess
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, unquote
import handoff_server

ROOT = Path(__file__).resolve().parent

class Handler(handoff_server.Handler, SimpleHTTPRequestHandler):
    def do_GET(self):
        path = unquote(urlsplit(self.path).path)
        allowed = {'/', '/index.html', '/styles.css', '/app.js',
                   '/node_modules/marked/lib/marked.umd.js',
                   '/node_modules/dompurify/dist/purify.min.js'}
        if path not in allowed and not (path.startswith('/assets/') or path.startswith('/data/')):
            self.send_error(404)
            return
        target = (ROOT / path.lstrip('/')).resolve()
        if not target.is_relative_to(ROOT) or (path.startswith('/data/') and (not target.is_relative_to(ROOT / 'data') or not target.is_file())) or (path.startswith('/assets/') and not target.is_relative_to(ROOT / 'assets')):
            self.send_error(404)
            return
        super().do_GET()

    def end_headers(self):
        self.send_header('X-Content-Type-Options', 'nosniff')
        super().end_headers()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8000, help='Local port (default: 8000)')
    parser.add_argument('--source', type=Path, help='Claude Code projects folder')
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error('port must be between 1 and 65535')
    if args.source is not None and not args.source.is_dir():
        parser.error('source folder does not exist')
    command = [sys.executable, str(ROOT / 'import_sessions.py')]
    if args.source is not None:
        command.extend(['--source', str(args.source)])
    subprocess.run(command, check=True)
    handoff_server.ORIGINS = {f'http://127.0.0.1:{args.port}', f'http://localhost:{args.port}'}
    handler = functools.partial(Handler, directory=str(ROOT))
    try:
        with ThreadingHTTPServer(('127.0.0.1', args.port), handler) as server:
            print(f'One Session: http://127.0.0.1:{args.port}/ (Ctrl+C to stop)', flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    except OSError as error:
        raise SystemExit(f'Could not start server: {error}')

if __name__ == '__main__':
    main()
