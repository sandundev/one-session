#!/usr/bin/env python3
"""Serve One Session on a local-only port."""
import argparse
import functools
import sys
import os
import threading
import import_sessions
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, unquote
import handoff_server

ROOT = Path(__file__).resolve().parent
DATA_ROOT = Path(os.environ.get('ONESESSION_DATA_DIR', ROOT)).resolve()

class Handler(handoff_server.Handler, SimpleHTTPRequestHandler):
    def do_POST(self):
        if self.path != '/archive-refresh':
            return super().do_POST()
        if self.headers.get('Origin') not in handoff_server.ORIGINS or self.headers.get('Content-Type', '').split(';')[0] != 'application/json':
            return self.reply(403, {'error': 'Request not allowed'})
        if self.headers.get('Content-Length') != '2' or self.rfile.read(2) != b'{}':
            return self.reply(400, {'error': 'Invalid request'})
        error = self.server.refresh_archive()
        self.reply(500 if error else 200, {'error': error} if error else {'ok': True})

    def do_GET(self):
        path = unquote(urlsplit(self.path).path)
        allowed = {'/', '/index.html', '/styles.css', '/app.js', '/theme.js',
                   '/node_modules/marked/lib/marked.umd.js',
                   '/node_modules/dompurify/dist/purify.min.js'}
        if path not in allowed and not (path.startswith('/assets/') or path.startswith('/data/')):
            self.send_error(404)
            return
        base = DATA_ROOT if path.startswith('/data/') else ROOT
        target = (base / path.lstrip('/')).resolve()
        if not target.is_relative_to(base) or (path.startswith('/data/') and (not target.is_relative_to(DATA_ROOT / 'data') or not target.is_file())) or (path.startswith('/assets/') and not target.is_relative_to(ROOT / 'assets')):
            self.send_error(404)
            return
        super().do_GET()

    def translate_path(self, path):
        if unquote(urlsplit(path).path).startswith('/data/'):
            return str(DATA_ROOT / unquote(urlsplit(path).path).lstrip('/'))
        return super().translate_path(path)

    def end_headers(self):
        self.send_header('X-Content-Type-Options', 'nosniff')
        if urlsplit(self.path).path in ('/', '/index.html', '/app.js', '/styles.css', '/theme.js'):
            self.send_header('Cache-Control', 'no-cache')  # always revalidate so UI updates show after a refresh
        super().end_headers()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8000, help='Local port (default: 8000)')
    parser.add_argument('--source', type=Path, help='Claude Code projects folder')
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error('port must be between 1 and 65535')
    DATA_ROOT.mkdir(parents=True, exist_ok=True)
    arguments = ['--output', str(DATA_ROOT / 'data')]
    if args.source is not None:
        arguments.extend(['--source', str(args.source)])
    lock = threading.Lock()
    def refresh_archive():
        with lock:
            try:
                import_sessions.main(arguments)
                return None
            except SystemExit:
                return 'Claude Code history folder was not found. Open Claude Code first or check the configured history folder.'
            except (OSError, ValueError) as error:
                print(f'Archive import failed: {error}', file=sys.stderr, flush=True)
                return 'One Session could not read or prepare your conversations. Check access to the history folder and try again.'
    initial_error = refresh_archive()
    if initial_error:
        print(initial_error, file=sys.stderr, flush=True)
    handoff_server.ORIGINS = {f'http://127.0.0.1:{args.port}', f'http://localhost:{args.port}'}
    handler = functools.partial(Handler, directory=str(ROOT))
    try:
        with ThreadingHTTPServer(('127.0.0.1', args.port), handler) as server:
            server.refresh_archive = refresh_archive
            print(f'One Session: http://127.0.0.1:{args.port}/ (Ctrl+C to stop)', flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    except OSError as error:
        raise SystemExit(f'Could not start server: {error}')

if __name__ == '__main__':
    main()
