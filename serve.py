#!/usr/bin/env python3
"""Serve One Session on a local-only port."""
import argparse
import functools
import os
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

import handoff_server
import import_sessions

ROOT = Path(__file__).resolve().parent
WEB = ROOT / 'web'
DATA_ROOT = Path(os.environ.get('ONESESSION_DATA_DIR', ROOT)).resolve()
NO_CACHE = ('.html', '.js', '.css', '.json')


class Handler(handoff_server.Handler, SimpleHTTPRequestHandler):
    def parse_request(self):
        # Only answer to local names, so a website that points its own domain at 127.0.0.1 can't read the chats.
        if not super().parse_request():
            return False
        if urlsplit('//' + self.headers.get('Host', '')).hostname not in ('127.0.0.1', 'localhost'):
            self.send_error(403)
            return False
        return True

    def do_HEAD(self):
        self.send_error(405)  # unused, and the inherited one skips the path checks in do_GET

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
        # Archive data lives in the data folder (it can be outside the app bundle); everything else is the web app.
        base = (DATA_ROOT / 'data') if path.startswith('/data/') else WEB
        rel = path[len('/data/'):] if path.startswith('/data/') else path.lstrip('/') or 'index.html'
        target = (base / rel).resolve()
        if not target.is_file() or not target.is_relative_to(base.resolve()):
            self.send_error(404)
            return
        super().do_GET()

    def translate_path(self, path):
        clean = unquote(urlsplit(path).path)
        if clean.startswith('/data/'):
            return str(DATA_ROOT / clean.lstrip('/'))
        return super().translate_path(path)

    def end_headers(self):
        self.send_header('X-Content-Type-Options', 'nosniff')
        if urlsplit(self.path).path.endswith(NO_CACHE) or urlsplit(self.path).path == '/':
            self.send_header('Cache-Control', 'no-cache')  # revalidate so UI updates show after a reload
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
    handler = functools.partial(Handler, directory=str(WEB))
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
