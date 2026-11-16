import importlib.util
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('sign_mac', Path(__file__).resolve().parents[1] / 'desktop/sign-mac.py')
sign_mac = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sign_mac)


class SignMacTest(unittest.TestCase):
    def test_embedded_binaries_are_signed_before_framework_and_app(self):
        with tempfile.TemporaryDirectory() as directory:
            app = Path(directory) / 'One Session.app'
            server = app / 'Contents/Resources/server'
            framework = server / '_internal/Python.framework'
            framework.mkdir(parents=True)
            binary = framework / 'Python'
            binary.write_bytes(b'\xcf\xfa\xed\xfe' + b'example')
            (server / 'data.txt').write_text('not executable')
            with patch.object(sign_mac.subprocess, 'run') as run:
                sign_mac.sign(app, 'Developer ID')
            signed = [call.args[0][-1] for call in run.call_args_list]
            self.assertEqual(signed, [str(binary), str(framework), str(app)])
            self.assertTrue(all(call.kwargs['check'] for call in run.call_args_list))


if __name__ == '__main__':
    unittest.main()
