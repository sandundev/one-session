import json, os, sys, tempfile, threading, unittest, urllib.request, urllib.error
from pathlib import Path

DATA = Path(tempfile.mkdtemp())
os.environ['ONESESSION_DATA_DIR'] = str(DATA)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import serve  # noqa: E402  (must import after setting the data folder)


class StaticRoutes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        (DATA / 'data').mkdir(exist_ok=True)
        (DATA / 'data' / 'version.json').write_text(json.dumps({'version': 'x'}))
        handler = lambda *a, **k: serve.Handler(*a, directory=str(serve.WEB), **k)
        cls.server = serve.ThreadingHTTPServer(('127.0.0.1', 0), handler)
        cls.base = f'http://127.0.0.1:{cls.server.server_address[1]}'
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()

    def status(self, path):
        try:
            return urllib.request.urlopen(self.base + path).status
        except urllib.error.HTTPError as error:
            return error.code

    def test_refuses_other_host_names(self):
        request = urllib.request.Request(self.base + '/data/version.json', headers={'Host': 'attacker.example'})
        with self.assertRaises(urllib.error.HTTPError) as refused:
            urllib.request.urlopen(request)
        self.assertEqual(refused.exception.code, 403)

    def test_serves_app_and_data_only(self):
        self.assertEqual(self.status('/'), 200)
        self.assertEqual(self.status('/js/main.js'), 200)
        self.assertEqual(self.status('/data/version.json'), 200)
        self.assertEqual(self.status('/serve.py'), 404)
        self.assertEqual(self.status('/../serve.py'), 404)
        self.assertEqual(self.status('/data/../../etc/passwd'), 404)
        self.assertEqual(self.status('/%2e%2e/serve.py'), 404)


if __name__ == '__main__':
    unittest.main()
